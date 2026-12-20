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
    WorkerCreate,
    WorkerUpdate,
    AttendanceBulkRequest,
    WageSheetGenerateRequest,
    WageSheetPayRequest,
    WorkOrderCreate,
    MeasurementCreate,
    MeasurementBillRequest,
)

router = APIRouter(prefix="/api/v1/labor", tags=["Labor, Payroll & Subcontractor MB"])


@router.get("/workers")
def list_workers(
    site_id: Optional[int] = Query(default=None),
    active_only: bool = Query(default=False),
    user: TenantUser = Depends(require_permission("labor:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    conditions = ["w.company_id = :cid"]
    if site_id is not None:
        if not _can_view_all(user) and site_id not in user.assigned_site_ids:
            raise HTTPException(status_code=403, detail="Not authorized for this site")
        conditions.append("(w.site_id = :site_id OR w.site_id IS NULL)")
        params["site_id"] = site_id
    elif not _can_view_all(user):
        if not user.assigned_site_ids:
            return []
        placeholders = ", ".join(f":sid_{i}" for i in range(len(user.assigned_site_ids)))
        for i, sid in enumerate(user.assigned_site_ids):
            params[f"sid_{i}"] = sid
        conditions.append(f"(w.site_id IN ({placeholders}) OR w.site_id IS NULL)")

    if active_only:
        conditions.append("w.is_active = TRUE")

    rows = db.execute(
        text(f"""
            SELECT
                w.id, w.worker_code, w.full_name, w.trade, w.phone,
                w.daily_wage, w.overtime_hourly_rate, w.is_active,
                w.site_id, s.name AS site_name
            FROM workers w
            LEFT JOIN sites s ON w.site_id = s.id
            WHERE {' AND '.join(conditions)}
            ORDER BY w.is_active DESC, w.full_name ASC
        """),
        params,
    ).mappings().all()

    return [
        {
            "id": r["id"],
            "worker_code": r["worker_code"],
            "full_name": r["full_name"],
            "trade": r["trade"],
            "phone": r["phone"],
            "daily_wage": float(r["daily_wage"]),
            "overtime_hourly_rate": float(r["overtime_hourly_rate"]),
            "is_active": bool(r["is_active"]),
            "site_id": r["site_id"],
            "site_name": r["site_name"] or "Floating / All Sites",
        }
        for r in rows
    ]


@router.post("/workers", status_code=201)
def create_worker(
    payload: WorkerCreate,
    user: TenantUser = Depends(require_permission("labor:manage")),
    db: Session = Depends(get_db),
):
    if payload.site_id is not None:
        _assert_site_access(db, user, payload.site_id)

    try:
        res = db.execute(
            text("""
                INSERT INTO workers
                (company_id, site_id, worker_code, full_name, trade, phone, daily_wage, overtime_hourly_rate)
                VALUES (:cid, :sid, :code, :name, :trade, :phone, :wage, :ot)
            """),
            {
                "cid": user.company_id,
                "sid": payload.site_id,
                "code": payload.worker_code.strip().upper(),
                "name": payload.full_name.strip(),
                "trade": payload.trade.strip(),
                "phone": payload.phone,
                "wage": payload.daily_wage,
                "ot": payload.overtime_hourly_rate,
            },
        )
        wid = res.lastrowid
        log_audit(db, user.company_id, user.user_id, "WORKER_CREATE", "WORKER", wid, {"code": payload.worker_code})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Worker code already exists")
    return {"id": wid, "message": "Worker added"}


@router.patch("/workers/{worker_id}")
def update_worker(
    worker_id: int,
    payload: WorkerUpdate,
    user: TenantUser = Depends(require_permission("labor:manage")),
    db: Session = Depends(get_db),
):
    existing = db.execute(
        text("SELECT id FROM workers WHERE id = :id AND company_id = :cid"),
        {"id": worker_id, "cid": user.company_id},
    ).first()
    if not existing:
        raise HTTPException(status_code=404, detail="Worker not found")

    if payload.site_id is not None:
        _assert_site_access(db, user, payload.site_id)

    updates = []
    params: dict = {"id": worker_id, "cid": user.company_id}
    for field in ("site_id", "full_name", "trade", "phone", "daily_wage", "overtime_hourly_rate", "is_active"):
        val = getattr(payload, field)
        if val is not None:
            updates.append(f"{field} = :{field}")
            params[field] = val.strip() if isinstance(val, str) else val

    if updates:
        db.execute(
            text(f"UPDATE workers SET {', '.join(updates)} WHERE id = :id AND company_id = :cid"),
            params,
        )
        log_audit(db, user.company_id, user.user_id, "WORKER_UPDATE", "WORKER", worker_id, payload.model_dump(exclude_none=True))
        db.commit()
    return {"id": worker_id, "message": "Worker updated"}


# ========================
# 2. DAILY ATTENDANCE (NMR)
# ========================
@router.get("/attendance")
def get_daily_attendance(
    site_id: int = Query(...),
    work_date: date = Query(...),
    user: TenantUser = Depends(require_permission("labor:view")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, site_id)

    rows = db.execute(
        text("""
            SELECT
                w.id AS worker_id, w.worker_code, w.full_name, w.trade,
                w.daily_wage, w.overtime_hourly_rate,
                a.id AS attendance_id, a.status, a.overtime_hours,
                a.wage_earned, a.advance_paid, a.boq_item_id, a.notes
            FROM workers w
            LEFT JOIN daily_attendance a
                ON a.worker_id = w.id AND a.company_id = :cid AND a.work_date = :wdate
            WHERE w.company_id = :cid AND w.is_active = TRUE
              AND (w.site_id = :sid OR w.site_id IS NULL OR a.site_id = :sid)
            ORDER BY w.full_name ASC
        """),
        {"cid": user.company_id, "sid": site_id, "wdate": work_date},
    ).mappings().all()

    present = 0
    half_day = 0
    absent = 0
    total_wages = 0.0
    total_advances = 0.0
    items = []
    for r in rows:
        status = r["status"] or "ABSENT"
        if r["attendance_id"]:
            if status == "PRESENT":
                present += 1
            elif status == "HALF_DAY":
                half_day += 1
            else:
                absent += 1
        wage_earned = float(r["wage_earned"] or 0)
        adv = float(r["advance_paid"] or 0)
        total_wages += wage_earned
        total_advances += adv
        items.append({
            "worker_id": r["worker_id"],
            "worker_code": r["worker_code"],
            "full_name": r["full_name"],
            "trade": r["trade"],
            "daily_wage": float(r["daily_wage"]),
            "overtime_hourly_rate": float(r["overtime_hourly_rate"]),
            "marked": bool(r["attendance_id"]),
            "status": status,
            "overtime_hours": float(r["overtime_hours"] or 0),
            "wage_earned": wage_earned,
            "advance_paid": adv,
            "boq_item_id": r["boq_item_id"],
            "notes": r["notes"] or "",
        })

    return {
        "site_id": site_id,
        "work_date": str(work_date),
        "summary": {
            "present": present,
            "half_day": half_day,
            "absent": absent,
            "man_days": round(present + half_day * 0.5, 2),
            "total_wages": round(total_wages, 2),
            "total_advances": round(total_advances, 2),
        },
        "items": items,
    }


@router.post("/attendance/bulk")
def save_bulk_attendance(
    payload: AttendanceBulkRequest,
    user: TenantUser = Depends(require_permission("labor:attendance")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, payload.site_id)
    if not payload.entries:
        raise HTTPException(status_code=400, detail="No attendance entries provided")

    worker_ids = [e.worker_id for e in payload.entries]
    placeholders = ", ".join(f":w_{i}" for i in range(len(worker_ids)))
    w_params: dict = {"cid": user.company_id}
    for i, wid in enumerate(worker_ids):
        w_params[f"w_{i}"] = wid

    w_rows = db.execute(
        text(f"SELECT id, daily_wage, overtime_hourly_rate FROM workers WHERE company_id = :cid AND id IN ({placeholders})"),
        w_params,
    ).mappings().all()
    wage_map = {r["id"]: (float(r["daily_wage"]), float(r["overtime_hourly_rate"])) for r in w_rows}

    saved = 0
    for item in payload.entries:
        if item.worker_id not in wage_map:
            continue
        daily_wage, ot_rate = wage_map[item.worker_id]
        mult = 1.0 if item.status == "PRESENT" else (0.5 if item.status == "HALF_DAY" else 0.0)
        wage_earned = round(daily_wage * mult + item.overtime_hours * ot_rate, 2)

        db.execute(
            text("""
                INSERT INTO daily_attendance
                (company_id, site_id, worker_id, boq_item_id, work_date, status,
                 overtime_hours, wage_earned, advance_paid, notes, marked_by)
                VALUES
                (:cid, :sid, :wid, :bid, :wdate, :status, :ot, :wage, :adv, :notes, :uid)
                ON DUPLICATE KEY UPDATE
                    site_id = VALUES(site_id),
                    boq_item_id = VALUES(boq_item_id),
                    status = VALUES(status),
                    overtime_hours = VALUES(overtime_hours),
                    wage_earned = VALUES(wage_earned),
                    advance_paid = VALUES(advance_paid),
                    notes = VALUES(notes),
                    marked_by = VALUES(marked_by)
            """),
            {
                "cid": user.company_id,
                "sid": payload.site_id,
                "wid": item.worker_id,
                "bid": item.boq_item_id,
                "wdate": payload.work_date,
                "status": item.status,
                "ot": item.overtime_hours,
                "wage": wage_earned,
                "adv": item.advance_paid,
                "notes": item.notes,
                "uid": user.user_id,
            },
        )
        saved += 1

    log_audit(
        db,
        user.company_id,
        user.user_id,
        "ATTENDANCE_BULK_SAVE",
        "DAILY_ATTENDANCE",
        payload.site_id,
        {"work_date": str(payload.work_date), "saved_count": saved},
    )
    db.commit()
    return {"saved_count": saved, "work_date": str(payload.work_date), "message": "Attendance saved"}


# ========================
# 3. WAGE SHEETS (PAYROLL)
# ========================
@router.get("/wage-sheets")
def list_wage_sheets(
    site_id: Optional[int] = Query(default=None),
    user: TenantUser = Depends(require_permission("labor:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "ws", site_id, params)
    if scope_sql is None:
        return []

    rows = db.execute(
        text(f"""
            SELECT
                ws.id, ws.sheet_no, ws.site_id, s.name AS site_name,
                ws.period_start, ws.period_end, ws.total_workers, ws.total_man_days,
                ws.gross_wages, ws.total_advances, ws.net_payable,
                ws.status, ws.ledger_entry_id, ws.notes, ws.created_at
            FROM wage_sheets ws
            JOIN sites s ON ws.site_id = s.id
            WHERE ws.company_id = :cid {scope_sql}
            ORDER BY ws.id DESC
            LIMIT 100
        """),
        params,
    ).mappings().all()

    return [
        {
            "id": r["id"],
            "sheet_no": r["sheet_no"],
            "site_id": r["site_id"],
            "site_name": r["site_name"],
            "period_start": str(r["period_start"]),
            "period_end": str(r["period_end"]),
            "total_workers": int(r["total_workers"]),
            "total_man_days": float(r["total_man_days"]),
            "gross_wages": float(r["gross_wages"]),
            "total_advances": float(r["total_advances"]),
            "net_payable": float(r["net_payable"]),
            "status": r["status"],
            "ledger_entry_id": r["ledger_entry_id"],
            "notes": r["notes"],
        }
        for r in rows
    ]


@router.post("/wage-sheets/generate", status_code=201)
def generate_wage_sheet(
    payload: WageSheetGenerateRequest,
    user: TenantUser = Depends(require_permission("labor:manage")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, payload.site_id)
    if payload.period_end < payload.period_start:
        raise HTTPException(status_code=400, detail="Period end date must be on or after start date")

    agg = db.execute(
        text("""
            SELECT
                COUNT(DISTINCT worker_id) AS total_workers,
                COALESCE(SUM(CASE WHEN status = 'PRESENT' THEN 1.0 WHEN status = 'HALF_DAY' THEN 0.5 ELSE 0 END), 0) AS man_days,
                COALESCE(SUM(wage_earned), 0) AS gross_wages,
                COALESCE(SUM(advance_paid), 0) AS total_advances
            FROM daily_attendance
            WHERE company_id = :cid AND site_id = :sid
              AND work_date BETWEEN :pstart AND :pend
              AND status IN ('PRESENT', 'HALF_DAY')
        """),
        {
            "cid": user.company_id,
            "sid": payload.site_id,
            "pstart": payload.period_start,
            "pend": payload.period_end,
        },
    ).mappings().first()

    if not agg or float(agg["gross_wages"] or 0) <= 0:
        raise HTTPException(status_code=400, detail="No attendance records with wages found in this date range")

    gross = round(float(agg["gross_wages"]), 2)
    advances = round(float(agg["total_advances"]), 2)
    net_payable = round(max(gross - advances, 0.0), 2)
    sheet_no = _next_doc_no(db, user.company_id, "wage_sheets", "sheet_no", "WAGE")

    res = db.execute(
        text("""
            INSERT INTO wage_sheets
            (company_id, site_id, sheet_no, period_start, period_end,
             total_workers, total_man_days, gross_wages, total_advances, net_payable,
             status, notes, created_by)
            VALUES
            (:cid, :sid, :sno, :pstart, :pend, :tw, :md, :gross, :adv, :net, 'APPROVED', :notes, :uid)
        """),
        {
            "cid": user.company_id,
            "sid": payload.site_id,
            "sno": sheet_no,
            "pstart": payload.period_start,
            "pend": payload.period_end,
            "tw": int(agg["total_workers"]),
            "md": round(float(agg["man_days"]), 2),
            "gross": gross,
            "adv": advances,
            "net": net_payable,
            "notes": payload.notes,
            "uid": user.user_id,
        },
    )
    sheet_id = res.lastrowid
    log_audit(db, user.company_id, user.user_id, "WAGE_SHEET_GENERATE", "WAGE_SHEET", sheet_id, {"sheet_no": sheet_no, "net_payable": net_payable})
    db.commit()
    return {"id": sheet_id, "sheet_no": sheet_no, "net_payable": net_payable}


@router.post("/wage-sheets/{sheet_id}/pay")
def pay_wage_sheet(
    sheet_id: int,
    payload: WageSheetPayRequest,
    user: TenantUser = Depends(require_permission("labor:manage")),
    db: Session = Depends(get_db),
):
    ws = db.execute(
        text("SELECT * FROM wage_sheets WHERE id = :id AND company_id = :cid"),
        {"id": sheet_id, "cid": user.company_id},
    ).mappings().first()
    if not ws:
        raise HTTPException(status_code=404, detail="Wage sheet not found")
    _assert_site_access(db, user, ws["site_id"])
    if ws["status"] == "PAID":
        raise HTTPException(status_code=400, detail="Wage sheet is already marked PAID")

    net_payable = float(ws["net_payable"])
    if net_payable <= 0:
        raise HTTPException(status_code=400, detail="Net payable must be greater than 0 to post a payment voucher")

    particulars = f"Labor Payroll {ws['sheet_no']} ({ws['period_start']} to {ws['period_end']})"
    l_res = db.execute(
        text("""
            INSERT INTO ledger_entries
            (company_id, site_id, txn_date, entry_type, amount, payment_mode, ref_no,
             particulars, remarks, approval_status, created_by, approved_by)
            VALUES
            (:cid, :sid, :tdate, 'PAYMENT', :amt, :mode, :ref, :part, :rem, 'APPROVED', :uid, :uid)
        """),
        {
            "cid": user.company_id,
            "sid": ws["site_id"],
            "tdate": payload.txn_date,
            "amt": net_payable,
            "mode": payload.payment_mode,
            "ref": payload.ref_no,
            "part": particulars[:255],
            "rem": payload.remarks,
            "uid": user.user_id,
        },
    )
    ledger_id = l_res.lastrowid

    db.execute(
        text("UPDATE wage_sheets SET status = 'PAID', ledger_entry_id = :lid, approved_by = :uid WHERE id = :id"),
        {"lid": ledger_id, "uid": user.user_id, "id": sheet_id},
    )
    log_audit(db, user.company_id, user.user_id, "WAGE_SHEET_PAY", "WAGE_SHEET", sheet_id, {"ledger_entry_id": ledger_id, "amount": net_payable})
    db.commit()
    return {"id": sheet_id, "status": "PAID", "ledger_entry_id": ledger_id, "message": "Payroll paid and posted to Cashbook"}


# ========================
# 4. SUBCONTRACTOR WORK ORDERS & MEASUREMENT BOOK (MB)
# ========================
@router.get("/work-orders")
def list_work_orders(
    site_id: Optional[int] = Query(default=None),
    user: TenantUser = Depends(require_permission("labor:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "wo", site_id, params)
    if scope_sql is None:
        return []

    rows = db.execute(
        text(f"""
            SELECT
                wo.id, wo.wo_no, wo.title, wo.trade, wo.unit,
                wo.contract_qty, wo.unit_rate, wo.contract_value, wo.retention_pct,
                wo.start_date, wo.end_date, wo.status, wo.notes,
                wo.site_id, s.name AS site_name,
                wo.subcontractor_id, p.name AS subcontractor_name,
                wo.boq_item_id, b.item_code AS boq_code,
                COALESCE(SUM(m.measured_qty), 0) AS executed_qty,
                COALESCE(SUM(CASE WHEN m.status IN ('CERTIFIED', 'BILLED') THEN m.gross_amount ELSE 0 END), 0) AS certified_value
            FROM work_orders wo
            JOIN sites s ON wo.site_id = s.id
            JOIN parties p ON wo.subcontractor_id = p.id
            LEFT JOIN boq_items b ON wo.boq_item_id = b.id
            LEFT JOIN measurement_entries m ON m.work_order_id = wo.id AND m.company_id = :cid
            WHERE wo.company_id = :cid {scope_sql}
            GROUP BY wo.id, wo.wo_no, wo.title, wo.trade, wo.unit,
                     wo.contract_qty, wo.unit_rate, wo.contract_value, wo.retention_pct,
                     wo.start_date, wo.end_date, wo.status, wo.notes,
                     wo.site_id, s.name, wo.subcontractor_id, p.name, wo.boq_item_id, b.item_code
            ORDER BY wo.id DESC
        """),
        params,
    ).mappings().all()

    result = []
    for r in rows:
        c_qty = float(r["contract_qty"])
        e_qty = float(r["executed_qty"] or 0)
        result.append({
            "id": r["id"],
            "wo_no": r["wo_no"],
            "title": r["title"],
            "trade": r["trade"],
            "unit": r["unit"],
            "contract_qty": c_qty,
            "executed_qty": round(e_qty, 3),
            "completion_pct": round(min((e_qty / c_qty) * 100, 100.0), 1) if c_qty > 0 else 0.0,
            "unit_rate": float(r["unit_rate"]),
            "contract_value": float(r["contract_value"]),
            "certified_value": float(r["certified_value"] or 0),
            "retention_pct": float(r["retention_pct"]),
            "start_date": str(r["start_date"]) if r["start_date"] else None,
            "end_date": str(r["end_date"]) if r["end_date"] else None,
            "status": r["status"],
            "site_id": r["site_id"],
            "site_name": r["site_name"],
            "subcontractor_id": r["subcontractor_id"],
            "subcontractor_name": r["subcontractor_name"],
            "boq_code": r["boq_code"],
        })
    return result


@router.post("/work-orders", status_code=201)
def create_work_order(
    payload: WorkOrderCreate,
    user: TenantUser = Depends(require_permission("labor:manage")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, payload.site_id)

    sub = db.execute(
        text("SELECT id FROM parties WHERE id = :pid AND company_id = :cid"),
        {"pid": payload.subcontractor_id, "cid": user.company_id},
    ).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Subcontractor not found")

    wo_no = (payload.wo_no or "").strip() or _next_doc_no(db, user.company_id, "work_orders", "wo_no", "WO")
    contract_value = round(payload.contract_qty * payload.unit_rate, 2)

    try:
        res = db.execute(
            text("""
                INSERT INTO work_orders
                (company_id, site_id, subcontractor_id, boq_item_id, wo_no, title, trade, unit,
                 contract_qty, unit_rate, contract_value, retention_pct, start_date, end_date, notes, created_by)
                VALUES
                (:cid, :sid, :subid, :bid, :wono, :title, :trade, :unit,
                 :cqty, :rate, :cval, :ret, :sdate, :edate, :notes, :uid)
            """),
            {
                "cid": user.company_id,
                "sid": payload.site_id,
                "subid": payload.subcontractor_id,
                "bid": payload.boq_item_id,
                "wono": wo_no,
                "title": payload.title.strip(),
                "trade": payload.trade.strip(),
                "unit": payload.unit.strip(),
                "cqty": payload.contract_qty,
                "rate": payload.unit_rate,
                "cval": contract_value,
                "ret": payload.retention_pct,
                "sdate": payload.start_date,
                "edate": payload.end_date,
                "notes": payload.notes,
                "uid": user.user_id,
            },
        )
        wo_id = res.lastrowid
        log_audit(db, user.company_id, user.user_id, "WORK_ORDER_CREATE", "WORK_ORDER", wo_id, {"wo_no": wo_no, "value": contract_value})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Work Order number already exists")

    return {"id": wo_id, "wo_no": wo_no, "contract_value": contract_value}


@router.get("/measurements")
def list_measurements(
    site_id: Optional[int] = Query(default=None),
    work_order_id: Optional[int] = Query(default=None),
    user: TenantUser = Depends(require_permission("labor:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "m", site_id, params)
    if scope_sql is None:
        return []

    extra = ""
    if work_order_id:
        extra = "AND m.work_order_id = :woid"
        params["woid"] = work_order_id

    rows = db.execute(
        text(f"""
            SELECT
                m.id, m.mb_no, m.entry_date, m.description,
                m.length_val, m.width_val, m.height_val, m.measured_qty,
                m.unit_rate, m.gross_amount, m.retention_amount, m.net_certified_amount,
                m.status, m.invoice_id,
                wo.id AS work_order_id, wo.wo_no, wo.title AS wo_title, wo.unit, wo.retention_pct,
                s.name AS site_name, p.name AS subcontractor_name
            FROM measurement_entries m
            JOIN work_orders wo ON m.work_order_id = wo.id
            JOIN sites s ON m.site_id = s.id
            JOIN parties p ON wo.subcontractor_id = p.id
            WHERE m.company_id = :cid {scope_sql} {extra}
            ORDER BY m.entry_date DESC, m.id DESC
            LIMIT 200
        """),
        params,
    ).mappings().all()

    return [
        {
            "id": r["id"],
            "mb_no": r["mb_no"],
            "entry_date": str(r["entry_date"]),
            "description": r["description"],
            "length_val": float(r["length_val"]) if r["length_val"] is not None else None,
            "width_val": float(r["width_val"]) if r["width_val"] is not None else None,
            "height_val": float(r["height_val"]) if r["height_val"] is not None else None,
            "measured_qty": float(r["measured_qty"]),
            "unit": r["unit"],
            "unit_rate": float(r["unit_rate"]),
            "gross_amount": float(r["gross_amount"]),
            "retention_pct": float(r["retention_pct"]),
            "retention_amount": float(r["retention_amount"]),
            "net_certified_amount": float(r["net_certified_amount"]),
            "status": r["status"],
            "invoice_id": r["invoice_id"],
            "work_order_id": r["work_order_id"],
            "wo_no": r["wo_no"],
            "wo_title": r["wo_title"],
            "site_name": r["site_name"],
            "subcontractor_name": r["subcontractor_name"],
        }
        for r in rows
    ]


@router.post("/measurements", status_code=201)
def create_measurement(
    payload: MeasurementCreate,
    user: TenantUser = Depends(require_permission("labor:attendance")),
    db: Session = Depends(get_db),
):
    wo = db.execute(
        text("SELECT id, site_id, unit_rate, retention_pct, status FROM work_orders WHERE id = :id AND company_id = :cid"),
        {"id": payload.work_order_id, "cid": user.company_id},
    ).mappings().first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work Order not found")
    _assert_site_access(db, user, wo["site_id"])

    # Compute measured_qty from L x W x H if dimensions provided, else direct measured_qty
    dims = [v for v in (payload.length_val, payload.width_val, payload.height_val) if v is not None]
    if payload.measured_qty is not None:
        qty = round(payload.measured_qty, 3)
    elif dims:
        prod = 1.0
        for d in dims:
            prod *= d
        qty = round(prod, 3)
    else:
        raise HTTPException(status_code=400, detail="Provide measured_qty or at least one dimension (L/W/H)")

    rate = float(wo["unit_rate"])
    ret_pct = float(wo["retention_pct"] or 0)
    gross = round(qty * rate, 2)
    ret_amt = round(gross * (ret_pct / 100.0), 2)
    net_amt = round(gross - ret_amt, 2)
    mb_no = (payload.mb_no or "").strip() or _next_doc_no(db, user.company_id, "measurement_entries", "mb_no", "MB")

    try:
        res = db.execute(
            text("""
                INSERT INTO measurement_entries
                (company_id, site_id, work_order_id, mb_no, entry_date, description,
                 length_val, width_val, height_val, measured_qty, unit_rate,
                 gross_amount, retention_amount, net_certified_amount, status, recorded_by)
                VALUES
                (:cid, :sid, :woid, :mbno, :edate, :desc,
                 :lv, :wv, :hv, :qty, :rate,
                 :gross, :ret, :net, 'RECORDED', :uid)
            """),
            {
                "cid": user.company_id,
                "sid": wo["site_id"],
                "woid": wo["id"],
                "mbno": mb_no,
                "edate": payload.entry_date,
                "desc": payload.description.strip(),
                "lv": payload.length_val,
                "wv": payload.width_val,
                "hv": payload.height_val,
                "qty": qty,
                "rate": rate,
                "gross": gross,
                "ret": ret_amt,
                "net": net_amt,
                "uid": user.user_id,
            },
        )
        mb_id = res.lastrowid
        log_audit(db, user.company_id, user.user_id, "MB_CREATE", "MEASUREMENT_BOOK", mb_id, {"mb_no": mb_no, "qty": qty, "gross": gross})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="MB number already exists")

    return {"id": mb_id, "mb_no": mb_no, "measured_qty": qty, "gross_amount": gross, "net_certified_amount": net_amt}


@router.post("/measurements/{mb_id}/certify")
def certify_measurement(
    mb_id: int,
    user: TenantUser = Depends(require_permission("labor:manage")),
    db: Session = Depends(get_db),
):
    mb = db.execute(
        text("SELECT id, site_id, status FROM measurement_entries WHERE id = :id AND company_id = :cid"),
        {"id": mb_id, "cid": user.company_id},
    ).mappings().first()
    if not mb:
        raise HTTPException(status_code=404, detail="Measurement entry not found")
    _assert_site_access(db, user, mb["site_id"])
    if mb["status"] != "RECORDED":
        raise HTTPException(status_code=400, detail="Only RECORDED entries can be certified")

    db.execute(
        text("UPDATE measurement_entries SET status = 'CERTIFIED', certified_by = :uid WHERE id = :id"),
        {"uid": user.user_id, "id": mb_id},
    )
    log_audit(db, user.company_id, user.user_id, "MB_CERTIFY", "MEASUREMENT_BOOK", mb_id)
    db.commit()
    return {"id": mb_id, "status": "CERTIFIED"}


@router.post("/measurements/{mb_id}/create-bill", status_code=201)
def create_subcontractor_bill_from_mb(
    mb_id: int,
    payload: MeasurementBillRequest,
    user: TenantUser = Depends(require_permission("labor:manage")),
    db: Session = Depends(get_db),
):
    mb = db.execute(
        text("""
            SELECT
                m.id, m.site_id, m.mb_no, m.gross_amount, m.status, m.description,
                wo.subcontractor_id, wo.boq_item_id, wo.retention_pct, wo.wo_no
            FROM measurement_entries m
            JOIN work_orders wo ON m.work_order_id = wo.id
            WHERE m.id = :id AND m.company_id = :cid
        """),
        {"id": mb_id, "cid": user.company_id},
    ).mappings().first()
    if not mb:
        raise HTTPException(status_code=404, detail="Measurement entry not found")
    _assert_site_access(db, user, mb["site_id"])
    if mb["status"] != "CERTIFIED":
        raise HTTPException(status_code=400, detail="Certify the Measurement Book entry before generating a bill")

    subtotal = round(float(mb["gross_amount"]), 2)
    gst_rate = 0.0 if payload.gst_type == "EXEMPT" else payload.gst_rate
    total_gst = round(subtotal * (gst_rate / 100.0), 2)
    if payload.gst_type == "INTRA_STATE":
        cgst = round(total_gst / 2.0, 2)
        sgst = round(total_gst - cgst, 2)
        igst = 0.0
    elif payload.gst_type == "INTER_STATE":
        cgst, sgst, igst = 0.0, 0.0, total_gst
    else:
        cgst, sgst, igst = 0.0, 0.0, 0.0

    tds_amount = round(subtotal * (payload.tds_rate / 100.0), 2)
    ret_pct = float(mb["retention_pct"] or 0)
    retention_amount = round(subtotal * (ret_pct / 100.0), 2)
    gross_total = round(subtotal + total_gst, 2)
    net_payable = round(max(gross_total - tds_amount - retention_amount, 0.0), 2)

    inv_no = (payload.invoice_no or "").strip() or f"SCB-{mb['mb_no']}"

    try:
        inv_res = db.execute(
            text("""
                INSERT INTO invoices
                (company_id, site_id, party_id, boq_item_id, invoice_type, invoice_no,
                 invoice_date, due_date, subtotal, gst_rate, gst_type,
                 cgst_amount, sgst_amount, igst_amount, tds_rate, tds_amount,
                 retention_pct, retention_amount, gross_total, net_payable,
                 paid_amount, status, notes, created_by)
                VALUES
                (:cid, :sid, :pid, :bid, 'PAYABLE', :ino,
                 :idate, :ddate, :sub, :grate, :gtype,
                 :cgst, :sgst, :igst, :trate, :tamt,
                 :rpct, :ramt, :gross, :net,
                 0.00, 'UNPAID', :notes, :uid)
            """),
            {
                "cid": user.company_id,
                "sid": mb["site_id"],
                "pid": mb["subcontractor_id"],
                "bid": mb["boq_item_id"],
                "ino": inv_no,
                "idate": payload.invoice_date,
                "ddate": payload.due_date,
                "sub": subtotal,
                "grate": gst_rate,
                "gtype": payload.gst_type,
                "cgst": cgst,
                "sgst": sgst,
                "igst": igst,
                "trate": payload.tds_rate,
                "tamt": tds_amount,
                "rpct": ret_pct,
                "ramt": retention_amount,
                "gross": gross_total,
                "net": net_payable,
                "notes": f"Auto-generated from {mb['mb_no']} ({mb['wo_no']}): {mb['description']}",
                "uid": user.user_id,
            },
        )
        inv_id = inv_res.lastrowid
        db.execute(
            text("UPDATE measurement_entries SET status = 'BILLED', invoice_id = :iid WHERE id = :id"),
            {"iid": inv_id, "id": mb_id},
        )
        log_audit(db, user.company_id, user.user_id, "MB_CREATE_BILL", "MEASUREMENT_BOOK", mb_id, {"invoice_id": inv_id, "invoice_no": inv_no, "net_payable": net_payable})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Invoice number already exists")

    return {"invoice_id": inv_id, "invoice_no": inv_no, "net_payable": net_payable, "message": "Subcontractor Payable Invoice created"}
