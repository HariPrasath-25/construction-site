from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.deps.auth import TenantUser, get_current_user, require_permission
from app.schemas.schemas import SiteCreate, SiteUpdate

router = APIRouter(prefix="/api/v1/sites", tags=["Sites"])


@router.get("")
def list_sites(
    status: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    user: TenantUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    filters = ["s.company_id = :cid"]
    params: dict = {"cid": user.company_id}

    can_view_all = "*" in user.permissions or "site:view_all" in user.permissions
    if not can_view_all:
        if not user.assigned_site_ids:
            return []
        placeholders = ", ".join(f":sid_{i}" for i in range(len(user.assigned_site_ids)))
        filters.append(f"s.id IN ({placeholders})")
        for i, sid in enumerate(user.assigned_site_ids):
            params[f"sid_{i}"] = sid

    if status:
        filters.append("s.status = :status")
        params["status"] = status
    if search:
        filters.append("(s.name LIKE :q OR s.site_code LIKE :q OR s.location LIKE :q)")
        params["q"] = f"%{search.strip()}%"

    where_sql = " AND ".join(filters)
    rows = db.execute(
        text(f"""
            SELECT s.*,
                   COALESCE(SUM(CASE WHEN l.entry_type = 'RECEIPT' AND l.approval_status = 'APPROVED' THEN l.amount ELSE 0 END), 0) AS total_receipts,
                   COALESCE(SUM(CASE WHEN l.entry_type = 'PAYMENT' AND l.approval_status = 'APPROVED' THEN l.amount ELSE 0 END), 0) AS total_payments
            FROM sites s
            LEFT JOIN ledger_entries l ON l.site_id = s.id AND l.company_id = :cid
            WHERE {where_sql}
            GROUP BY s.id
            ORDER BY s.created_at DESC
        """),
        params,
    ).mappings().all()

    result = []
    for r in rows:
        d = dict(r)
        budget = float(d["budget_amount"] or 0)
        receipts = float(d["total_receipts"] or 0)
        payments = float(d["total_payments"] or 0)
        d["budget_amount"] = budget
        d["total_receipts"] = receipts
        d["total_payments"] = payments
        d["net_balance"] = receipts - payments
        d["budget_used_pct"] = round((payments / budget) * 100, 1) if budget > 0 else 0.0
        result.append(d)
    return result


@router.get("/{site_id}")
def get_site_detail(
    site_id: int,
    user: TenantUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    can_view_all = "*" in user.permissions or "site:view_all" in user.permissions
    if not can_view_all and site_id not in user.assigned_site_ids:
        raise HTTPException(status_code=403, detail="Not authorized for this site")

    row = db.execute(
        text("""
            SELECT s.*,
                   COALESCE(SUM(CASE WHEN l.entry_type = 'RECEIPT' AND l.approval_status = 'APPROVED' THEN l.amount ELSE 0 END), 0) AS total_receipts,
                   COALESCE(SUM(CASE WHEN l.entry_type = 'PAYMENT' AND l.approval_status = 'APPROVED' THEN l.amount ELSE 0 END), 0) AS total_payments
            FROM sites s
            LEFT JOIN ledger_entries l ON l.site_id = s.id AND l.company_id = :cid
            WHERE s.id = :sid AND s.company_id = :cid
            GROUP BY s.id
        """),
        {"sid": site_id, "cid": user.company_id},
    ).mappings().first()

    if not row:
        raise HTTPException(status_code=404, detail="Site not found")

    d = dict(row)
    budget = float(d["budget_amount"] or 0)
    receipts = float(d["total_receipts"] or 0)
    payments = float(d["total_payments"] or 0)
    d["budget_amount"] = budget
    d["total_receipts"] = receipts
    d["total_payments"] = payments
    d["net_balance"] = receipts - payments
    d["budget_used_pct"] = round((payments / budget) * 100, 1) if budget > 0 else 0.0
    return d


@router.post("")
def create_site(
    body: SiteCreate,
    user: TenantUser = Depends(require_permission("site:create")),
    db: Session = Depends(get_db),
):
    # Plan quota enforcement
    quota = db.execute(
        text("SELECT max_sites, (SELECT COUNT(*) FROM sites WHERE company_id = :cid) AS cur FROM companies WHERE id = :cid"),
        {"cid": user.company_id},
    ).mappings().first()
    if quota and not user.is_super_admin and int(quota["cur"]) >= int(quota["max_sites"] or 3):
        raise HTTPException(status_code=403, detail=f"Plan limit reached: your plan allows up to {quota['max_sites']} sites.")

    exists = db.execute(
        text("SELECT id FROM sites WHERE company_id = :cid AND site_code = :code"),
        {"cid": user.company_id, "code": body.site_code.strip()},
    ).first()
    if exists:
        raise HTTPException(status_code=400, detail="Site code already exists in your company")

    payload = body.model_dump()
    payload["site_code"] = payload["site_code"].strip()
    res = db.execute(
        text("""
            INSERT INTO sites (company_id, site_code, name, location, budget_amount, status, start_date)
            VALUES (:cid, :site_code, :name, :location, :budget_amount, :status, :start_date)
        """),
        {**payload, "cid": user.company_id},
    )
    site_id = res.lastrowid
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="SITE_CREATED",
        entity_type="site",
        entity_id=site_id,
        payload=payload,
    )
    db.commit()
    return {"id": site_id, "message": "Site created"}


@router.patch("/{site_id}")
def update_site(
    site_id: int,
    body: SiteUpdate,
    user: TenantUser = Depends(require_permission("site:update")),
    db: Session = Depends(get_db),
):
    can_view_all = "*" in user.permissions or "site:view_all" in user.permissions
    if not can_view_all and site_id not in user.assigned_site_ids:
        raise HTTPException(status_code=403, detail="Not authorized to update this site")

    existing = db.execute(
        text("SELECT id FROM sites WHERE id = :sid AND company_id = :cid"),
        {"sid": site_id, "cid": user.company_id},
    ).first()
    if not existing:
        raise HTTPException(status_code=404, detail="Site not found")

    updates = body.model_dump(exclude_unset=True)
    if not updates:
        return {"id": site_id, "message": "No changes provided"}

    set_clauses = [f"{col} = :{col}" for col in updates.keys()]
    db.execute(
        text(f"UPDATE sites SET {', '.join(set_clauses)} WHERE id = :sid AND company_id = :cid"),
        {**updates, "sid": site_id, "cid": user.company_id},
    )
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="SITE_UPDATED",
        entity_type="site",
        entity_id=site_id,
        payload=updates,
    )
    db.commit()
    return {"id": site_id, "message": "Site updated"}
