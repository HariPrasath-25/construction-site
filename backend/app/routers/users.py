from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.core.security import hash_password
from app.deps.auth import TenantUser, require_permission
from app.schemas.schemas import UserCreate, UserUpdate

router = APIRouter(prefix="/api/v1/users", tags=["Team & RBAC"])


def _validate_company_sites(db: Session, company_id: int, site_ids: List[int]) -> List[int]:
    unique_ids = list(dict.fromkeys(site_ids))
    if not unique_ids:
        return []
    placeholders = ", ".join(f":sid_{i}" for i in range(len(unique_ids)))
    params = {"cid": company_id, **{f"sid_{i}": sid for i, sid in enumerate(unique_ids)}}
    valid_rows = db.execute(
        text(f"SELECT id FROM sites WHERE company_id = :cid AND id IN ({placeholders})"),
        params,
    ).all()
    valid_ids = {r[0] for r in valid_rows}
    if len(valid_ids) != len(unique_ids):
        raise HTTPException(status_code=400, detail="One or more assigned sites do not belong to your company")
    return unique_ids


@router.get("")
def list_users(
    user: TenantUser = Depends(require_permission("user:manage")),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        text("""
            SELECT u.id, u.full_name, u.email, u.is_active, r.name AS role_name, u.created_at
            FROM users u
            JOIN roles r ON u.role_id = r.id
            WHERE u.company_id = :cid
            ORDER BY u.created_at DESC
        """),
        {"cid": user.company_id},
    ).mappings().all()

    assignments = db.execute(
        text("""
            SELECT usa.user_id, usa.site_id, s.name AS site_name
            FROM user_site_assignments usa
            JOIN sites s ON usa.site_id = s.id
            WHERE s.company_id = :cid
            ORDER BY s.name ASC
        """),
        {"cid": user.company_id},
    ).mappings().all()

    site_map: dict = {}
    for a in assignments:
        site_map.setdefault(a["user_id"], []).append({"id": a["site_id"], "name": a["site_name"]})

    result = []
    for r in rows:
        d = dict(r)
        user_sites = site_map.get(d["id"], [])
        d["assigned_site_ids"] = [s["id"] for s in user_sites]
        d["assigned_sites"] = user_sites
        result.append(d)
    return result


@router.post("")
def create_user(
    body: UserCreate,
    user: TenantUser = Depends(require_permission("user:manage")),
    db: Session = Depends(get_db),
):
    if body.role_name == "PLATFORM_SUPER_ADMIN":
        raise HTTPException(status_code=403, detail="Cannot assign PLATFORM_SUPER_ADMIN role from tenant settings")

    quota = db.execute(
        text("SELECT max_users, (SELECT COUNT(*) FROM users WHERE company_id = :cid) AS cur FROM companies WHERE id = :cid"),
        {"cid": user.company_id},
    ).mappings().first()
    if quota and not user.is_super_admin and int(quota["cur"]) >= int(quota["max_users"] or 10):
        raise HTTPException(status_code=403, detail=f"Plan limit reached: your plan allows up to {quota['max_users']} team members.")

    if db.execute(text("SELECT id FROM users WHERE email = :email"), {"email": body.email}).first():
        raise HTTPException(status_code=400, detail="Email already exists")

    role_row = db.execute(
        text("SELECT id FROM roles WHERE company_id IS NULL AND name = :rname LIMIT 1"),
        {"rname": body.role_name},
    ).first()
    if not role_row:
        raise HTTPException(status_code=400, detail="Invalid role")

    valid_site_ids = _validate_company_sites(db, user.company_id, body.assigned_site_ids)

    res = db.execute(
        text("""
            INSERT INTO users (company_id, role_id, full_name, email, password_hash)
            VALUES (:cid, :rid, :name, :email, :phash)
        """),
        {
            "cid": user.company_id,
            "rid": role_row[0],
            "name": body.full_name,
            "email": body.email,
            "phash": hash_password(body.password),
        },
    )
    new_user_id = res.lastrowid

    for sid in valid_site_ids:
        db.execute(
            text("INSERT IGNORE INTO user_site_assignments (user_id, site_id) VALUES (:uid, :sid)"),
            {"uid": new_user_id, "sid": sid},
        )

    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="USER_CREATED",
        entity_type="user",
        entity_id=new_user_id,
        payload={
            "full_name": body.full_name,
            "email": body.email,
            "role_name": body.role_name,
            "assigned_site_ids": valid_site_ids,
        },
    )
    db.commit()
    return {"id": new_user_id, "message": "Team member added"}


@router.patch("/{target_user_id}")
def update_user(
    target_user_id: int,
    body: UserUpdate,
    user: TenantUser = Depends(require_permission("user:manage")),
    db: Session = Depends(get_db),
):
    target = db.execute(
        text("SELECT id, is_active FROM users WHERE id = :uid AND company_id = :cid"),
        {"uid": target_user_id, "cid": user.company_id},
    ).mappings().first()
    if not target:
        raise HTTPException(status_code=404, detail="Team member not found")

    if target_user_id == user.user_id and body.is_active is False:
        raise HTTPException(status_code=400, detail="You cannot deactivate your own account")

    updates: dict = {}
    audit_payload: dict = {}

    if body.full_name is not None:
        updates["full_name"] = body.full_name
        audit_payload["full_name"] = body.full_name

    if body.is_active is not None:
        updates["is_active"] = body.is_active
        audit_payload["is_active"] = body.is_active

    if body.role_name is not None:
        role_row = db.execute(
            text("SELECT id FROM roles WHERE company_id IS NULL AND name = :rname LIMIT 1"),
            {"rname": body.role_name},
        ).first()
        if not role_row:
            raise HTTPException(status_code=400, detail="Invalid role")
        updates["role_id"] = role_row[0]
        audit_payload["role_name"] = body.role_name

    if updates:
        set_clauses = [f"{col} = :{col}" for col in updates.keys()]
        db.execute(
            text(f"UPDATE users SET {', '.join(set_clauses)} WHERE id = :uid AND company_id = :cid"),
            {**updates, "uid": target_user_id, "cid": user.company_id},
        )

    if body.assigned_site_ids is not None:
        valid_site_ids = _validate_company_sites(db, user.company_id, body.assigned_site_ids)
        db.execute(
            text("DELETE FROM user_site_assignments WHERE user_id = :uid"),
            {"uid": target_user_id},
        )
        for sid in valid_site_ids:
            db.execute(
                text("INSERT IGNORE INTO user_site_assignments (user_id, site_id) VALUES (:uid, :sid)"),
                {"uid": target_user_id, "sid": sid},
            )
        audit_payload["assigned_site_ids"] = valid_site_ids

    if audit_payload:
        log_audit(
            db,
            company_id=user.company_id,
            user_id=user.user_id,
            action="USER_UPDATED",
            entity_type="user",
            entity_id=target_user_id,
            payload=audit_payload,
        )
        db.commit()

    return {"id": target_user_id, "message": "Team member updated"}
