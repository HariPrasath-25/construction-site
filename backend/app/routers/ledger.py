import math
from datetime import date
from typing import Optional
from fastapi import APIRouter, Body, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.deps.auth import TenantUser, require_permission
from app.schemas.schemas import LedgerCreate, LedgerRejectRequest, LedgerUpdate

router = APIRouter(prefix="/api/v1/ledger", tags=["Ledger"])


@router.get("/entries")
def list_entries(
    site_id: Optional[int] = Query(default=None),
    party_id: Optional[int] = Query(default=None),
    boq_item_id: Optional[int] = Query(default=None),
    approval_status: Optional[str] = Query(default=None),
    entry_type: Optional[str] = Query(default=None),
    payment_mode: Optional[str] = Query(default=None),
    date_from: Optional[date] = Query(default=None),
    date_to: Optional[date] = Query(default=None),
    search: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=200),
    user: TenantUser = Depends(require_permission("ledger:view")),
    db: Session = Depends(get_db),
):
    filters = ["l.company_id = :cid"]
    params: dict = {"cid": user.company_id}
    can_view_all = "*" in user.permissions or "site:view_all" in user.permissions

    if site_id:
        if not can_view_all and site_id not in user.assigned_site_ids:
            raise HTTPException(status_code=403, detail="Not authorized for this site")
        filters.append("l.site_id = :site_id")
        params["site_id"] = site_id
    elif not can_view_all:
        if not user.assigned_site_ids:
            return {"items": [], "total": 0, "page": page, "page_size": page_size, "total_pages": 1}
        placeholders = ", ".join(f":sid_{i}" for i in range(len(user.assigned_site_ids)))
        filters.append(f"l.site_id IN ({placeholders})")
        for i, sid in enumerate(user.assigned_site_ids):
            params[f"sid_{i}"] = sid

    if party_id:
        filters.append("l.party_id = :party_id")
        params["party_id"] = party_id
    if boq_item_id:
        filters.append("l.boq_item_id = :boq_item_id")
        params["boq_item_id"] = boq_item_id
    if approval_status:
        filters.append("l.approval_status = :status")
        params["status"] = approval_status
    if entry_type:
        filters.append("l.entry_type = :entry_type")
        params["entry_type"] = entry_type
    if payment_mode:
        filters.append("l.payment_mode = :payment_mode")
        params["payment_mode"] = payment_mode
    if date_from:
        filters.append("l.txn_date >= :date_from")
        params["date_from"] = date_from
    if date_to:
        filters.append("l.txn_date <= :date_to")
        params["date_to"] = date_to
    if search:
        filters.append(
            "(l.particulars LIKE :q OR l.ref_no LIKE :q OR l.remarks LIKE :q "
            "OR p.name LIKE :q OR s.name LIKE :q OR b.item_code LIKE :q OR b.description LIKE :q)"
        )
        params["q"] = f"%{search.strip()}%"

    where_sql = " AND ".join(filters)

    total = db.execute(
        text(f"""
            SELECT COUNT(*)
            FROM ledger_entries l
            JOIN sites s ON l.site_id = s.id
            LEFT JOIN parties p ON l.party_id = p.id
            LEFT JOIN boq_items b ON l.boq_item_id = b.id
            WHERE {where_sql}
        """),
        params,
    ).scalar_one()

    offset = (page - 1) * page_size
    rows = db.execute(
        text(f"""
            SELECT l.*, s.name AS site_name, p.name AS party_name,
                   b.item_code AS boq_item_code, b.description AS boq_item_description,
                   u.full_name AS created_by_name,
                   ua.full_name AS approved_by_name
            FROM ledger_entries l
            JOIN sites s ON l.site_id = s.id
            LEFT JOIN parties p ON l.party_id = p.id
            LEFT JOIN boq_items b ON l.boq_item_id = b.id
            JOIN users u ON l.created_by = u.id
            LEFT JOIN users ua ON l.approved_by = ua.id
            WHERE {where_sql}
            ORDER BY l.txn_date DESC, l.id DESC
            LIMIT :limit OFFSET :offset
        """),
        {**params, "limit": page_size, "offset": offset},
    ).mappings().all()

    items = []
    for r in rows:
        d = dict(r)
        d["amount"] = float(d["amount"])
        items.append(d)

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
    }


@router.post("/entries")
def create_entry(
    body: LedgerCreate,
    user: TenantUser = Depends(require_permission("ledger:create")),
    db: Session = Depends(get_db),
):
    if body.entry_type == "RECEIPT" and "*" not in user.permissions and "ledger:create_receipt" not in user.permissions:
        raise HTTPException(status_code=403, detail="Only finance/admin roles can record receipts")

    site_exists = db.execute(
        text("SELECT id FROM sites WHERE id = :sid AND company_id = :cid"),
        {"sid": body.site_id, "cid": user.company_id},
    ).first()
    if not site_exists:
        raise HTTPException(status_code=404, detail="Selected site not found in your company")

    if "*" not in user.permissions and "site:view_all" not in user.permissions and body.site_id not in user.assigned_site_ids:
        raise HTTPException(status_code=403, detail="Not assigned to this site")

    if body.party_id is not None:
        party_exists = db.execute(
            text("SELECT id FROM parties WHERE id = :pid AND company_id = :cid"),
            {"pid": body.party_id, "cid": user.company_id},
        ).first()
        if not party_exists:
            raise HTTPException(status_code=404, detail="Selected party not found in your company")

    if body.boq_item_id is not None:
        boq_exists = db.execute(
            text("SELECT id FROM boq_items WHERE id = :bid AND site_id = :sid AND company_id = :cid"),
            {"bid": body.boq_item_id, "sid": body.site_id, "cid": user.company_id},
        ).first()
        if not boq_exists:
            raise HTTPException(status_code=400, detail="Selected BOQ item does not belong to this site")

    status_val = "APPROVED" if ("*" in user.permissions or "ledger:approve" in user.permissions) else "PENDING"
    approved_by = user.user_id if status_val == "APPROVED" else None

    payload = body.model_dump()
    res = db.execute(
        text("""
            INSERT INTO ledger_entries
            (company_id, site_id, party_id, boq_item_id, txn_date, entry_type, amount, payment_mode,
             ref_no, particulars, remarks, bill_attachment_url, approval_status, created_by, approved_by)
            VALUES
            (:cid, :site_id, :party_id, :boq_item_id, :txn_date, :entry_type, :amount, :payment_mode,
             :ref_no, :particulars, :remarks, :bill_attachment_url, :status, :uid, :approved_by)
        """),
        {
            **payload,
            "cid": user.company_id,
            "status": status_val,
            "uid": user.user_id,
            "approved_by": approved_by,
        },
    )
    entry_id = res.lastrowid
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="LEDGER_CREATED",
        entity_type="ledger_entry",
        entity_id=entry_id,
        payload={**payload, "approval_status": status_val},
    )
    db.commit()
    return {"id": entry_id, "message": "Entry recorded", "approval_status": status_val}


@router.patch("/entries/{entry_id}")
def update_entry(
    entry_id: int,
    body: LedgerUpdate,
    user: TenantUser = Depends(require_permission("ledger:create")),
    db: Session = Depends(get_db),
):
    existing = db.execute(
        text("SELECT * FROM ledger_entries WHERE id = :eid AND company_id = :cid"),
        {"eid": entry_id, "cid": user.company_id},
    ).mappings().first()
    if not existing:
        raise HTTPException(status_code=404, detail="Ledger entry not found")

    can_approve = "*" in user.permissions or "ledger:approve" in user.permissions
    if existing["approval_status"] == "APPROVED":
        raise HTTPException(status_code=400, detail="Approved entries cannot be edited")
    if existing["created_by"] != user.user_id and not can_approve:
        raise HTTPException(status_code=403, detail="You can only edit your own pending/rejected entries")

    updates = body.model_dump(exclude_unset=True)
    if not updates:
        return {"id": entry_id, "message": "No changes provided"}

    if updates.get("entry_type") == "RECEIPT" and "*" not in user.permissions and "ledger:create_receipt" not in user.permissions:
        raise HTTPException(status_code=403, detail="Only finance/admin roles can record receipts")

    target_site_id = updates.get("site_id", existing["site_id"])
    if "site_id" in updates:
        site_ok = db.execute(
            text("SELECT id FROM sites WHERE id = :sid AND company_id = :cid"),
            {"sid": updates["site_id"], "cid": user.company_id},
        ).first()
        if not site_ok:
            raise HTTPException(status_code=404, detail="Selected site not found")
        if "*" not in user.permissions and "site:view_all" not in user.permissions and updates["site_id"] not in user.assigned_site_ids:
            raise HTTPException(status_code=403, detail="Not assigned to this site")

    if "boq_item_id" in updates and updates["boq_item_id"] is not None:
        boq_ok = db.execute(
            text("SELECT id FROM boq_items WHERE id = :bid AND site_id = :sid AND company_id = :cid"),
            {"bid": updates["boq_item_id"], "sid": target_site_id, "cid": user.company_id},
        ).first()
        if not boq_ok:
            raise HTTPException(status_code=400, detail="Selected BOQ item does not belong to this site")

    if existing["approval_status"] == "REJECTED":
        updates["approval_status"] = "APPROVED" if can_approve else "PENDING"
        updates["approved_by"] = user.user_id if can_approve else None

    set_clauses = [f"{col} = :{col}" for col in updates.keys()]
    db.execute(
        text(f"UPDATE ledger_entries SET {', '.join(set_clauses)} WHERE id = :eid AND company_id = :cid"),
        {**updates, "eid": entry_id, "cid": user.company_id},
    )
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="LEDGER_UPDATED",
        entity_type="ledger_entry",
        entity_id=entry_id,
        payload=updates,
    )
    db.commit()
    return {"id": entry_id, "message": "Entry updated"}


@router.patch("/entries/{entry_id}/approve")
def approve_entry(
    entry_id: int,
    user: TenantUser = Depends(require_permission("ledger:approve")),
    db: Session = Depends(get_db),
):
    entry = db.execute(
        text("SELECT id, site_id, approval_status FROM ledger_entries WHERE id = :eid AND company_id = :cid"),
        {"eid": entry_id, "cid": user.company_id},
    ).mappings().first()
    if not entry or entry["approval_status"] != "PENDING":
        raise HTTPException(status_code=404, detail="Pending entry not found in your company")

    can_view_all = "*" in user.permissions or "site:view_all" in user.permissions
    if not can_view_all and entry["site_id"] not in user.assigned_site_ids:
        raise HTTPException(status_code=403, detail="Not authorized to approve entries for this site")

    db.execute(
        text("""
            UPDATE ledger_entries
            SET approval_status = 'APPROVED', approved_by = :uid
            WHERE id = :eid AND company_id = :cid AND approval_status = 'PENDING'
        """),
        {"eid": entry_id, "cid": user.company_id, "uid": user.user_id},
    )
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="LEDGER_APPROVED",
        entity_type="ledger_entry",
        entity_id=entry_id,
        payload={"site_id": entry["site_id"]},
    )
    db.commit()
    return {"message": "Entry approved"}


@router.patch("/entries/{entry_id}/reject")
def reject_entry(
    entry_id: int,
    body: Optional[LedgerRejectRequest] = Body(default=None),
    user: TenantUser = Depends(require_permission("ledger:approve")),
    db: Session = Depends(get_db),
):
    entry = db.execute(
        text("SELECT id, site_id, approval_status, remarks FROM ledger_entries WHERE id = :eid AND company_id = :cid"),
        {"eid": entry_id, "cid": user.company_id},
    ).mappings().first()
    if not entry or entry["approval_status"] != "PENDING":
        raise HTTPException(status_code=404, detail="Pending entry not found in your company")

    can_view_all = "*" in user.permissions or "site:view_all" in user.permissions
    if not can_view_all and entry["site_id"] not in user.assigned_site_ids:
        raise HTTPException(status_code=403, detail="Not authorized to reject entries for this site")

    reason = body.reason.strip() if body and body.reason else None
    new_remarks = entry["remarks"]
    if reason:
        prefix = f"{entry['remarks']} | " if entry["remarks"] else ""
        new_remarks = f"{prefix}Rejected: {reason}"

    db.execute(
        text("""
            UPDATE ledger_entries
            SET approval_status = 'REJECTED', approved_by = :uid, remarks = :remarks
            WHERE id = :eid AND company_id = :cid AND approval_status = 'PENDING'
        """),
        {"eid": entry_id, "cid": user.company_id, "uid": user.user_id, "remarks": new_remarks},
    )
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="LEDGER_REJECTED",
        entity_type="ledger_entry",
        entity_id=entry_id,
        payload={"site_id": entry["site_id"], "reason": reason},
    )
    db.commit()
    return {"message": "Entry rejected"}
