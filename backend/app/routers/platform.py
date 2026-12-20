import re
from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.core.security import hash_password
from app.deps.auth import TenantUser, require_super_admin
from app.routers.auth import _build_token_response

router = APIRouter(prefix="/api/v1/platform", tags=["Platform Super Admin"])

PLAN_PRESETS = {
    "STARTER": {"max_sites": 3, "max_users": 10, "label": "Starter (Up to 3 sites, 10 users)"},
    "GROWTH": {"max_sites": 15, "max_users": 50, "label": "Growth (Up to 15 sites, 50 users)"},
    "ENTERPRISE": {"max_sites": 999, "max_users": 500, "label": "Enterprise (Unlimited scale)"},
}


class TenantOnboardRequest(BaseModel):
    company_name: str = Field(..., min_length=2, max_length=150)
    gstin: Optional[str] = None
    plan_tier: str = Field("STARTER", pattern="^(STARTER|GROWTH|ENTERPRISE)$")
    max_sites: Optional[int] = Field(None, ge=1, le=9999)
    max_users: Optional[int] = Field(None, ge=1, le=9999)
    subscription_expires_at: Optional[date] = None
    notes: Optional[str] = None
    admin_name: str = Field(..., min_length=2, max_length=120)
    admin_email: EmailStr
    admin_password: str = Field(..., min_length=6)


class TenantUpdateRequest(BaseModel):
    plan_tier: Optional[str] = Field(None, pattern="^(STARTER|GROWTH|ENTERPRISE)$")
    max_sites: Optional[int] = Field(None, ge=1, le=9999)
    max_users: Optional[int] = Field(None, ge=1, le=9999)
    is_active: Optional[bool] = None
    subscription_expires_at: Optional[date] = None
    notes: Optional[str] = None


@router.get("/plan-presets")
def get_plan_presets(user: TenantUser = Depends(require_super_admin)):
    return PLAN_PRESETS


@router.get("/overview")
def get_platform_overview(
    user: TenantUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    stats = db.execute(
        text("""
            SELECT
                COUNT(*) AS total_tenants,
                SUM(CASE WHEN is_active = TRUE THEN 1 ELSE 0 END) AS active_tenants,
                SUM(CASE WHEN is_active = FALSE THEN 1 ELSE 0 END) AS suspended_tenants,
                SUM(CASE WHEN plan_tier = 'STARTER' THEN 1 ELSE 0 END) AS starter_count,
                SUM(CASE WHEN plan_tier = 'GROWTH' THEN 1 ELSE 0 END) AS growth_count,
                SUM(CASE WHEN plan_tier = 'ENTERPRISE' THEN 1 ELSE 0 END) AS enterprise_count
            FROM companies
        """)
    ).mappings().first()

    total_users = db.execute(text("SELECT COUNT(*) FROM users")).scalar() or 0
    total_sites = db.execute(text("SELECT COUNT(*) FROM sites")).scalar() or 0
    total_volume = db.execute(
        text("SELECT COALESCE(SUM(amount), 0) FROM ledger_entries WHERE approval_status = 'APPROVED'")
    ).scalar() or 0

    return {
        "total_tenants": int(stats["total_tenants"] or 0),
        "active_tenants": int(stats["active_tenants"] or 0),
        "suspended_tenants": int(stats["suspended_tenants"] or 0),
        "plan_breakdown": {
            "STARTER": int(stats["starter_count"] or 0),
            "GROWTH": int(stats["growth_count"] or 0),
            "ENTERPRISE": int(stats["enterprise_count"] or 0),
        },
        "total_users": int(total_users),
        "total_sites": int(total_sites),
        "platform_ledger_volume": float(total_volume),
    }


@router.get("/tenants")
def list_tenants(
    user: TenantUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        text("""
            SELECT
                c.id,
                c.name,
                c.slug,
                c.gstin,
                c.plan_tier,
                c.max_sites,
                c.max_users,
                c.is_active,
                c.subscription_expires_at,
                c.notes,
                c.created_at,
                (SELECT COUNT(*) FROM sites s WHERE s.company_id = c.id) AS site_count,
                (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id) AS user_count,
                (SELECT COUNT(*) FROM ledger_entries l WHERE l.company_id = c.id) AS ledger_count
            FROM companies c
            ORDER BY c.created_at DESC
        """)
    ).mappings().all()
    return [dict(r) for r in rows]


@router.post("/tenants")
def onboard_tenant(
    body: TenantOnboardRequest,
    user: TenantUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    if db.execute(text("SELECT id FROM users WHERE email = :email"), {"email": body.admin_email}).first():
        raise HTTPException(status_code=400, detail="Admin email is already registered")

    preset = PLAN_PRESETS[body.plan_tier]
    max_sites = body.max_sites or preset["max_sites"]
    max_users = body.max_users or preset["max_users"]

    slug_base = re.sub(r"[^a-z0-9]+", "-", body.company_name.lower()).strip("-") or "company"
    slug = slug_base
    suffix = 1
    while db.execute(text("SELECT id FROM companies WHERE slug = :slug"), {"slug": slug}).first():
        slug = f"{slug_base}-{suffix}"
        suffix += 1

    res_co = db.execute(
        text("""
            INSERT INTO companies (name, slug, gstin, plan_tier, max_sites, max_users, subscription_expires_at, notes)
            VALUES (:name, :slug, :gstin, :tier, :ms, :mu, :exp, :notes)
        """),
        {
            "name": body.company_name.strip(),
            "slug": slug,
            "gstin": body.gstin.strip().upper() if body.gstin else None,
            "tier": body.plan_tier,
            "ms": max_sites,
            "mu": max_users,
            "exp": body.subscription_expires_at,
            "notes": body.notes,
        },
    )
    new_company_id = res_co.lastrowid

    role_row = db.execute(
        text("SELECT id FROM roles WHERE company_id IS NULL AND name = 'COMPANY_ADMIN' LIMIT 1")
    ).first()
    if not role_row:
        raise HTTPException(status_code=500, detail="COMPANY_ADMIN role not found")

    db.execute(
        text("""
            INSERT INTO users (company_id, role_id, full_name, email, password_hash)
            VALUES (:cid, :rid, :fname, :email, :phash)
        """),
        {
            "cid": new_company_id,
            "rid": role_row[0],
            "fname": body.admin_name.strip(),
            "email": body.admin_email,
            "phash": hash_password(body.admin_password),
        },
    )

    log_audit(
        db,
        company_id=new_company_id,
        user_id=user.user_id,
        action="TENANT_ONBOARDED",
        entity_type="company",
        entity_id=new_company_id,
        payload={"company_name": body.company_name, "plan_tier": body.plan_tier, "admin_email": body.admin_email},
    )
    db.commit()
    return {"id": new_company_id, "slug": slug, "name": body.company_name, "plan_tier": body.plan_tier}


@router.patch("/tenants/{company_id}")
def update_tenant(
    company_id: int,
    body: TenantUpdateRequest,
    user: TenantUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    existing = db.execute(text("SELECT id FROM companies WHERE id = :cid"), {"cid": company_id}).first()
    if not existing:
        raise HTTPException(status_code=404, detail="Tenant company not found")

    updates = []
    params = {"cid": company_id}
    if body.plan_tier is not None:
        updates.append("plan_tier = :tier")
        params["tier"] = body.plan_tier
    if body.max_sites is not None:
        updates.append("max_sites = :ms")
        params["ms"] = body.max_sites
    if body.max_users is not None:
        updates.append("max_users = :mu")
        params["mu"] = body.max_users
    if body.is_active is not None:
        updates.append("is_active = :active")
        params["active"] = body.is_active
    if body.subscription_expires_at is not None:
        updates.append("subscription_expires_at = :exp")
        params["exp"] = body.subscription_expires_at
    if body.notes is not None:
        updates.append("notes = :notes")
        params["notes"] = body.notes

    if not updates:
        raise HTTPException(status_code=400, detail="No fields to update")

    db.execute(text(f"UPDATE companies SET {', '.join(updates)} WHERE id = :cid"), params)
    log_audit(
        db,
        company_id=company_id,
        user_id=user.user_id,
        action="TENANT_UPDATED",
        entity_type="company",
        entity_id=company_id,
        payload=body.model_dump(exclude_none=True),
    )
    db.commit()
    return {"id": company_id, "updated": True}


@router.post("/tenants/{company_id}/switch")
def switch_tenant_workspace(
    company_id: int,
    user: TenantUser = Depends(require_super_admin),
    db: Session = Depends(get_db),
):
    target_co = db.execute(
        text("SELECT id, name FROM companies WHERE id = :cid"),
        {"cid": company_id},
    ).mappings().first()
    if not target_co:
        raise HTTPException(status_code=404, detail="Target tenant company not found")

    user_row = db.execute(
        text("""
            SELECT u.id, u.full_name, u.email, u.company_id, u.role_id, u.is_platform_super_admin,
                   c.name AS company_name, r.name AS role_name
            FROM users u
            JOIN companies c ON u.company_id = c.id
            JOIN roles r ON u.role_id = r.id
            WHERE u.id = :uid
        """),
        {"uid": user.user_id},
    ).mappings().first()
    if not user_row:
        raise HTTPException(status_code=404, detail="User not found")

    return _build_token_response(
        db,
        user_row,
        override_company_id=target_co["id"],
        override_company_name=target_co["name"],
    )
