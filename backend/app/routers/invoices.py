import csv
import io
import math
from datetime import date
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.deps.auth import TenantUser, require_permission
from app.schemas.schemas import InvoiceCreate, InvoiceSettleRequest

router = APIRouter(prefix="/api/v1/invoices", tags=["Invoices, GST/TDS & AR/AP"])


def _site_scope_clause(user: TenantUser, site_id: Optional[int], alias: str, params: dict) -> Optional[str]:
    can_view_all = "*" in user.permissions or "site:view_all" in user.permissions
    if site_id:
        if not can_view_all and site_id not in user.assigned_site_ids:
            raise HTTPException(status_code=403, detail="Not authorized for this site")
        params["site_id"] = site_id
        return f"{alias}.site_id = :site_id"
    if not can_view_all:
        if not user.assigned_site_ids:
            return None
        placeholders = ", ".join(f":sid_{i}" for i in range(len(user.assigned_site_ids)))
        for i, sid in enumerate(user.assigned_site_ids):
            params[f"sid_{i}"] = sid
        return f"{alias}.site_id IN ({placeholders})"
    return ""


@router.get("/summary")
def get_invoice_summary(
    site_id: Optional[int] = Query(default=None),
    user: TenantUser = Depends(require_permission("invoice:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope = _site_scope_clause(user, site_id, "i", params)
    empty_aging = {"current": 0.0, "days_1_30": 0.0, "days_31_60": 0.0, "days_60_plus": 0.0}
    if scope is None:
        return {
            "total_payable_due": 0.0,
            "total_receivable_due": 0.0,
            "total_tds_deducted": 0.0,
            "total_retention_held": 0.0,
            "total_gst_input": 0.0,
            "total_gst_output": 0.0,
            "aging": {"PAYABLE": dict(empty_aging), "RECEIVABLE": dict(empty_aging)},
        }

    scope_sql = f"AND {scope}" if scope else ""
    rows = db.execute(
        text(f"""
            SELECT invoice_type, due_date, invoice_date, net_payable, paid_amount,
                   cgst_amount, sgst_amount, igst_amount, tds_amount, retention_amount, status
            FROM invoices i
            WHERE i.company_id = :cid AND i.status != 'CANCELLED' {scope_sql}
        """),
        params,
    ).mappings().all()

    today = date.today()
    payable_due = 0.0
    receivable_due = 0.0
    tds_total = 0.0
    retention_total = 0.0
    gst_input = 0.0
    gst_output = 0.0
    aging = {"PAYABLE": dict(empty_aging), "RECEIVABLE": dict(empty_aging)}

    for r in rows:
        inv_type = r["invoice_type"]
        due_bal = max(0.0, float(r["net_payable"]) - float(r["paid_amount"]))
        gst_amt = float(r["cgst_amount"]) + float(r["sgst_amount"]) + float(r["igst_amount"])
        tds_total += float(r["tds_amount"])
        retention_total += float(r["retention_amount"])

        if inv_type == "PAYABLE":
            payable_due += due_bal
            gst_input += gst_amt
        else:
            receivable_due += due_bal
            gst_output += gst_amt

        if due_bal > 0:
            ref_due = r["due_date"] or r["invoice_date"]
            days_past = (today - ref_due).days if ref_due else 0
            if days_past <= 0:
                aging[inv_type]["current"] += due_bal
            elif days_past <= 30:
                aging[inv_type]["days_1_30"] += due_bal
            elif days_past <= 60:
                aging[inv_type]["days_31_60"] += due_bal
            else:
                aging[inv_type]["days_60_plus"] += due_bal

    return {
        "total_payable_due": round(payable_due, 2),
        "total_receivable_due": round(receivable_due, 2),
        "total_tds_deducted": round(tds_total, 2),
        "total_retention_held": round(retention_total, 2),
        "total_gst_input": round(gst_input, 2),
        "total_gst_output": round(gst_output, 2),
        "aging": {
            k: {bk: round(bv, 2) for bk, bv in v.items()}
            for k, v in aging.items()
        },
    }


@router.get("")
def list_invoices(
    invoice_type: Optional[str] = Query(default=None),
    status: Optional[str] = Query(default=None),
    site_id: Optional[int] = Query(default=None),
    party_id: Optional[int] = Query(default=None),
    search: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=200),
    user: TenantUser = Depends(require_permission("invoice:view")),
    db: Session = Depends(get_db),
):
    filters = ["i.company_id = :cid"]
    params: dict = {"cid": user.company_id}

    scope = _site_scope_clause(user, site_id, "i", params)
    if scope is None:
        return {"items": [], "total": 0, "page": page, "page_size": page_size, "total_pages": 1}
    if scope:
        filters.append(scope)

    if invoice_type:
        filters.append("i.invoice_type = :itype")
        params["itype"] = invoice_type
    if status:
        filters.append("i.status = :status")
        params["status"] = status
    if party_id:
        filters.append("i.party_id = :party_id")
        params["party_id"] = party_id
    if search:
        filters.append("(i.invoice_no LIKE :q OR p.name LIKE :q OR s.name LIKE :q OR i.notes LIKE :q)")
        params["q"] = f"%{search.strip()}%"

    where_sql = " AND ".join(filters)

    total = db.execute(
        text(f"""
            SELECT COUNT(*)
            FROM invoices i
            JOIN sites s ON i.site_id = s.id
            JOIN parties p ON i.party_id = p.id
            WHERE {where_sql}
        """),
        params,
    ).scalar_one()

    offset = (page - 1) * page_size
    rows = db.execute(
        text(f"""
            SELECT i.*, s.name AS site_name, p.name AS party_name, p.gstin AS party_gstin,
                   b.item_code AS boq_item_code
            FROM invoices i
            JOIN sites s ON i.site_id = s.id
            JOIN parties p ON i.party_id = p.id
            LEFT JOIN boq_items b ON i.boq_item_id = b.id
            WHERE {where_sql}
            ORDER BY i.invoice_date DESC, i.id DESC
            LIMIT :limit OFFSET :offset
        """),
        {**params, "limit": page_size, "offset": offset},
    ).mappings().all()

    today = date.today()
    items = []
    for r in rows:
        d = dict(r)
        for num_col in (
            "subtotal", "gst_rate", "cgst_amount", "sgst_amount", "igst_amount",
            "tds_rate", "tds_amount", "retention_pct", "retention_amount",
            "gross_total", "net_payable", "paid_amount",
        ):
            d[num_col] = float(d[num_col] or 0)
        balance_due = max(0.0, round(d["net_payable"] - d["paid_amount"], 2))
        d["balance_due"] = balance_due
        ref_due = d["due_date"] or d["invoice_date"]
        d["days_overdue"] = max(0, (today - ref_due).days) if (balance_due > 0 and d["status"] != "CANCELLED" and ref_due) else 0
        items.append(d)

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
    }


@router.post("")
def create_invoice(
    body: InvoiceCreate,
    user: TenantUser = Depends(require_permission("invoice:manage")),
    db: Session = Depends(get_db),
):
    can_view_all = "*" in user.permissions or "site:view_all" in user.permissions
    if not can_view_all and body.site_id not in user.assigned_site_ids:
        raise HTTPException(status_code=403, detail="Not assigned to this site")

    site_ok = db.execute(
        text("SELECT id FROM sites WHERE id = :sid AND company_id = :cid"),
        {"sid": body.site_id, "cid": user.company_id},
    ).first()
    if not site_ok:
        raise HTTPException(status_code=404, detail="Site not found")

    party_ok = db.execute(
        text("SELECT id FROM parties WHERE id = :pid AND company_id = :cid"),
        {"pid": body.party_id, "cid": user.company_id},
    ).first()
    if not party_ok:
        raise HTTPException(status_code=404, detail="Party not found")

    if body.boq_item_id is not None:
        boq_ok = db.execute(
            text("SELECT id FROM boq_items WHERE id = :bid AND site_id = :sid AND company_id = :cid"),
            {"bid": body.boq_item_id, "sid": body.site_id, "cid": user.company_id},
        ).first()
        if not boq_ok:
            raise HTTPException(status_code=400, detail="Selected BOQ item does not belong to this site")

    inv_no = body.invoice_no.strip().upper()
    dup = db.execute(
        text("SELECT id FROM invoices WHERE company_id = :cid AND invoice_type = :itype AND invoice_no = :ino"),
        {"cid": user.company_id, "itype": body.invoice_type, "ino": inv_no},
    ).first()
    if dup:
        raise HTTPException(status_code=400, detail=f"Invoice number '{inv_no}' already exists")

    subtotal = round(body.subtotal, 2)
    gst_rate = 0.0 if body.gst_type == "EXEMPT" else round(body.gst_rate, 2)
    total_gst = round(subtotal * gst_rate / 100.0, 2)

    if body.gst_type == "INTRA_STATE":
        cgst = round(total_gst / 2.0, 2)
        sgst = round(total_gst - cgst, 2)
        igst = 0.0
    elif body.gst_type == "INTER_STATE":
        cgst = 0.0
        sgst = 0.0
        igst = total_gst
    else:
        cgst = sgst = igst = 0.0

    tds_amount = round(subtotal * body.tds_rate / 100.0, 2)
    retention_amount = round(subtotal * body.retention_pct / 100.0, 2)
    gross_total = round(subtotal + cgst + sgst + igst, 2)
    net_payable = round(gross_total - tds_amount - retention_amount, 2)
    if net_payable <= 0:
        raise HTTPException(status_code=400, detail="Net payable must be greater than zero")

    res = db.execute(
        text("""
            INSERT INTO invoices
            (company_id, site_id, party_id, boq_item_id, invoice_type, invoice_no, invoice_date, due_date,
             subtotal, gst_rate, gst_type, cgst_amount, sgst_amount, igst_amount,
             tds_rate, tds_amount, retention_pct, retention_amount,
             gross_total, net_payable, paid_amount, status, bill_attachment_url, notes, created_by)
            VALUES
            (:cid, :site_id, :party_id, :boq_item_id, :invoice_type, :invoice_no, :invoice_date, :due_date,
             :subtotal, :gst_rate, :gst_type, :cgst, :sgst, :igst,
             :tds_rate, :tds_amount, :retention_pct, :retention_amount,
             :gross_total, :net_payable, 0.00, 'UNPAID', :bill_url, :notes, :uid)
        """),
        {
            "cid": user.company_id,
            "site_id": body.site_id,
            "party_id": body.party_id,
            "boq_item_id": body.boq_item_id,
            "invoice_type": body.invoice_type,
            "invoice_no": inv_no,
            "invoice_date": body.invoice_date,
            "due_date": body.due_date,
            "subtotal": subtotal,
            "gst_rate": gst_rate,
            "gst_type": body.gst_type,
            "cgst": cgst,
            "sgst": sgst,
            "igst": igst,
            "tds_rate": body.tds_rate,
            "tds_amount": tds_amount,
            "retention_pct": body.retention_pct,
            "retention_amount": retention_amount,
            "gross_total": gross_total,
            "net_payable": net_payable,
            "bill_url": body.bill_attachment_url,
            "notes": body.notes,
            "uid": user.user_id,
        },
    )
    invoice_id = res.lastrowid
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="INVOICE_CREATED",
        entity_type="invoice",
        entity_id=invoice_id,
        payload={
            "invoice_type": body.invoice_type,
            "invoice_no": inv_no,
            "net_payable": net_payable,
            "site_id": body.site_id,
            "party_id": body.party_id,
        },
    )
    db.commit()
    return {"id": invoice_id, "message": "Invoice created", "net_payable": net_payable}


@router.post("/{invoice_id}/settle")
def settle_invoice(
    invoice_id: int,
    body: InvoiceSettleRequest,
    user: TenantUser = Depends(require_permission("invoice:manage")),
    db: Session = Depends(get_db),
):
    inv = db.execute(
        text("""
            SELECT i.*, p.name AS party_name
            FROM invoices i
            JOIN parties p ON i.party_id = p.id
            WHERE i.id = :iid AND i.company_id = :cid
        """),
        {"iid": invoice_id, "cid": user.company_id},
    ).mappings().first()

    if not inv:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if inv["status"] in ("PAID", "CANCELLED"):
        raise HTTPException(status_code=400, detail=f"Cannot settle an invoice with status {inv['status']}")

    remaining = round(float(inv["net_payable"]) - float(inv["paid_amount"]), 2)
    if body.amount > remaining + 0.01:
        raise HTTPException(status_code=400, detail=f"Settlement amount exceeds remaining balance (₹{remaining:,.2f})")

    entry_type = "PAYMENT" if inv["invoice_type"] == "PAYABLE" else "RECEIPT"
    status_val = "APPROVED" if ("*" in user.permissions or "ledger:approve" in user.permissions) else "PENDING"
    approved_by = user.user_id if status_val == "APPROVED" else None

    particulars = f"Settlement for {inv['invoice_no']} ({inv['party_name']})"
    ledger_res = db.execute(
        text("""
            INSERT INTO ledger_entries
            (company_id, site_id, party_id, boq_item_id, txn_date, entry_type, amount, payment_mode,
             ref_no, particulars, remarks, bill_attachment_url, approval_status, created_by, approved_by)
            VALUES
            (:cid, :site_id, :party_id, :boq_item_id, :txn_date, :entry_type, :amount, :payment_mode,
             :ref_no, :particulars, :remarks, :bill_url, :approval_status, :uid, :approved_by)
        """),
        {
            "cid": user.company_id,
            "site_id": inv["site_id"],
            "party_id": inv["party_id"],
            "boq_item_id": inv["boq_item_id"],
            "txn_date": body.txn_date,
            "entry_type": entry_type,
            "amount": round(body.amount, 2),
            "payment_mode": body.payment_mode,
            "ref_no": body.ref_no,
            "particulars": particulars[:255],
            "remarks": body.remarks,
            "bill_url": inv["bill_attachment_url"],
            "approval_status": status_val,
            "uid": user.user_id,
            "approved_by": approved_by,
        },
    )
    ledger_id = ledger_res.lastrowid

    db.execute(
        text("""
            INSERT INTO invoice_payments (company_id, invoice_id, ledger_entry_id, allocated_amount)
            VALUES (:cid, :iid, :lid, :amt)
        """),
        {"cid": user.company_id, "iid": invoice_id, "lid": ledger_id, "amt": round(body.amount, 2)},
    )

    new_paid = round(float(inv["paid_amount"]) + body.amount, 2)
    new_status = "PAID" if new_paid >= float(inv["net_payable"]) - 0.01 else "PARTIAL"

    db.execute(
        text("UPDATE invoices SET paid_amount = :paid, status = :status WHERE id = :iid AND company_id = :cid"),
        {"paid": new_paid, "status": new_status, "iid": invoice_id, "cid": user.company_id},
    )

    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="INVOICE_SETTLED",
        entity_type="invoice",
        entity_id=invoice_id,
        payload={"amount": body.amount, "ledger_entry_id": ledger_id, "new_status": new_status},
    )
    db.commit()
    return {"message": "Payment recorded and linked to cashbook", "ledger_entry_id": ledger_id, "status": new_status}


@router.patch("/{invoice_id}/cancel")
def cancel_invoice(
    invoice_id: int,
    user: TenantUser = Depends(require_permission("invoice:manage")),
    db: Session = Depends(get_db),
):
    inv = db.execute(
        text("SELECT id, paid_amount, status FROM invoices WHERE id = :iid AND company_id = :cid"),
        {"iid": invoice_id, "cid": user.company_id},
    ).mappings().first()
    if not inv:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if float(inv["paid_amount"]) > 0:
        raise HTTPException(status_code=400, detail="Cannot cancel an invoice that already has recorded payments")

    db.execute(
        text("UPDATE invoices SET status = 'CANCELLED' WHERE id = :iid AND company_id = :cid"),
        {"iid": invoice_id, "cid": user.company_id},
    )
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="INVOICE_CANCELLED",
        entity_type="invoice",
        entity_id=invoice_id,
    )
    db.commit()
    return {"message": "Invoice cancelled"}


@router.get("/party-statement/{party_id}")
def get_party_statement(
    party_id: int,
    format: Optional[str] = Query(default="json", pattern="^(json|csv)$"),
    user: TenantUser = Depends(require_permission("invoice:view")),
    db: Session = Depends(get_db),
):
    party = db.execute(
        text("SELECT * FROM parties WHERE id = :pid AND company_id = :cid"),
        {"pid": party_id, "cid": user.company_id},
    ).mappings().first()
    if not party:
        raise HTTPException(status_code=404, detail="Party not found")

    invs = db.execute(
        text("""
            SELECT i.id, i.invoice_date AS txn_date, i.invoice_no AS ref_no, i.invoice_type,
                   i.net_payable, i.gross_total, i.tds_amount, i.retention_amount, s.name AS site_name
            FROM invoices i
            JOIN sites s ON i.site_id = s.id
            WHERE i.company_id = :cid AND i.party_id = :pid AND i.status != 'CANCELLED'
        """),
        {"cid": user.company_id, "pid": party_id},
    ).mappings().all()

    txns = db.execute(
        text("""
            SELECT l.id, l.txn_date, l.ref_no, l.entry_type, l.amount, l.payment_mode,
                   l.particulars, s.name AS site_name
            FROM ledger_entries l
            JOIN sites s ON l.site_id = s.id
            WHERE l.company_id = :cid AND l.party_id = :pid AND l.approval_status = 'APPROVED'
        """),
        {"cid": user.company_id, "pid": party_id},
    ).mappings().all()

    lines = []
    total_billed = 0.0
    total_settled = 0.0
    total_retention = 0.0
    total_tds = 0.0

    for i in invs:
        net = float(i["net_payable"])
        total_billed += net
        total_retention += float(i["retention_amount"])
        total_tds += float(i["tds_amount"])
        # For Vendor/Subcontractor (PAYABLE), invoice increases what we owe (+credit).
        # For Client (RECEIVABLE), invoice increases what they owe us (+debit).
        is_payable = i["invoice_type"] == "PAYABLE"
        lines.append({
            "date": str(i["txn_date"]),
            "kind": "INVOICE",
            "site_name": i["site_name"],
            "ref_no": i["ref_no"],
            "description": f"{'Vendor Bill' if is_payable else 'Client RA Invoice'} {i['ref_no']}",
            "debit": 0.0 if is_payable else net,
            "credit": net if is_payable else 0.0,
        })

    for t in txns:
        amt = float(t["amount"])
        total_settled += amt
        is_payment = t["entry_type"] == "PAYMENT"
        lines.append({
            "date": str(t["txn_date"]),
            "kind": t["entry_type"],
            "site_name": t["site_name"],
            "ref_no": t["ref_no"] or t["payment_mode"],
            "description": t["particulars"],
            "debit": amt if is_payment else 0.0,
            "credit": 0.0 if is_payment else amt,
        })

    lines.sort(key=lambda x: (x["date"], 0 if x["kind"] == "INVOICE" else 1))

    running = 0.0
    for line in lines:
        running = round(running + line["credit"] - line["debit"], 2)
        line["running_balance"] = running

    if format == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Date", "Type", "Site", "Ref No", "Description", "Debit (INR)", "Credit (INR)", "Running Balance (INR)"])
        for line in lines:
            writer.writerow([
                line["date"],
                line["kind"],
                line["site_name"],
                line["ref_no"] or "",
                line["description"],
                f"{line['debit']:.2f}",
                f"{line['credit']:.2f}",
                f"{line['running_balance']:.2f}",
            ])
        buf.seek(0)
        safe_name = "".join(c if c.isalnum() or c in "-_" else "_" for c in party["name"])
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="statement_{safe_name}.csv"'},
        )

    return {
        "party": dict(party),
        "summary": {
            "total_billed": round(total_billed, 2),
            "total_settled": round(total_settled, 2),
            "total_retention_held": round(total_retention, 2),
            "total_tds": round(total_tds, 2),
            "closing_balance": running,
        },
        "lines": lines,
    }
