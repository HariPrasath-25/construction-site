from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.deps.auth import TenantUser, get_current_user, require_permission
from app.schemas.schemas import BOQItemCreate, BOQItemUpdate

router = APIRouter(prefix="/api/v1/sites/{site_id}/boq", tags=["BOQ & Cost Codes"])


@router.get("")
def list_boq_items(
    site_id: int,
    user: TenantUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, site_id)

    rows = db.execute(
        text("""
            SELECT b.*,
                   COALESCE(SUM(CASE WHEN l.entry_type = 'PAYMENT' AND l.approval_status = 'APPROVED' THEN l.amount ELSE 0 END), 0) AS actual_spend,
                   COUNT(CASE WHEN l.entry_type = 'PAYMENT' AND l.approval_status = 'APPROVED' THEN 1 END) AS voucher_count
            FROM boq_items b
            LEFT JOIN ledger_entries l ON l.boq_item_id = b.id AND l.company_id = :cid
            WHERE b.company_id = :cid AND b.site_id = :sid
            GROUP BY b.id
            ORDER BY b.category ASC, b.item_code ASC
        """),
        {"cid": user.company_id, "sid": site_id},
    ).mappings().all()

    unallocated_spend = float(
        db.execute(
            text("""
                SELECT COALESCE(SUM(amount), 0)
                FROM ledger_entries
                WHERE company_id = :cid AND site_id = :sid
                  AND entry_type = 'PAYMENT' AND approval_status = 'APPROVED'
                  AND boq_item_id IS NULL
            """),
            {"cid": user.company_id, "sid": site_id},
        ).scalar_one()
    )

    items = []
    total_boq_budget = 0.0
    total_boq_spend = 0.0
    overrun_count = 0
    warning_count = 0
    category_map: dict = {}

    for r in rows:
        d = dict(r)
        budget = float(d["budget_amount"] or 0)
        actual = float(d["actual_spend"] or 0)
        d["planned_qty"] = float(d["planned_qty"])
        d["unit_rate"] = float(d["unit_rate"])
        d["budget_amount"] = budget
        d["actual_spend"] = actual
        d["variance"] = budget - actual
        util = round((actual / budget) * 100, 1) if budget > 0 else (100.0 if actual > 0 else 0.0)
        d["utilization_pct"] = util

        if util >= 100.0 and actual > 0:
            d["alert_level"] = "OVERRUN"
            overrun_count += 1
        elif util >= 85.0:
            d["alert_level"] = "WARNING"
            warning_count += 1
        else:
            d["alert_level"] = "OK"

        total_boq_budget += budget
        total_boq_spend += actual

        cat = d["category"]
        if cat not in category_map:
            category_map[cat] = {"category": cat, "budget": 0.0, "actual": 0.0}
        category_map[cat]["budget"] += budget
        category_map[cat]["actual"] += actual

        items.append(d)

    return {
        "items": items,
        "category_summary": list(category_map.values()),
        "summary": {
            "total_boq_budget": total_boq_budget,
            "total_boq_spend": total_boq_spend,
            "unallocated_spend": unallocated_spend,
            "total_site_spend": total_boq_spend + unallocated_spend,
            "overrun_count": overrun_count,
            "warning_count": warning_count,
        },
    }


@router.post("")
def create_boq_item(
    site_id: int,
    body: BOQItemCreate,
    user: TenantUser = Depends(require_permission("boq:manage")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, site_id)

    code = body.item_code.strip().upper()
    dup = db.execute(
        text("SELECT id FROM boq_items WHERE site_id = :sid AND item_code = :code"),
        {"sid": site_id, "code": code},
    ).first()
    if dup:
        raise HTTPException(status_code=400, detail=f"BOQ item code '{code}' already exists on this site")

    computed_budget = (
        round(body.budget_amount, 2)
        if body.budget_amount is not None
        else round(body.planned_qty * body.unit_rate, 2)
    )

    res = db.execute(
        text("""
            INSERT INTO boq_items
            (company_id, site_id, item_code, category, description, unit, planned_qty, unit_rate, budget_amount)
            VALUES
            (:cid, :sid, :code, :category, :description, :unit, :qty, :rate, :budget)
        """),
        {
            "cid": user.company_id,
            "sid": site_id,
            "code": code,
            "category": body.category.strip(),
            "description": body.description.strip(),
            "unit": body.unit.strip().upper(),
            "qty": body.planned_qty,
            "rate": body.unit_rate,
            "budget": computed_budget,
        },
    )
    item_id = res.lastrowid
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="BOQ_CREATED",
        entity_type="boq_item",
        entity_id=item_id,
        payload={"site_id": site_id, "item_code": code, "category": body.category, "budget_amount": computed_budget},
    )
    db.commit()
    return {"id": item_id, "message": "BOQ item created"}


@router.patch("/{item_id}")
def update_boq_item(
    site_id: int,
    item_id: int,
    body: BOQItemUpdate,
    user: TenantUser = Depends(require_permission("boq:manage")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, site_id)

    existing = db.execute(
        text("SELECT * FROM boq_items WHERE id = :iid AND site_id = :sid AND company_id = :cid"),
        {"iid": item_id, "sid": site_id, "cid": user.company_id},
    ).mappings().first()
    if not existing:
        raise HTTPException(status_code=404, detail="BOQ item not found")

    updates = body.model_dump(exclude_unset=True)
    if not updates:
        return {"id": item_id, "message": "No changes provided"}

    if "item_code" in updates:
        updates["item_code"] = updates["item_code"].strip().upper()
    if "unit" in updates:
        updates["unit"] = updates["unit"].strip().upper()

    if "budget_amount" not in updates and ("planned_qty" in updates or "unit_rate" in updates):
        qty = updates.get("planned_qty", float(existing["planned_qty"]))
        rate = updates.get("unit_rate", float(existing["unit_rate"]))
        updates["budget_amount"] = round(qty * rate, 2)

    set_clauses = [f"{col} = :{col}" for col in updates.keys()]
    db.execute(
        text(f"UPDATE boq_items SET {', '.join(set_clauses)} WHERE id = :iid AND site_id = :sid AND company_id = :cid"),
        {**updates, "iid": item_id, "sid": site_id, "cid": user.company_id},
    )
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="BOQ_UPDATED",
        entity_type="boq_item",
        entity_id=item_id,
        payload={"site_id": site_id, **updates},
    )
    db.commit()
    return {"id": item_id, "message": "BOQ item updated"}


@router.delete("/{item_id}")
def delete_boq_item(
    site_id: int,
    item_id: int,
    user: TenantUser = Depends(require_permission("boq:manage")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, site_id)

    res = db.execute(
        text("DELETE FROM boq_items WHERE id = :iid AND site_id = :sid AND company_id = :cid"),
        {"iid": item_id, "sid": site_id, "cid": user.company_id},
    )
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="BOQ item not found")

    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="BOQ_DELETED",
        entity_type="boq_item",
        entity_id=item_id,
        payload={"site_id": site_id},
    )
    db.commit()
    return {"message": "BOQ item deleted"}
