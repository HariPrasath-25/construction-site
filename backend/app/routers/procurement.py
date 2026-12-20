from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.core.tenancy import (
    assert_site_access as _assert_site_access,
    build_site_scope_clause as _site_scope_clause,
    can_view_all_sites as _can_view_all,
    next_doc_no as _next_doc_no,
)
from app.deps.auth import TenantUser, require_permission
from app.schemas.schemas import (
    MaterialCreate,
    MaterialUpdate,
    IndentCreate,
    PurchaseOrderCreate,
    GRNCreate,
    StockIssueRequest,
    StockTransferRequest,
)

router = APIRouter(prefix="/api/v1/procurement", tags=["Procurement & Inventory"])


@router.get("/catalog")
def list_materials(
    search: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    user: TenantUser = Depends(require_permission("inventory:view")),
    db: Session = Depends(get_db),
):
    conditions = ["company_id = :cid"]
    params: dict = {"cid": user.company_id}
    if search:
        conditions.append("(material_code LIKE :q OR name LIKE :q)")
        params["q"] = f"%{search.strip()}%"
    if category:
        conditions.append("category = :cat")
        params["cat"] = category

    rows = db.execute(
        text(f"""
            SELECT id, material_code, name, category, unit, reorder_level, standard_rate, created_at
            FROM material_catalog
            WHERE {' AND '.join(conditions)}
            ORDER BY category ASC, name ASC
        """),
        params,
    ).mappings().all()

    return [
        {
            "id": r["id"],
            "material_code": r["material_code"],
            "name": r["name"],
            "category": r["category"],
            "unit": r["unit"],
            "reorder_level": float(r["reorder_level"] or 0),
            "standard_rate": float(r["standard_rate"] or 0),
        }
        for r in rows
    ]


@router.post("/catalog", status_code=201)
def create_material(
    payload: MaterialCreate,
    user: TenantUser = Depends(require_permission("inventory:manage")),
    db: Session = Depends(get_db),
):
    try:
        res = db.execute(
            text("""
                INSERT INTO material_catalog
                (company_id, material_code, name, category, unit, reorder_level, standard_rate)
                VALUES (:cid, :code, :name, :cat, :unit, :reorder, :rate)
            """),
            {
                "cid": user.company_id,
                "code": payload.material_code.strip().upper(),
                "name": payload.name.strip(),
                "cat": payload.category.strip(),
                "unit": payload.unit.strip(),
                "reorder": payload.reorder_level,
                "rate": payload.standard_rate,
            },
        )
        mat_id = res.lastrowid
        log_audit(db, user.company_id, user.user_id, "MATERIAL_CREATE", "MATERIAL", mat_id, {"code": payload.material_code})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Material code already exists")
    return {"id": mat_id, "message": "Material added to catalog"}


@router.patch("/catalog/{material_id}")
def update_material(
    material_id: int,
    payload: MaterialUpdate,
    user: TenantUser = Depends(require_permission("inventory:manage")),
    db: Session = Depends(get_db),
):
    existing = db.execute(
        text("SELECT id FROM material_catalog WHERE id = :id AND company_id = :cid"),
        {"id": material_id, "cid": user.company_id},
    ).first()
    if not existing:
        raise HTTPException(status_code=404, detail="Material not found")

    updates = []
    params: dict = {"id": material_id, "cid": user.company_id}
    if payload.name is not None:
        updates.append("name = :name")
        params["name"] = payload.name.strip()
    if payload.category is not None:
        updates.append("category = :cat")
        params["cat"] = payload.category.strip()
    if payload.unit is not None:
        updates.append("unit = :unit")
        params["unit"] = payload.unit.strip()
    if payload.reorder_level is not None:
        updates.append("reorder_level = :reorder")
        params["reorder"] = payload.reorder_level
    if payload.standard_rate is not None:
        updates.append("standard_rate = :rate")
        params["rate"] = payload.standard_rate

    if updates:
        db.execute(
            text(f"UPDATE material_catalog SET {', '.join(updates)} WHERE id = :id AND company_id = :cid"),
            params,
        )
        log_audit(db, user.company_id, user.user_id, "MATERIAL_UPDATE", "MATERIAL", material_id, payload.model_dump(exclude_none=True))
        db.commit()

    return {"id": material_id, "message": "Material updated"}


# ========================
# 2. MATERIAL INDENTS
# ========================
@router.get("/indents")
def list_indents(
    site_id: Optional[int] = Query(default=None),
    status: Optional[str] = Query(default=None),
    user: TenantUser = Depends(require_permission("inventory:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "i", site_id, params)
    if scope_sql is None:
        return []

    extra = ""
    if status:
        extra = "AND i.status = :status"
        params["status"] = status

    rows = db.execute(
        text(f"""
            SELECT
                i.id, i.indent_no, i.site_id, s.name AS site_name,
                i.material_id, m.material_code, m.name AS material_name, m.unit, m.standard_rate,
                i.boq_item_id, b.item_code AS boq_code,
                i.requested_qty, i.required_by_date, i.priority, i.status, i.notes,
                u.full_name AS requested_by_name, i.created_at
            FROM material_indents i
            JOIN sites s ON i.site_id = s.id
            JOIN material_catalog m ON i.material_id = m.id
            LEFT JOIN boq_items b ON i.boq_item_id = b.id
            JOIN users u ON i.requested_by = u.id
            WHERE i.company_id = :cid {scope_sql} {extra}
            ORDER BY FIELD(i.status, 'PENDING', 'APPROVED', 'ORDERED', 'REJECTED'), i.id DESC
            LIMIT 200
        """),
        params,
    ).mappings().all()

    return [
        {
            "id": r["id"],
            "indent_no": r["indent_no"],
            "site_id": r["site_id"],
            "site_name": r["site_name"],
            "material_id": r["material_id"],
            "material_code": r["material_code"],
            "material_name": r["material_name"],
            "unit": r["unit"],
            "standard_rate": float(r["standard_rate"] or 0),
            "boq_item_id": r["boq_item_id"],
            "boq_code": r["boq_code"],
            "requested_qty": float(r["requested_qty"]),
            "required_by_date": str(r["required_by_date"]) if r["required_by_date"] else None,
            "priority": r["priority"],
            "status": r["status"],
            "notes": r["notes"],
            "requested_by_name": r["requested_by_name"],
            "created_at": str(r["created_at"]),
        }
        for r in rows
    ]


@router.post("/indents", status_code=201)
def create_indent(
    payload: IndentCreate,
    user: TenantUser = Depends(require_permission("inventory:indent")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, payload.site_id)

    mat = db.execute(
        text("SELECT id FROM material_catalog WHERE id = :mid AND company_id = :cid"),
        {"mid": payload.material_id, "cid": user.company_id},
    ).first()
    if not mat:
        raise HTTPException(status_code=404, detail="Material not found")

    if payload.boq_item_id is not None:
        boq = db.execute(
            text("SELECT id FROM boq_items WHERE id = :bid AND site_id = :sid AND company_id = :cid"),
            {"bid": payload.boq_item_id, "sid": payload.site_id, "cid": user.company_id},
        ).first()
        if not boq:
            raise HTTPException(status_code=400, detail="BOQ item does not belong to the selected site")

    indent_no = (payload.indent_no or "").strip() or _next_doc_no(db, user.company_id, "material_indents", "indent_no", "IND")

    try:
        res = db.execute(
            text("""
                INSERT INTO material_indents
                (company_id, site_id, material_id, boq_item_id, indent_no, requested_qty,
                 required_by_date, priority, status, notes, requested_by)
                VALUES (:cid, :sid, :mid, :bid, :ino, :qty, :req_date, :prio, 'PENDING', :notes, :uid)
            """),
            {
                "cid": user.company_id,
                "sid": payload.site_id,
                "mid": payload.material_id,
                "bid": payload.boq_item_id,
                "ino": indent_no,
                "qty": payload.requested_qty,
                "req_date": payload.required_by_date,
                "prio": payload.priority,
                "notes": payload.notes,
                "uid": user.user_id,
            },
        )
        indent_id = res.lastrowid
        log_audit(db, user.company_id, user.user_id, "INDENT_CREATE", "MATERIAL_INDENT", indent_id, {"indent_no": indent_no, "qty": payload.requested_qty})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Indent number already exists")

    return {"id": indent_id, "indent_no": indent_no, "status": "PENDING"}


@router.post("/indents/{indent_id}/approve")
def approve_indent(
    indent_id: int,
    user: TenantUser = Depends(require_permission("inventory:manage")),
    db: Session = Depends(get_db),
):
    row = db.execute(
        text("SELECT id, site_id, status FROM material_indents WHERE id = :id AND company_id = :cid"),
        {"id": indent_id, "cid": user.company_id},
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Indent not found")
    _assert_site_access(db, user, row["site_id"])
    if row["status"] != "PENDING":
        raise HTTPException(status_code=400, detail="Only pending indents can be approved")

    db.execute(
        text("UPDATE material_indents SET status = 'APPROVED', approved_by = :uid WHERE id = :id"),
        {"uid": user.user_id, "id": indent_id},
    )
    log_audit(db, user.company_id, user.user_id, "INDENT_APPROVE", "MATERIAL_INDENT", indent_id)
    db.commit()
    return {"id": indent_id, "status": "APPROVED"}


@router.post("/indents/{indent_id}/reject")
def reject_indent(
    indent_id: int,
    user: TenantUser = Depends(require_permission("inventory:manage")),
    db: Session = Depends(get_db),
):
    row = db.execute(
        text("SELECT id, site_id, status FROM material_indents WHERE id = :id AND company_id = :cid"),
        {"id": indent_id, "cid": user.company_id},
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Indent not found")
    _assert_site_access(db, user, row["site_id"])
    if row["status"] != "PENDING":
        raise HTTPException(status_code=400, detail="Only pending indents can be rejected")

    db.execute(
        text("UPDATE material_indents SET status = 'REJECTED', approved_by = :uid WHERE id = :id"),
        {"uid": user.user_id, "id": indent_id},
    )
    log_audit(db, user.company_id, user.user_id, "INDENT_REJECT", "MATERIAL_INDENT", indent_id)
    db.commit()
    return {"id": indent_id, "status": "REJECTED"}


# ========================
# 3. PURCHASE ORDERS
# ========================
@router.get("/purchase-orders")
def list_purchase_orders(
    site_id: Optional[int] = Query(default=None),
    status: Optional[str] = Query(default=None),
    vendor_id: Optional[int] = Query(default=None),
    user: TenantUser = Depends(require_permission("inventory:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "po", site_id, params)
    if scope_sql is None:
        return []

    extras = []
    if status:
        extras.append("AND po.status = :status")
        params["status"] = status
    if vendor_id:
        extras.append("AND po.vendor_id = :vid")
        params["vid"] = vendor_id

    rows = db.execute(
        text(f"""
            SELECT
                po.id, po.po_no, po.po_date, po.expected_delivery,
                po.site_id, s.name AS site_name,
                po.vendor_id, p.name AS vendor_name,
                po.indent_id, i.indent_no,
                po.material_id, m.material_code, m.name AS material_name, m.unit,
                po.ordered_qty, po.received_qty, po.unit_rate, po.gst_rate,
                po.subtotal, po.gst_amount, po.total_amount, po.status, po.notes
            FROM purchase_orders po
            JOIN sites s ON po.site_id = s.id
            JOIN parties p ON po.vendor_id = p.id
            JOIN material_catalog m ON po.material_id = m.id
            LEFT JOIN material_indents i ON po.indent_id = i.id
            WHERE po.company_id = :cid {scope_sql} {' '.join(extras)}
            ORDER BY FIELD(po.status, 'ISSUED', 'PARTIAL', 'DRAFT', 'RECEIVED', 'CANCELLED'), po.id DESC
            LIMIT 200
        """),
        params,
    ).mappings().all()

    return [
        {
            "id": r["id"],
            "po_no": r["po_no"],
            "po_date": str(r["po_date"]),
            "expected_delivery": str(r["expected_delivery"]) if r["expected_delivery"] else None,
            "site_id": r["site_id"],
            "site_name": r["site_name"],
            "vendor_id": r["vendor_id"],
            "vendor_name": r["vendor_name"],
            "indent_id": r["indent_id"],
            "indent_no": r["indent_no"],
            "material_id": r["material_id"],
            "material_code": r["material_code"],
            "material_name": r["material_name"],
            "unit": r["unit"],
            "ordered_qty": float(r["ordered_qty"]),
            "received_qty": float(r["received_qty"]),
            "pending_qty": round(max(float(r["ordered_qty"]) - float(r["received_qty"]), 0.0), 3),
            "unit_rate": float(r["unit_rate"]),
            "gst_rate": float(r["gst_rate"]),
            "subtotal": float(r["subtotal"]),
            "gst_amount": float(r["gst_amount"]),
            "total_amount": float(r["total_amount"]),
            "status": r["status"],
            "notes": r["notes"],
        }
        for r in rows
    ]


@router.post("/purchase-orders", status_code=201)
def create_purchase_order(
    payload: PurchaseOrderCreate,
    user: TenantUser = Depends(require_permission("inventory:manage")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, payload.site_id)

    vendor = db.execute(
        text("SELECT id FROM parties WHERE id = :pid AND company_id = :cid"),
        {"pid": payload.vendor_id, "cid": user.company_id},
    ).first()
    if not vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")

    mat = db.execute(
        text("SELECT id FROM material_catalog WHERE id = :mid AND company_id = :cid"),
        {"mid": payload.material_id, "cid": user.company_id},
    ).first()
    if not mat:
        raise HTTPException(status_code=404, detail="Material not found")

    if payload.indent_id is not None:
        ind = db.execute(
            text("SELECT id, status FROM material_indents WHERE id = :iid AND company_id = :cid"),
            {"iid": payload.indent_id, "cid": user.company_id},
        ).mappings().first()
        if not ind:
            raise HTTPException(status_code=404, detail="Referenced indent not found")
        if ind["status"] == "REJECTED":
            raise HTTPException(status_code=400, detail="Cannot create PO from a rejected indent")

    subtotal = round(payload.ordered_qty * payload.unit_rate, 2)
    gst_amount = round(subtotal * (payload.gst_rate / 100.0), 2)
    total_amount = round(subtotal + gst_amount, 2)
    po_no = (payload.po_no or "").strip() or _next_doc_no(db, user.company_id, "purchase_orders", "po_no", "PO")

    try:
        res = db.execute(
            text("""
                INSERT INTO purchase_orders
                (company_id, site_id, vendor_id, indent_id, boq_item_id, material_id,
                 po_no, po_date, expected_delivery, ordered_qty, received_qty,
                 unit_rate, gst_rate, subtotal, gst_amount, total_amount, status, notes, created_by)
                VALUES
                (:cid, :sid, :vid, :iid, :bid, :mid,
                 :pono, :pdate, :exp, :oqty, 0,
                 :rate, :grate, :sub, :gamt, :tot, 'ISSUED', :notes, :uid)
            """),
            {
                "cid": user.company_id,
                "sid": payload.site_id,
                "vid": payload.vendor_id,
                "iid": payload.indent_id,
                "bid": payload.boq_item_id,
                "mid": payload.material_id,
                "pono": po_no,
                "pdate": payload.po_date,
                "exp": payload.expected_delivery,
                "oqty": payload.ordered_qty,
                "rate": payload.unit_rate,
                "grate": payload.gst_rate,
                "sub": subtotal,
                "gamt": gst_amount,
                "tot": total_amount,
                "notes": payload.notes,
                "uid": user.user_id,
            },
        )
        po_id = res.lastrowid

        if payload.indent_id is not None:
            db.execute(
                text("UPDATE material_indents SET status = 'ORDERED', approved_by = COALESCE(approved_by, :uid) WHERE id = :iid"),
                {"uid": user.user_id, "iid": payload.indent_id},
            )

        log_audit(db, user.company_id, user.user_id, "PO_CREATE", "PURCHASE_ORDER", po_id, {"po_no": po_no, "total": total_amount})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Purchase Order number already exists")

    return {"id": po_id, "po_no": po_no, "total_amount": total_amount, "status": "ISSUED"}


@router.patch("/purchase-orders/{po_id}/cancel")
def cancel_purchase_order(
    po_id: int,
    user: TenantUser = Depends(require_permission("inventory:manage")),
    db: Session = Depends(get_db),
):
    po = db.execute(
        text("SELECT id, site_id, received_qty, status FROM purchase_orders WHERE id = :id AND company_id = :cid"),
        {"id": po_id, "cid": user.company_id},
    ).mappings().first()
    if not po:
        raise HTTPException(status_code=404, detail="Purchase Order not found")
    _assert_site_access(db, user, po["site_id"])
    if float(po["received_qty"] or 0) > 0:
        raise HTTPException(status_code=400, detail="Cannot cancel a PO that already has GRN receipts")
    if po["status"] == "CANCELLED":
        raise HTTPException(status_code=400, detail="PO is already cancelled")

    db.execute(text("UPDATE purchase_orders SET status = 'CANCELLED' WHERE id = :id"), {"id": po_id})
    log_audit(db, user.company_id, user.user_id, "PO_CANCEL", "PURCHASE_ORDER", po_id)
    db.commit()
    return {"id": po_id, "status": "CANCELLED"}


# ========================
# 4. GRN (GOODS RECEIPT NOTES)
# ========================
@router.get("/grns")
def list_grns(
    site_id: Optional[int] = Query(default=None),
    po_id: Optional[int] = Query(default=None),
    user: TenantUser = Depends(require_permission("inventory:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "g", site_id, params)
    if scope_sql is None:
        return []

    extra = ""
    if po_id:
        extra = "AND g.po_id = :po_id"
        params["po_id"] = po_id

    rows = db.execute(
        text(f"""
            SELECT
                g.id, g.grn_no, g.received_date, g.challan_no, g.vehicle_no,
                g.site_id, s.name AS site_name,
                g.po_id, po.po_no, p.name AS vendor_name,
                g.material_id, m.material_code, m.name AS material_name, m.unit,
                g.received_qty, g.rejected_qty, g.accepted_qty, g.remarks,
                u.full_name AS received_by_name
            FROM grn_entries g
            JOIN sites s ON g.site_id = s.id
            JOIN purchase_orders po ON g.po_id = po.id
            JOIN parties p ON po.vendor_id = p.id
            JOIN material_catalog m ON g.material_id = m.id
            JOIN users u ON g.received_by = u.id
            WHERE g.company_id = :cid {scope_sql} {extra}
            ORDER BY g.received_date DESC, g.id DESC
            LIMIT 200
        """),
        params,
    ).mappings().all()

    return [
        {
            "id": r["id"],
            "grn_no": r["grn_no"],
            "received_date": str(r["received_date"]),
            "challan_no": r["challan_no"],
            "vehicle_no": r["vehicle_no"],
            "site_id": r["site_id"],
            "site_name": r["site_name"],
            "po_id": r["po_id"],
            "po_no": r["po_no"],
            "vendor_name": r["vendor_name"],
            "material_id": r["material_id"],
            "material_code": r["material_code"],
            "material_name": r["material_name"],
            "unit": r["unit"],
            "received_qty": float(r["received_qty"]),
            "rejected_qty": float(r["rejected_qty"]),
            "accepted_qty": float(r["accepted_qty"]),
            "remarks": r["remarks"],
            "received_by_name": r["received_by_name"],
        }
        for r in rows
    ]


@router.post("/grns", status_code=201)
def create_grn(
    payload: GRNCreate,
    user: TenantUser = Depends(require_permission("inventory:indent")),
    db: Session = Depends(get_db),
):
    po = db.execute(
        text("""
            SELECT id, site_id, material_id, boq_item_id, po_no, ordered_qty, received_qty, status
            FROM purchase_orders
            WHERE id = :pid AND company_id = :cid
        """),
        {"pid": payload.po_id, "cid": user.company_id},
    ).mappings().first()
    if not po:
        raise HTTPException(status_code=404, detail="Purchase Order not found")
    _assert_site_access(db, user, po["site_id"])

    if po["status"] in ("CANCELLED", "RECEIVED"):
        raise HTTPException(status_code=400, detail=f"Cannot record GRN for a {po['status']} Purchase Order")

    accepted_qty = round(payload.received_qty - payload.rejected_qty, 3)
    if accepted_qty <= 0:
        raise HTTPException(status_code=400, detail="Accepted quantity (received - rejected) must be greater than 0")

    grn_no = (payload.grn_no or "").strip() or _next_doc_no(db, user.company_id, "grn_entries", "grn_no", "GRN")

    try:
        res = db.execute(
            text("""
                INSERT INTO grn_entries
                (company_id, site_id, po_id, material_id, grn_no, received_date,
                 challan_no, vehicle_no, received_qty, rejected_qty, accepted_qty, remarks, received_by)
                VALUES
                (:cid, :sid, :poid, :mid, :grn, :rdate,
                 :ch, :veh, :rqty, :rej, :acc, :rem, :uid)
            """),
            {
                "cid": user.company_id,
                "sid": po["site_id"],
                "poid": po["id"],
                "mid": po["material_id"],
                "grn": grn_no,
                "rdate": payload.received_date,
                "ch": payload.challan_no,
                "veh": payload.vehicle_no,
                "rqty": payload.received_qty,
                "rej": payload.rejected_qty,
                "acc": accepted_qty,
                "rem": payload.remarks,
                "uid": user.user_id,
            },
        )
        grn_id = res.lastrowid

        # Update Purchase Order received_qty and status
        new_received = round(float(po["received_qty"]) + accepted_qty, 3)
        new_status = "RECEIVED" if new_received >= float(po["ordered_qty"]) else "PARTIAL"
        db.execute(
            text("UPDATE purchase_orders SET received_qty = :rq, status = :st WHERE id = :id"),
            {"rq": new_received, "st": new_status, "id": po["id"]},
        )

        # Auto-post stock IN movement to site_stock_ledger
        note_parts = [f"GRN {grn_no} against {po['po_no']}"]
        if payload.challan_no:
            note_parts.append(f"Challan: {payload.challan_no}")
        db.execute(
            text("""
                INSERT INTO site_stock_ledger
                (company_id, site_id, material_id, boq_item_id, txn_date, txn_type,
                 qty_change, ref_type, ref_id, notes, created_by)
                VALUES
                (:cid, :sid, :mid, :bid, :tdate, 'IN', :qty, 'GRN', :ref_id, :notes, :uid)
            """),
            {
                "cid": user.company_id,
                "sid": po["site_id"],
                "mid": po["material_id"],
                "bid": po["boq_item_id"],
                "tdate": payload.received_date,
                "qty": accepted_qty,
                "ref_id": grn_id,
                "notes": " | ".join(note_parts)[:255],
                "uid": user.user_id,
            },
        )

        log_audit(
            db,
            user.company_id,
            user.user_id,
            "GRN_CREATE",
            "GRN",
            grn_id,
            {"grn_no": grn_no, "po_no": po["po_no"], "accepted_qty": accepted_qty, "po_status": new_status},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="GRN number already exists")

    return {
        "id": grn_id,
        "grn_no": grn_no,
        "accepted_qty": accepted_qty,
        "po_status": new_status,
        "message": "GRN recorded and site stock updated",
    }


# ========================
# 5. SITE STOCK BALANCES, CONSUMPTION & TRANSFERS
# ========================
@router.get("/stock")
def get_site_stock(
    site_id: Optional[int] = Query(default=None),
    category: Optional[str] = Query(default=None),
    low_stock_only: bool = Query(default=False),
    user: TenantUser = Depends(require_permission("inventory:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "sl", site_id, params)
    if scope_sql is None:
        return {"summary": {"total_stock_value": 0.0, "low_stock_count": 0, "tracked_skus": 0}, "items": []}

    cat_sql = ""
    if category:
        cat_sql = "AND m.category = :cat"
        params["cat"] = category

    rows = db.execute(
        text(f"""
            SELECT
                sl.site_id, s.name AS site_name,
                sl.material_id, m.material_code, m.name AS material_name, m.category,
                m.unit, m.reorder_level, m.standard_rate,
                SUM(sl.qty_change) AS on_hand_qty,
                SUM(CASE WHEN sl.qty_change > 0 THEN sl.qty_change ELSE 0 END) AS total_in,
                SUM(CASE WHEN sl.qty_change < 0 THEN ABS(sl.qty_change) ELSE 0 END) AS total_out,
                MAX(sl.txn_date) AS last_txn_date
            FROM site_stock_ledger sl
            JOIN sites s ON sl.site_id = s.id
            JOIN material_catalog m ON sl.material_id = m.id
            WHERE sl.company_id = :cid {scope_sql} {cat_sql}
            GROUP BY sl.site_id, s.name, sl.material_id, m.material_code, m.name, m.category,
                     m.unit, m.reorder_level, m.standard_rate
            ORDER BY s.name ASC, m.name ASC
        """),
        params,
    ).mappings().all()

    items = []
    total_value = 0.0
    low_count = 0
    for r in rows:
        on_hand = round(float(r["on_hand_qty"] or 0), 3)
        reorder = round(float(r["reorder_level"] or 0), 3)
        rate = float(r["standard_rate"] or 0)
        value = round(max(on_hand, 0.0) * rate, 2)
        is_low = reorder > 0 and on_hand <= reorder
        if is_low:
            low_count += 1
        total_value += value
        if low_stock_only and not is_low:
            continue
        items.append({
            "site_id": r["site_id"],
            "site_name": r["site_name"],
            "material_id": r["material_id"],
            "material_code": r["material_code"],
            "material_name": r["material_name"],
            "category": r["category"],
            "unit": r["unit"],
            "on_hand_qty": on_hand,
            "total_in": round(float(r["total_in"] or 0), 3),
            "total_out": round(float(r["total_out"] or 0), 3),
            "reorder_level": reorder,
            "standard_rate": rate,
            "stock_value": value,
            "is_low_stock": is_low,
            "last_txn_date": str(r["last_txn_date"]) if r["last_txn_date"] else None,
        })

    return {
        "summary": {
            "total_stock_value": round(total_value, 2),
            "low_stock_count": low_count,
            "tracked_skus": len(rows),
        },
        "items": items,
    }


@router.get("/stock/movements")
def list_stock_movements(
    site_id: Optional[int] = Query(default=None),
    material_id: Optional[int] = Query(default=None),
    user: TenantUser = Depends(require_permission("inventory:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "sl", site_id, params)
    if scope_sql is None:
        return []

    mat_sql = ""
    if material_id:
        mat_sql = "AND sl.material_id = :mid"
        params["mid"] = material_id

    rows = db.execute(
        text(f"""
            SELECT
                sl.id, sl.txn_date, sl.txn_type, sl.qty_change, sl.ref_type, sl.notes,
                s.name AS site_name, m.material_code, m.name AS material_name, m.unit,
                b.item_code AS boq_code, u.full_name AS created_by_name
            FROM site_stock_ledger sl
            JOIN sites s ON sl.site_id = s.id
            JOIN material_catalog m ON sl.material_id = m.id
            LEFT JOIN boq_items b ON sl.boq_item_id = b.id
            JOIN users u ON sl.created_by = u.id
            WHERE sl.company_id = :cid {scope_sql} {mat_sql}
            ORDER BY sl.txn_date DESC, sl.id DESC
            LIMIT 100
        """),
        params,
    ).mappings().all()

    return [
        {
            "id": r["id"],
            "txn_date": str(r["txn_date"]),
            "txn_type": r["txn_type"],
            "qty_change": float(r["qty_change"]),
            "ref_type": r["ref_type"],
            "notes": r["notes"],
            "site_name": r["site_name"],
            "material_code": r["material_code"],
            "material_name": r["material_name"],
            "unit": r["unit"],
            "boq_code": r["boq_code"],
            "created_by_name": r["created_by_name"],
        }
        for r in rows
    ]


@router.post("/stock/issue", status_code=201)
def issue_site_stock(
    payload: StockIssueRequest,
    user: TenantUser = Depends(require_permission("inventory:indent")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, payload.site_id)

    on_hand = float(
        db.execute(
            text("""
                SELECT COALESCE(SUM(qty_change), 0)
                FROM site_stock_ledger
                WHERE company_id = :cid AND site_id = :sid AND material_id = :mid
            """),
            {"cid": user.company_id, "sid": payload.site_id, "mid": payload.material_id},
        ).scalar() or 0
    )
    if payload.quantity > on_hand + 1e-6:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient stock on site (available: {round(on_hand, 3)}, requested: {payload.quantity})",
        )

    res = db.execute(
        text("""
            INSERT INTO site_stock_ledger
            (company_id, site_id, material_id, boq_item_id, txn_date, txn_type,
             qty_change, ref_type, notes, created_by)
            VALUES
            (:cid, :sid, :mid, :bid, :tdate, 'OUT', :qty, 'ISSUE', :notes, :uid)
        """),
        {
            "cid": user.company_id,
            "sid": payload.site_id,
            "mid": payload.material_id,
            "bid": payload.boq_item_id,
            "tdate": payload.txn_date,
            "qty": -abs(payload.quantity),
            "notes": payload.notes or "Issued for site work",
            "uid": user.user_id,
        },
    )
    log_audit(
        db,
        user.company_id,
        user.user_id,
        "STOCK_ISSUE",
        "SITE_STOCK",
        res.lastrowid,
        {"site_id": payload.site_id, "material_id": payload.material_id, "qty": payload.quantity},
    )
    db.commit()
    return {"id": res.lastrowid, "remaining_qty": round(on_hand - payload.quantity, 3), "message": "Material issued"}


@router.post("/stock/transfer", status_code=201)
def transfer_site_stock(
    payload: StockTransferRequest,
    user: TenantUser = Depends(require_permission("inventory:manage")),
    db: Session = Depends(get_db),
):
    if payload.from_site_id == payload.to_site_id:
        raise HTTPException(status_code=400, detail="Source and destination sites must be different")
    _assert_site_access(db, user, payload.from_site_id)
    _assert_site_access(db, user, payload.to_site_id)

    on_hand = float(
        db.execute(
            text("""
                SELECT COALESCE(SUM(qty_change), 0)
                FROM site_stock_ledger
                WHERE company_id = :cid AND site_id = :sid AND material_id = :mid
            """),
            {"cid": user.company_id, "sid": payload.from_site_id, "mid": payload.material_id},
        ).scalar() or 0
    )
    if payload.quantity > on_hand + 1e-6:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient stock at source site (available: {round(on_hand, 3)})",
        )

    sites = db.execute(
        text("SELECT id, name FROM sites WHERE id IN (:f, :t) AND company_id = :cid"),
        {"f": payload.from_site_id, "t": payload.to_site_id, "cid": user.company_id},
    ).mappings().all()
    site_map = {s["id"]: s["name"] for s in sites}
    note_suffix = f" ({payload.notes})" if payload.notes else ""

    out_res = db.execute(
        text("""
            INSERT INTO site_stock_ledger
            (company_id, site_id, material_id, txn_date, txn_type, qty_change, ref_type, notes, created_by)
            VALUES (:cid, :sid, :mid, :tdate, 'TRANSFER_OUT', :qty, 'TRANSFER', :notes, :uid)
        """),
        {
            "cid": user.company_id,
            "sid": payload.from_site_id,
            "mid": payload.material_id,
            "tdate": payload.txn_date,
            "qty": -abs(payload.quantity),
            "notes": f"Transferred to {site_map.get(payload.to_site_id, payload.to_site_id)}{note_suffix}"[:255],
            "uid": user.user_id,
        },
    )
    in_res = db.execute(
        text("""
            INSERT INTO site_stock_ledger
            (company_id, site_id, material_id, txn_date, txn_type, qty_change, ref_type, ref_id, notes, created_by)
            VALUES (:cid, :sid, :mid, :tdate, 'TRANSFER_IN', :qty, 'TRANSFER', :ref_id, :notes, :uid)
        """),
        {
            "cid": user.company_id,
            "sid": payload.to_site_id,
            "mid": payload.material_id,
            "tdate": payload.txn_date,
            "qty": abs(payload.quantity),
            "ref_id": out_res.lastrowid,
            "notes": f"Received from {site_map.get(payload.from_site_id, payload.from_site_id)}{note_suffix}"[:255],
            "uid": user.user_id,
        },
    )

    log_audit(
        db,
        user.company_id,
        user.user_id,
        "STOCK_TRANSFER",
        "SITE_STOCK",
        out_res.lastrowid,
        {
            "from_site_id": payload.from_site_id,
            "to_site_id": payload.to_site_id,
            "material_id": payload.material_id,
            "qty": payload.quantity,
            "in_id": in_res.lastrowid,
        },
    )
    db.commit()
    return {"message": "Stock transferred between sites", "quantity": payload.quantity}
