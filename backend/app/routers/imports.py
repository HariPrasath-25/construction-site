from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.core.tenancy import can_view_all_sites as _can_view_all
from app.deps.auth import TenantUser, require_permission
from app.services.import_service import (
    build_template_csv,
    build_template_xlsx,
    parse_decimal as _parse_decimal,
    parse_flexible_date as _parse_date,
    read_uploaded_spreadsheet as _read_uploaded_rows,
)

router = APIRouter(prefix="/api/v1/imports", tags=["Bulk Excel & CSV Imports"])

TEMPLATE_SPECS: Dict[str, Dict[str, Any]] = {
    "PARTIES": {
        "label": "Vendors, Subcontractors & Clients",
        "columns": ["name", "party_type", "trade_category", "phone", "gstin"],
        "sample": ["Sri Murugan Steels", "VENDOR", "TMT Steel & Cement", "9840012345", "33AABCS1429B1Z5"],
        "notes": "party_type must be SUBCONTRACTOR, VENDOR, CLIENT, or STAFF.",
    },
    "BOQ_ITEMS": {
        "label": "Site BOQ / Cost Heads",
        "columns": ["site_code", "item_code", "category", "description", "unit", "planned_qty", "unit_rate"],
        "sample": ["SITE-001", "BOQ-101", "Civil & RCC", "M25 Ready Mix Concrete for Slab", "CUM", "120", "5800"],
        "notes": "Provide site_code in file or select a default site in the uploader. budget_amount = planned_qty * unit_rate.",
    },
    "LEDGER": {
        "label": "Cashbook Ledger Entries",
        "columns": ["site_code", "txn_date", "entry_type", "amount", "payment_mode", "party_name", "ref_no", "particulars", "remarks"],
        "sample": ["SITE-001", "2026-12-15", "PAYMENT", "45000", "NEFT", "Sri Murugan Steels", "UTR982134", "Cement 100 bags", "Opening migration"],
        "notes": "entry_type: RECEIPT or PAYMENT. payment_mode: NEFT, RTGS, UPI, CASH, CHEQUE, or IMPS. Imported entries default to APPROVED for admins/approvers or PENDING otherwise.",
    },
    "WORKERS": {
        "label": "Labor & Worker Roster",
        "columns": ["worker_code", "full_name", "trade", "phone", "daily_wage", "overtime_hourly_rate", "site_code"],
        "sample": ["WRK-101", "Karthik Velu", "Mason", "9840098765", "950", "150", "SITE-001"],
        "notes": "worker_code must be unique per company. site_code is optional.",
    },
    "MATERIALS": {
        "label": "Material Master Catalog",
        "columns": ["material_code", "name", "category", "unit", "reorder_level", "standard_rate"],
        "sample": ["MAT-CEM-53", "OPC 53 Grade Cement", "Cement & Aggregates", "Bags", "100", "410"],
        "notes": "material_code must be unique per company.",
    },
}


@router.get("/templates")
def list_import_templates(user: TenantUser = Depends(require_permission("imports:manage"))):
    return [
        {"entity_type": k, "label": v["label"], "columns": v["columns"], "notes": v["notes"]}
        for k, v in TEMPLATE_SPECS.items()
    ]


@router.get("/templates/{entity_type}")
def download_import_template(
    entity_type: str,
    format: str = Query("xlsx", pattern="^(csv|xlsx)$"),
    user: TenantUser = Depends(require_permission("imports:manage")),
):
    key = entity_type.upper()
    if key not in TEMPLATE_SPECS:
        raise HTTPException(status_code=404, detail="Unknown import entity type")
    spec = TEMPLATE_SPECS[key]
    cols = spec["columns"]
    sample = spec["sample"]

    if format == "csv":
        return StreamingResponse(
            iter([build_template_csv(cols, sample)]),
            media_type="text/csv",
            headers={"Content-Disposition": f"attachment; filename=template_{key.lower()}.csv"},
        )
    out = build_template_xlsx(key, cols, sample)
    return StreamingResponse(
        out,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=template_{key.lower()}.xlsx"},
    )


@router.get("/jobs")
def list_import_jobs(
    limit: int = Query(30, ge=1, le=100),
    user: TenantUser = Depends(require_permission("imports:manage")),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        text("""
            SELECT j.*, u.full_name AS uploaded_by_name
            FROM import_jobs j
            JOIN users u ON u.id = j.uploaded_by
            WHERE j.company_id = :cid
            ORDER BY j.created_at DESC
            LIMIT :lim
        """),
        {"cid": user.company_id, "lim": limit},
    ).mappings().all()
    return [dict(r) for r in rows]


@router.post("/upload")
async def upload_bulk_import(
    entity_type: str = Form(...),
    file: UploadFile = File(...),
    default_site_id: Optional[int] = Form(None),
    dry_run: bool = Form(True),
    user: TenantUser = Depends(require_permission("imports:manage")),
    db: Session = Depends(get_db),
):
    etype = entity_type.upper()
    if etype not in TEMPLATE_SPECS:
        raise HTTPException(status_code=400, detail=f"Unsupported entity_type: {entity_type}")

    content = await file.read()
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File exceeds 10 MB limit")

    rows = _read_uploaded_rows(file.filename or "upload.csv", content)
    if not rows:
        raise HTTPException(status_code=400, detail="Uploaded file contains no data rows")

    # Pre-fetch company sites & parties for fast lookups
    site_rows = db.execute(
        text("SELECT id, site_code, name FROM sites WHERE company_id = :cid"),
        {"cid": user.company_id},
    ).mappings().all()
    sites_by_code = {r["site_code"].strip().upper(): r["id"] for r in site_rows}
    sites_by_name = {r["name"].strip().lower(): r["id"] for r in site_rows}
    allowed_site_ids = {r["id"] for r in site_rows}
    if not _can_view_all(user):
        allowed_site_ids = allowed_site_ids.intersection(set(user.assigned_site_ids))

    if default_site_id is not None and default_site_id not in allowed_site_ids:
        raise HTTPException(status_code=403, detail="No access to selected default site")

    party_rows = db.execute(
        text("SELECT id, name FROM parties WHERE company_id = :cid"),
        {"cid": user.company_id},
    ).mappings().all()
    parties_by_name = {r["name"].strip().lower(): r["id"] for r in party_rows}

    can_auto_approve = "*" in user.permissions or "ledger:approve" in user.permissions

    def resolve_site_id(row: Dict[str, Any], required: bool = True) -> Optional[int]:
        code = str(row.get("site_code") or "").strip()
        if code:
            sid = sites_by_code.get(code.upper()) or sites_by_name.get(code.lower())
            if not sid:
                raise ValueError(f"Unknown site_code '{code}'")
            if sid not in allowed_site_ids:
                raise ValueError(f"No access to site '{code}'")
            return sid
        if default_site_id is not None:
            return default_site_id
        if required:
            raise ValueError("site_code is required (or choose a Default Site)")
        return None

    parsed_records: List[Tuple[int, Dict[str, Any]]] = []
    errors: List[Dict[str, Any]] = []

    for idx, row in enumerate(rows, start=2):
        try:
            if etype == "PARTIES":
                name = str(row.get("name") or "").strip()
                ptype = str(row.get("party_type") or "").strip().upper()
                if not name:
                    raise ValueError("name is required")
                if ptype not in ("SUBCONTRACTOR", "VENDOR", "CLIENT", "STAFF"):
                    raise ValueError(f"Invalid party_type '{ptype}'")
                parsed_records.append((idx, {
                    "name": name[:150],
                    "party_type": ptype,
                    "trade_category": (str(row.get("trade_category") or "").strip() or None),
                    "phone": (str(row.get("phone") or "").strip() or None),
                    "gstin": (str(row.get("gstin") or "").strip().upper() or None),
                }))

            elif etype == "BOQ_ITEMS":
                sid = resolve_site_id(row, required=True)
                item_code = str(row.get("item_code") or "").strip()
                category = str(row.get("category") or "").strip()
                description = str(row.get("description") or "").strip()
                unit = str(row.get("unit") or "LS").strip() or "LS"
                if not item_code or not category or not description:
                    raise ValueError("item_code, category, and description are required")
                qty = _parse_decimal(row.get("planned_qty") or "1", "planned_qty", allow_zero=False)
                rate = _parse_decimal(row.get("unit_rate") or "0", "unit_rate", allow_zero=True)
                budget = (qty * rate).quantize(Decimal("0.01"))
                parsed_records.append((idx, {
                    "site_id": sid,
                    "item_code": item_code[:40],
                    "category": category[:80],
                    "description": description[:255],
                    "unit": unit[:20],
                    "planned_qty": qty,
                    "unit_rate": rate,
                    "budget_amount": budget,
                }))

            elif etype == "LEDGER":
                sid = resolve_site_id(row, required=True)
                txn_date = _parse_date(row.get("txn_date"), "txn_date")
                entry_type = str(row.get("entry_type") or "").strip().upper()
                if entry_type not in ("RECEIPT", "PAYMENT"):
                    raise ValueError(f"entry_type must be RECEIPT or PAYMENT (got '{entry_type}')")
                amount = _parse_decimal(row.get("amount"), "amount", allow_zero=False)
                mode = str(row.get("payment_mode") or "NEFT").strip().upper()
                if mode not in ("NEFT", "RTGS", "UPI", "CASH", "CHEQUE", "IMPS"):
                    raise ValueError(f"Invalid payment_mode '{mode}'")
                particulars = str(row.get("particulars") or "").strip()
                if not particulars:
                    raise ValueError("particulars is required")
                party_name = str(row.get("party_name") or "").strip()
                party_id = parties_by_name.get(party_name.lower()) if party_name else None
                parsed_records.append((idx, {
                    "site_id": sid,
                    "party_id": party_id,
                    "txn_date": txn_date,
                    "entry_type": entry_type,
                    "amount": amount,
                    "payment_mode": mode,
                    "ref_no": (str(row.get("ref_no") or "").strip() or None),
                    "particulars": particulars[:255],
                    "remarks": (str(row.get("remarks") or "").strip() or None),
                    "approval_status": "APPROVED" if can_auto_approve else "PENDING",
                }))

            elif etype == "WORKERS":
                wcode = str(row.get("worker_code") or "").strip()
                fname = str(row.get("full_name") or "").strip()
                trade = str(row.get("trade") or "").strip()
                if not wcode or not fname or not trade:
                    raise ValueError("worker_code, full_name, and trade are required")
                daily_wage = _parse_decimal(row.get("daily_wage") or "0", "daily_wage", allow_zero=True)
                ot_rate = _parse_decimal(row.get("overtime_hourly_rate") or "0", "overtime_hourly_rate", allow_zero=True)
                sid = resolve_site_id(row, required=False)
                parsed_records.append((idx, {
                    "site_id": sid,
                    "worker_code": wcode[:40],
                    "full_name": fname[:120],
                    "trade": trade[:80],
                    "phone": (str(row.get("phone") or "").strip() or None),
                    "daily_wage": daily_wage,
                    "overtime_hourly_rate": ot_rate,
                }))

            elif etype == "MATERIALS":
                mcode = str(row.get("material_code") or "").strip()
                mname = str(row.get("name") or "").strip()
                cat = str(row.get("category") or "General").strip() or "General"
                unit = str(row.get("unit") or "Nos").strip() or "Nos"
                if not mcode or not mname:
                    raise ValueError("material_code and name are required")
                reorder = _parse_decimal(row.get("reorder_level") or "0", "reorder_level", allow_zero=True)
                std_rate = _parse_decimal(row.get("standard_rate") or "0", "standard_rate", allow_zero=True)
                parsed_records.append((idx, {
                    "material_code": mcode[:40],
                    "name": mname[:150],
                    "category": cat[:80],
                    "unit": unit[:20],
                    "reorder_level": reorder,
                    "standard_rate": std_rate,
                }))
        except Exception as exc:
            errors.append({"row": idx, "message": str(exc)})

    if dry_run:
        return {
            "dry_run": True,
            "entity_type": etype,
            "filename": file.filename,
            "total_rows": len(rows),
            "valid_rows": len(parsed_records),
            "failed_rows": len(errors),
            "errors": errors[:50],
            "sample_valid": [r[1] for r in parsed_records[:5]],
        }

    imported_count = 0
    for row_num, rec in parsed_records:
        try:
            if etype == "PARTIES":
                db.execute(
                    text("""
                        INSERT INTO parties (company_id, name, party_type, trade_category, phone, gstin)
                        VALUES (:cid, :name, :party_type, :trade_category, :phone, :gstin)
                    """),
                    {"cid": user.company_id, **rec},
                )
            elif etype == "BOQ_ITEMS":
                db.execute(
                    text("""
                        INSERT INTO boq_items (company_id, site_id, item_code, category, description, unit, planned_qty, unit_rate, budget_amount)
                        VALUES (:cid, :site_id, :item_code, :category, :description, :unit, :planned_qty, :unit_rate, :budget_amount)
                        ON DUPLICATE KEY UPDATE
                            category = VALUES(category),
                            description = VALUES(description),
                            unit = VALUES(unit),
                            planned_qty = VALUES(planned_qty),
                            unit_rate = VALUES(unit_rate),
                            budget_amount = VALUES(budget_amount)
                    """),
                    {"cid": user.company_id, **rec},
                )
            elif etype == "LEDGER":
                db.execute(
                    text("""
                        INSERT INTO ledger_entries
                            (company_id, site_id, party_id, txn_date, entry_type, amount, payment_mode, ref_no, particulars, remarks, approval_status, created_by, approved_by)
                        VALUES
                            (:cid, :site_id, :party_id, :txn_date, :entry_type, :amount, :payment_mode, :ref_no, :particulars, :remarks, :approval_status, :uid, :approver)
                    """),
                    {
                        "cid": user.company_id,
                        "uid": user.user_id,
                        "approver": user.user_id if rec["approval_status"] == "APPROVED" else None,
                        **rec,
                    },
                )
            elif etype == "WORKERS":
                db.execute(
                    text("""
                        INSERT INTO workers (company_id, site_id, worker_code, full_name, trade, phone, daily_wage, overtime_hourly_rate)
                        VALUES (:cid, :site_id, :worker_code, :full_name, :trade, :phone, :daily_wage, :overtime_hourly_rate)
                        ON DUPLICATE KEY UPDATE
                            site_id = VALUES(site_id),
                            full_name = VALUES(full_name),
                            trade = VALUES(trade),
                            phone = VALUES(phone),
                            daily_wage = VALUES(daily_wage),
                            overtime_hourly_rate = VALUES(overtime_hourly_rate)
                    """),
                    {"cid": user.company_id, **rec},
                )
            elif etype == "MATERIALS":
                db.execute(
                    text("""
                        INSERT INTO material_catalog (company_id, material_code, name, category, unit, reorder_level, standard_rate)
                        VALUES (:cid, :material_code, :name, :category, :unit, :reorder_level, :standard_rate)
                        ON DUPLICATE KEY UPDATE
                            name = VALUES(name),
                            category = VALUES(category),
                            unit = VALUES(unit),
                            reorder_level = VALUES(reorder_level),
                            standard_rate = VALUES(standard_rate)
                    """),
                    {"cid": user.company_id, **rec},
                )
            imported_count += 1
        except Exception as exc:
            errors.append({"row": row_num, "message": f"DB error: {str(exc)[:180]}"})

    failed_count = len(errors)
    job_status = "COMPLETED" if failed_count == 0 else ("PARTIAL" if imported_count > 0 else "FAILED")
    error_summary = "; ".join(f"Row {e['row']}: {e['message']}" for e in errors[:10]) if errors else None

    res = db.execute(
        text("""
            INSERT INTO import_jobs (company_id, entity_type, filename, total_rows, imported_rows, failed_rows, status, error_summary, uploaded_by)
            VALUES (:cid, :etype, :fname, :total, :imp, :fail, :status, :esum, :uid)
        """),
        {
            "cid": user.company_id,
            "etype": etype,
            "fname": (file.filename or "upload")[:255],
            "total": len(rows),
            "imp": imported_count,
            "fail": failed_count,
            "status": job_status,
            "esum": error_summary,
            "uid": user.user_id,
        },
    )
    job_id = res.lastrowid
    log_audit(
        db,
        user.company_id,
        user.user_id,
        "BULK_IMPORT",
        etype,
        job_id,
        {"filename": file.filename, "total_rows": len(rows), "imported_rows": imported_count, "failed_rows": failed_count},
    )
    db.commit()

    return {
        "dry_run": False,
        "job_id": job_id,
        "entity_type": etype,
        "filename": file.filename,
        "status": job_status,
        "total_rows": len(rows),
        "imported_rows": imported_count,
        "failed_rows": failed_count,
        "errors": errors[:50],
    }
