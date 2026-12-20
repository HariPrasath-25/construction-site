import re
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.core.security import hash_password, verify_password, create_access_token
from app.deps.auth import TenantUser, get_current_user
from app.schemas.schemas import CompanyRegisterRequest, LoginRequest

router = APIRouter(prefix="/api/v1/auth", tags=["Auth"])


def _build_token_response(db: Session, user_row, override_company_id=None, override_company_name=None):
    perms = [
        r[0]
        for r in db.execute(
            text("""
                SELECT p.code FROM role_permissions rp
                JOIN permissions p ON rp.permission_id = p.id
                WHERE rp.role_id = :rid
            """),
            {"rid": user_row["role_id"]},
        ).all()
    ]
    is_sa = bool(user_row.get("is_platform_super_admin")) or user_row["role_name"] == "PLATFORM_SUPER_ADMIN" or "platform:manage" in perms
    if is_sa:
        if "*" not in perms:
            perms.append("*")
        if "platform:manage" not in perms:
            perms.append("platform:manage")

    sites = [
        r[0]
        for r in db.execute(
            text("SELECT site_id FROM user_site_assignments WHERE user_id = :uid"),
            {"uid": user_row["id"]},
        ).all()
    ]
    cid = override_company_id if override_company_id is not None else user_row["company_id"]
    cname = override_company_name if override_company_name is not None else user_row["company_name"]

    token = create_access_token({
        "sub": str(user_row["id"]),
        "cid": cid,
        "role": user_row["role_name"],
        "perms": perms,
        "sites": sites,
        "sa": is_sa,
    })
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user_row["id"],
            "full_name": user_row["full_name"],
            "email": user_row["email"],
            "company_id": cid,
            "company_name": cname,
            "role": user_row["role_name"],
            "permissions": perms,
            "assigned_site_ids": sites,
            "is_super_admin": is_sa,
        },
    }


@router.post("/register-company")
def register_company(body: CompanyRegisterRequest, db: Session = Depends(get_db)):
    existing = db.execute(text("SELECT id FROM users WHERE email = :email"), {"email": body.email}).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email is already registered")

    slug_base = re.sub(r"[^a-z0-9]+", "-", body.company_name.lower()).strip("-") or "company"
    slug = slug_base
    suffix = 1
    while db.execute(text("SELECT id FROM companies WHERE slug = :slug"), {"slug": slug}).first():
        slug = f"{slug_base}-{suffix}"
        suffix += 1

    res_co = db.execute(
        text("INSERT INTO companies (name, slug, gstin) VALUES (:name, :slug, :gstin)"),
        {"name": body.company_name, "slug": slug, "gstin": body.gstin or None},
    )
    company_id = res_co.lastrowid

    role_row = db.execute(
        text("SELECT id FROM roles WHERE company_id IS NULL AND name = 'COMPANY_ADMIN' LIMIT 1")
    ).first()
    if not role_row:
        raise HTTPException(status_code=500, detail="RBAC seed roles not initialized")

    # Promote the very first registered company admin if no super admin exists yet
    has_sa = db.execute(
        text("SELECT id FROM users WHERE is_platform_super_admin = TRUE LIMIT 1")
    ).first()
    make_sa = has_sa is None

    res_u = db.execute(
        text("""
            INSERT INTO users (company_id, role_id, full_name, email, password_hash, is_platform_super_admin)
            VALUES (:cid, :rid, :name, :email, :phash, :sa)
        """),
        {
            "cid": company_id,
            "rid": role_row[0],
            "name": body.admin_name,
            "email": body.email,
            "phash": hash_password(body.password),
            "sa": make_sa,
        },
    )
    user_id = res_u.lastrowid

    log_audit(
        db,
        company_id=company_id,
        user_id=user_id,
        action="COMPANY_REGISTERED",
        entity_type="company",
        entity_id=company_id,
        payload={"company_name": body.company_name, "slug": slug, "gstin": body.gstin},
    )
    db.commit()

    user_row = db.execute(
        text("""
            SELECT u.id, u.full_name, u.email, u.company_id, u.role_id, u.is_platform_super_admin,
                   c.name AS company_name, r.name AS role_name
            FROM users u
            JOIN companies c ON u.company_id = c.id
            JOIN roles r ON u.role_id = r.id
            WHERE u.id = :uid
        """),
        {"uid": user_id},
    ).mappings().first()
    return _build_token_response(db, user_row)


@router.post("/login")
def login(body: LoginRequest, db: Session = Depends(get_db)):
    user_row = db.execute(
        text("""
            SELECT u.id, u.full_name, u.email, u.password_hash, u.company_id, u.role_id,
                   u.is_active, u.is_platform_super_admin,
                   c.name AS company_name, c.is_active AS company_is_active, r.name AS role_name
            FROM users u
            JOIN companies c ON u.company_id = c.id
            JOIN roles r ON u.role_id = r.id
            WHERE u.email = :email
        """),
        {"email": body.email},
    ).mappings().first()

    if not user_row or not verify_password(body.password, user_row["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    if not user_row["is_active"]:
        raise HTTPException(status_code=403, detail="Your user account is disabled. Contact your company admin.")

    if not user_row["company_is_active"] and not user_row["is_platform_super_admin"]:
        raise HTTPException(status_code=403, detail="Your company workspace is currently suspended. Contact support.")

    return _build_token_response(db, user_row)


@router.get("/me")
def get_me(user: TenantUser = Depends(get_current_user), db: Session = Depends(get_db)):
    user_row = db.execute(
        text("""
            SELECT u.id, u.full_name, u.email, u.company_id, u.role_id,
                   u.is_active, u.is_platform_super_admin,
                   c.name AS company_name, c.is_active AS company_is_active, r.name AS role_name
            FROM users u
            JOIN companies c ON u.company_id = c.id
            JOIN roles r ON u.role_id = r.id
            WHERE u.id = :uid
        """),
        {"uid": user.user_id},
    ).mappings().first()

    if not user_row or not user_row["is_active"]:
        raise HTTPException(status_code=403, detail="Account is no longer active")

    if not user.is_super_admin and (user_row["company_id"] != user.company_id or not user_row["company_is_active"]):
        raise HTTPException(status_code=403, detail="Workspace is no longer active")

    active_co = db.execute(
        text("SELECT id, name FROM companies WHERE id = :cid"),
        {"cid": user.company_id},
    ).mappings().first()
    if not active_co:
        raise HTTPException(status_code=404, detail="Active workspace not found")

    return _build_token_response(
        db,
        user_row,
        override_company_id=active_co["id"],
        override_company_name=active_co["name"],
    )
