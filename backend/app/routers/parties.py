import math
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.deps.auth import TenantUser, require_permission
from app.schemas.schemas import PartyCreate, PartyUpdate

router = APIRouter(prefix="/api/v1/parties", tags=["Parties"])


@router.get("")
def list_parties(
    party_type: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=500),
    user: TenantUser = Depends(require_permission("party:view")),
    db: Session = Depends(get_db),
):
    filters = ["p.company_id = :cid"]
    params: dict = {"cid": user.company_id}

    if party_type:
        filters.append("p.party_type = :ptype")
        params["ptype"] = party_type
    if search:
        filters.append("(p.name LIKE :q OR p.trade_category LIKE :q OR p.phone LIKE :q OR p.gstin LIKE :q)")
        params["q"] = f"%{search.strip()}%"

    where_sql = " AND ".join(filters)

    total = db.execute(
        text(f"SELECT COUNT(*) FROM parties p WHERE {where_sql}"),
        params,
    ).scalar_one()

    offset = (page - 1) * page_size
    rows = db.execute(
        text(f"""
            SELECT p.*,
                   COALESCE(SUM(CASE WHEN l.entry_type = 'PAYMENT' AND l.approval_status = 'APPROVED' THEN l.amount ELSE 0 END), 0) AS total_paid,
                   COALESCE(SUM(CASE WHEN l.entry_type = 'RECEIPT' AND l.approval_status = 'APPROVED' THEN l.amount ELSE 0 END), 0) AS total_received
            FROM parties p
            LEFT JOIN ledger_entries l ON l.party_id = p.id AND l.company_id = :cid
            WHERE {where_sql}
            GROUP BY p.id
            ORDER BY total_paid DESC, p.name ASC
            LIMIT :limit OFFSET :offset
        """),
        {**params, "limit": page_size, "offset": offset},
    ).mappings().all()

    items = []
    for r in rows:
        d = dict(r)
        d["total_paid"] = float(d["total_paid"] or 0)
        d["total_received"] = float(d["total_received"] or 0)
        items.append(d)

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
    }


@router.post("")
def create_party(
    body: PartyCreate,
    user: TenantUser = Depends(require_permission("party:create")),
    db: Session = Depends(get_db),
):
    payload = body.model_dump()
    res = db.execute(
        text("""
            INSERT INTO parties (company_id, name, party_type, trade_category, phone, gstin)
            VALUES (:cid, :name, :party_type, :trade_category, :phone, :gstin)
        """),
        {**payload, "cid": user.company_id},
    )
    party_id = res.lastrowid
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="PARTY_CREATED",
        entity_type="party",
        entity_id=party_id,
        payload=payload,
    )
    db.commit()
    return {"id": party_id, "message": "Party created"}


@router.patch("/{party_id}")
def update_party(
    party_id: int,
    body: PartyUpdate,
    user: TenantUser = Depends(require_permission("party:create")),
    db: Session = Depends(get_db),
):
    existing = db.execute(
        text("SELECT id FROM parties WHERE id = :pid AND company_id = :cid"),
        {"pid": party_id, "cid": user.company_id},
    ).first()
    if not existing:
        raise HTTPException(status_code=404, detail="Party not found")

    updates = body.model_dump(exclude_unset=True)
    if not updates:
        return {"id": party_id, "message": "No changes provided"}

    set_clauses = [f"{col} = :{col}" for col in updates.keys()]
    db.execute(
        text(f"UPDATE parties SET {', '.join(set_clauses)} WHERE id = :pid AND company_id = :cid"),
        {**updates, "pid": party_id, "cid": user.company_id},
    )
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="PARTY_UPDATED",
        entity_type="party",
        entity_id=party_id,
        payload=updates,
    )
    db.commit()
    return {"id": party_id, "message": "Party updated"}
