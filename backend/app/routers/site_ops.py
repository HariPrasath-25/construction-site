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
    next_doc_no,
)
from app.deps.auth import TenantUser, require_permission
from app.schemas.schemas import (
    DPRCreate,
    DrawingCreate,
    DrawingStatusUpdate,
    SnagCreate,
    SnagUpdate,
    PettyCashCreate,
    EquipmentLogCreate,
)

router = APIRouter(prefix="/api/v1/site-ops", tags=["Site Operations & DPR"])


def _next_snag_no(db: Session, company_id: int) -> str:
    return next_doc_no(db, company_id, "snag_items", "snag_no", "SNG", width=3)


@router.get("/dprs")
def list_dprs(
    site_id: Optional[int] = Query(default=None),
    user: TenantUser = Depends(require_permission("site_ops:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "d", site_id, params)
    if scope_sql is None:
        return []

    rows = db.execute(
        text(f"""
            SELECT
                d.id, d.site_id, s.name AS site_name, d.report_date, d.weather,
                d.workforce_count, d.work_completed, d.materials_used, d.hindrances,
                d.next_day_plan, d.photo_url, u.full_name AS submitted_by_name, d.created_at
            FROM daily_progress_reports d
            JOIN sites s ON d.site_id = s.id
            JOIN users u ON d.submitted_by = u.id
            WHERE d.company_id = :cid {scope_sql}
            ORDER BY d.report_date DESC, d.id DESC
            LIMIT 100
        """),
        params,
    ).mappings().all()

    return [
        {
            "id": r["id"],
            "site_id": r["site_id"],
            "site_name": r["site_name"],
            "report_date": str(r["report_date"]),
            "weather": r["weather"],
            "workforce_count": int(r["workforce_count"]),
            "work_completed": r["work_completed"],
            "materials_used": r["materials_used"],
            "hindrances": r["hindrances"],
            "next_day_plan": r["next_day_plan"],
            "photo_url": r["photo_url"],
            "submitted_by_name": r["submitted_by_name"],
        }
        for r in rows
    ]


@router.post("/dprs", status_code=201)
def upsert_dpr(
    payload: DPRCreate,
    user: TenantUser = Depends(require_permission("site_ops:log")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, payload.site_id)

    db.execute(
        text("""
            INSERT INTO daily_progress_reports
            (company_id, site_id, report_date, weather, workforce_count,
             work_completed, materials_used, hindrances, next_day_plan, photo_url, submitted_by)
            VALUES
            (:cid, :sid, :rdate, :weather, :wf, :work, :mat, :hind, :plan, :photo, :uid)
            ON DUPLICATE KEY UPDATE
                weather = VALUES(weather),
                workforce_count = VALUES(workforce_count),
                work_completed = VALUES(work_completed),
                materials_used = VALUES(materials_used),
                hindrances = VALUES(hindrances),
                next_day_plan = VALUES(next_day_plan),
                photo_url = COALESCE(VALUES(photo_url), photo_url),
                submitted_by = VALUES(submitted_by)
        """),
        {
            "cid": user.company_id,
            "sid": payload.site_id,
            "rdate": payload.report_date,
            "weather": payload.weather,
            "wf": payload.workforce_count,
            "work": payload.work_completed.strip(),
            "mat": payload.materials_used,
            "hind": payload.hindrances,
            "plan": payload.next_day_plan,
            "photo": payload.photo_url,
            "uid": user.user_id,
        },
    )
    log_audit(db, user.company_id, user.user_id, "DPR_SUBMIT", "DPR", payload.site_id, {"report_date": str(payload.report_date)})
    db.commit()
    return {"message": "Daily Progress Report saved", "report_date": str(payload.report_date)}


# ========================
# 2. DRAWINGS & DOCUMENT VAULT
# ========================
@router.get("/drawings")
def list_drawings(
    site_id: Optional[int] = Query(default=None),
    discipline: Optional[str] = Query(default=None),
    user: TenantUser = Depends(require_permission("site_ops:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "dr", site_id, params)
    if scope_sql is None:
        return []

    extra = ""
    if discipline:
        extra = "AND dr.discipline = :disc"
        params["disc"] = discipline

    rows = db.execute(
        text(f"""
            SELECT
                dr.id, dr.site_id, s.name AS site_name, dr.drawing_no, dr.title,
                dr.discipline, dr.revision, dr.status, dr.file_url, dr.notes,
                u.full_name AS uploaded_by_name, dr.created_at
            FROM site_drawings dr
            JOIN sites s ON dr.site_id = s.id
            JOIN users u ON dr.uploaded_by = u.id
            WHERE dr.company_id = :cid {scope_sql} {extra}
            ORDER BY FIELD(dr.status, 'GFC', 'AS_BUILT', 'FOR_REVIEW', 'SUPERSEDED'), dr.id DESC
            LIMIT 200
        """),
        params,
    ).mappings().all()

    return [
        {
            "id": r["id"],
            "site_id": r["site_id"],
            "site_name": r["site_name"],
            "drawing_no": r["drawing_no"],
            "title": r["title"],
            "discipline": r["discipline"],
            "revision": r["revision"],
            "status": r["status"],
            "file_url": r["file_url"],
            "notes": r["notes"],
            "uploaded_by_name": r["uploaded_by_name"],
            "created_at": str(r["created_at"]),
        }
        for r in rows
    ]


@router.post("/drawings", status_code=201)
def create_drawing(
    payload: DrawingCreate,
    user: TenantUser = Depends(require_permission("site_ops:manage")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, payload.site_id)

    try:
        res = db.execute(
            text("""
                INSERT INTO site_drawings
                (company_id, site_id, drawing_no, title, discipline, revision, status, file_url, notes, uploaded_by)
                VALUES (:cid, :sid, :dno, :title, :disc, :rev, :status, :url, :notes, :uid)
            """),
            {
                "cid": user.company_id,
                "sid": payload.site_id,
                "dno": payload.drawing_no.strip().upper(),
                "title": payload.title.strip(),
                "disc": payload.discipline,
                "rev": payload.revision.strip().upper(),
                "status": payload.status,
                "url": payload.file_url,
                "notes": payload.notes,
                "uid": user.user_id,
            },
        )
        dr_id = res.lastrowid
        log_audit(db, user.company_id, user.user_id, "DRAWING_UPLOAD", "DRAWING", dr_id, {"drawing_no": payload.drawing_no, "rev": payload.revision})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Drawing number and revision already exist for this site")
    return {"id": dr_id, "message": "Drawing uploaded to vault"}


@router.patch("/drawings/{drawing_id}/status")
def update_drawing_status(
    drawing_id: int,
    payload: DrawingStatusUpdate,
    user: TenantUser = Depends(require_permission("site_ops:manage")),
    db: Session = Depends(get_db),
):
    row = db.execute(
        text("SELECT id, site_id FROM site_drawings WHERE id = :id AND company_id = :cid"),
        {"id": drawing_id, "cid": user.company_id},
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Drawing not found")
    _assert_site_access(db, user, row["site_id"])

    db.execute(
        text("UPDATE site_drawings SET status = :st WHERE id = :id"),
        {"st": payload.status, "id": drawing_id},
    )
    log_audit(db, user.company_id, user.user_id, "DRAWING_STATUS", "DRAWING", drawing_id, {"status": payload.status})
    db.commit()
    return {"id": drawing_id, "status": payload.status}


# ========================
# 3. SNAG / PUNCH LISTS
# ========================
@router.get("/snags")
def list_snags(
    site_id: Optional[int] = Query(default=None),
    status: Optional[str] = Query(default=None),
    user: TenantUser = Depends(require_permission("site_ops:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "sn", site_id, params)
    if scope_sql is None:
        return []

    extra = ""
    if status:
        extra = "AND sn.status = :status"
        params["status"] = status

    rows = db.execute(
        text(f"""
            SELECT
                sn.id, sn.snag_no, sn.site_id, s.name AS site_name,
                sn.title, sn.location_area, sn.category, sn.severity, sn.status,
                sn.assigned_to_party_id, p.name AS assigned_party_name,
                sn.due_date, sn.photo_url, sn.resolution_notes,
                u.full_name AS reported_by_name, sn.created_at
            FROM snag_items sn
            JOIN sites s ON sn.site_id = s.id
            LEFT JOIN parties p ON sn.assigned_to_party_id = p.id
            JOIN users u ON sn.reported_by = u.id
            WHERE sn.company_id = :cid {scope_sql} {extra}
            ORDER BY FIELD(sn.status, 'OPEN', 'IN_PROGRESS', 'RESOLVED', 'VERIFIED'),
                     FIELD(sn.severity, 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'),
                     sn.id DESC
            LIMIT 200
        """),
        params,
    ).mappings().all()

    return [
        {
            "id": r["id"],
            "snag_no": r["snag_no"],
            "site_id": r["site_id"],
            "site_name": r["site_name"],
            "title": r["title"],
            "location_area": r["location_area"],
            "category": r["category"],
            "severity": r["severity"],
            "status": r["status"],
            "assigned_to_party_id": r["assigned_to_party_id"],
            "assigned_party_name": r["assigned_party_name"],
            "due_date": str(r["due_date"]) if r["due_date"] else None,
            "photo_url": r["photo_url"],
            "resolution_notes": r["resolution_notes"],
            "reported_by_name": r["reported_by_name"],
        }
        for r in rows
    ]


@router.post("/snags", status_code=201)
def create_snag(
    payload: SnagCreate,
    user: TenantUser = Depends(require_permission("site_ops:log")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, payload.site_id)
    snag_no = (payload.snag_no or "").strip() or _next_snag_no(db, user.company_id)

    try:
        res = db.execute(
            text("""
                INSERT INTO snag_items
                (company_id, site_id, snag_no, title, location_area, category, severity,
                 status, assigned_to_party_id, due_date, photo_url, reported_by)
                VALUES
                (:cid, :sid, :sno, :title, :loc, :cat, :sev, 'OPEN', :pid, :ddate, :photo, :uid)
            """),
            {
                "cid": user.company_id,
                "sid": payload.site_id,
                "sno": snag_no,
                "title": payload.title.strip(),
                "loc": payload.location_area,
                "cat": payload.category,
                "sev": payload.severity,
                "pid": payload.assigned_to_party_id,
                "ddate": payload.due_date,
                "photo": payload.photo_url,
                "uid": user.user_id,
            },
        )
        snag_id = res.lastrowid
        log_audit(db, user.company_id, user.user_id, "SNAG_CREATE", "SNAG", snag_id, {"snag_no": snag_no, "severity": payload.severity})
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Snag number already exists")
    return {"id": snag_id, "snag_no": snag_no}


@router.patch("/snags/{snag_id}")
def update_snag(
    snag_id: int,
    payload: SnagUpdate,
    user: TenantUser = Depends(require_permission("site_ops:log")),
    db: Session = Depends(get_db),
):
    row = db.execute(
        text("SELECT id, site_id FROM snag_items WHERE id = :id AND company_id = :cid"),
        {"id": snag_id, "cid": user.company_id},
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Snag item not found")
    _assert_site_access(db, user, row["site_id"])

    if payload.status == "VERIFIED" and "*" not in user.permissions and "site_ops:manage" not in user.permissions:
        raise HTTPException(status_code=403, detail="Only managers can mark snags as VERIFIED")

    resolved_sql = ", resolved_at = CURRENT_TIMESTAMP" if payload.status in ("RESOLVED", "VERIFIED") else ""
    db.execute(
        text(f"""
            UPDATE snag_items
            SET status = :st, resolution_notes = COALESCE(:notes, resolution_notes) {resolved_sql}
            WHERE id = :id
        """),
        {"st": payload.status, "notes": payload.resolution_notes, "id": snag_id},
    )
    log_audit(db, user.company_id, user.user_id, "SNAG_UPDATE", "SNAG", snag_id, {"status": payload.status})
    db.commit()
    return {"id": snag_id, "status": payload.status}


# ========================
# 4. PETTY CASH WALLETS
# ========================
@router.get("/petty-cash")
def list_petty_cash(
    site_id: Optional[int] = Query(default=None),
    user: TenantUser = Depends(require_permission("site_ops:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "pc", site_id, params)
    if scope_sql is None:
        return {"summary": {"total_topups": 0.0, "total_expenses": 0.0, "balance": 0.0}, "items": []}

    agg = db.execute(
        text(f"""
            SELECT
                COALESCE(SUM(CASE WHEN txn_type = 'TOPUP' THEN amount ELSE 0 END), 0) AS topups,
                COALESCE(SUM(CASE WHEN txn_type = 'EXPENSE' THEN amount ELSE 0 END), 0) AS expenses
            FROM petty_cash_txns pc
            WHERE pc.company_id = :cid {scope_sql}
        """),
        params,
    ).mappings().first()

    rows = db.execute(
        text(f"""
            SELECT
                pc.id, pc.site_id, s.name AS site_name, pc.txn_date, pc.txn_type,
                pc.amount, pc.category, pc.description, pc.receipt_url,
                u.full_name AS custodian_name
            FROM petty_cash_txns pc
            JOIN sites s ON pc.site_id = s.id
            JOIN users u ON pc.custodian_user_id = u.id
            WHERE pc.company_id = :cid {scope_sql}
            ORDER BY pc.txn_date DESC, pc.id DESC
            LIMIT 150
        """),
        params,
    ).mappings().all()

    topups = round(float(agg["topups"]), 2)
    expenses = round(float(agg["expenses"]), 2)
    return {
        "summary": {
            "total_topups": topups,
            "total_expenses": expenses,
            "balance": round(topups - expenses, 2),
        },
        "items": [
            {
                "id": r["id"],
                "site_id": r["site_id"],
                "site_name": r["site_name"],
                "txn_date": str(r["txn_date"]),
                "txn_type": r["txn_type"],
                "amount": float(r["amount"]),
                "category": r["category"],
                "description": r["description"],
                "receipt_url": r["receipt_url"],
                "custodian_name": r["custodian_name"],
            }
            for r in rows
        ],
    }


@router.post("/petty-cash", status_code=201)
def create_petty_cash_txn(
    payload: PettyCashCreate,
    user: TenantUser = Depends(require_permission("site_ops:log")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, payload.site_id)
    if payload.txn_type == "TOPUP" and "*" not in user.permissions and "site_ops:manage" not in user.permissions:
        raise HTTPException(status_code=403, detail="Only managers or accountants can issue petty cash top-ups")

    res = db.execute(
        text("""
            INSERT INTO petty_cash_txns
            (company_id, site_id, custodian_user_id, txn_date, txn_type, amount, category, description, receipt_url, created_by)
            VALUES (:cid, :sid, :uid, :tdate, :ttype, :amt, :cat, :desc, :rurl, :uid)
        """),
        {
            "cid": user.company_id,
            "sid": payload.site_id,
            "uid": user.user_id,
            "tdate": payload.txn_date,
            "ttype": payload.txn_type,
            "amt": payload.amount,
            "cat": payload.category,
            "desc": payload.description.strip(),
            "rurl": payload.receipt_url,
        },
    )
    log_audit(db, user.company_id, user.user_id, f"PETTY_CASH_{payload.txn_type}", "PETTY_CASH", res.lastrowid, {"amount": payload.amount})
    db.commit()
    return {"id": res.lastrowid, "message": f"Petty cash {payload.txn_type.lower()} recorded"}


# ========================
# 5. EQUIPMENT & FUEL LOGS
# ========================
@router.get("/equipment")
def list_equipment_logs(
    site_id: Optional[int] = Query(default=None),
    user: TenantUser = Depends(require_permission("site_ops:view")),
    db: Session = Depends(get_db),
):
    params: dict = {"cid": user.company_id}
    scope_sql = _site_scope_clause(user, "eq", site_id, params)
    if scope_sql is None:
        return {"summary": {"total_hours": 0.0, "total_fuel_liters": 0.0, "total_rental_cost": 0.0}, "items": []}

    agg = db.execute(
        text(f"""
            SELECT
                COALESCE(SUM(hours_used), 0) AS hrs,
                COALESCE(SUM(fuel_liters), 0) AS fuel,
                COALESCE(SUM(rental_cost), 0) AS cost
            FROM equipment_logs eq
            WHERE eq.company_id = :cid {scope_sql}
        """),
        params,
    ).mappings().first()

    rows = db.execute(
        text(f"""
            SELECT
                eq.id, eq.site_id, s.name AS site_name, eq.equipment_name, eq.equipment_type,
                eq.ownership, eq.vendor_id, p.name AS vendor_name, eq.log_date,
                eq.hours_used, eq.fuel_liters, eq.rental_cost, eq.operator_name, eq.notes
            FROM equipment_logs eq
            JOIN sites s ON eq.site_id = s.id
            LEFT JOIN parties p ON eq.vendor_id = p.id
            WHERE eq.company_id = :cid {scope_sql}
            ORDER BY eq.log_date DESC, eq.id DESC
            LIMIT 150
        """),
        params,
    ).mappings().all()

    return {
        "summary": {
            "total_hours": round(float(agg["hrs"]), 2),
            "total_fuel_liters": round(float(agg["fuel"]), 2),
            "total_rental_cost": round(float(agg["cost"]), 2),
        },
        "items": [
            {
                "id": r["id"],
                "site_id": r["site_id"],
                "site_name": r["site_name"],
                "equipment_name": r["equipment_name"],
                "equipment_type": r["equipment_type"],
                "ownership": r["ownership"],
                "vendor_name": r["vendor_name"],
                "log_date": str(r["log_date"]),
                "hours_used": float(r["hours_used"]),
                "fuel_liters": float(r["fuel_liters"]),
                "rental_cost": float(r["rental_cost"]),
                "operator_name": r["operator_name"],
                "notes": r["notes"],
            }
            for r in rows
        ],
    }


@router.post("/equipment", status_code=201)
def create_equipment_log(
    payload: EquipmentLogCreate,
    user: TenantUser = Depends(require_permission("site_ops:log")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, payload.site_id)

    res = db.execute(
        text("""
            INSERT INTO equipment_logs
            (company_id, site_id, equipment_name, equipment_type, ownership, vendor_id,
             log_date, hours_used, fuel_liters, rental_cost, operator_name, notes, logged_by)
            VALUES
            (:cid, :sid, :ename, :etype, :own, :vid, :ldate, :hrs, :fuel, :cost, :op, :notes, :uid)
        """),
        {
            "cid": user.company_id,
            "sid": payload.site_id,
            "ename": payload.equipment_name.strip(),
            "etype": payload.equipment_type.strip(),
            "own": payload.ownership,
            "vid": payload.vendor_id,
            "ldate": payload.log_date,
            "hrs": payload.hours_used,
            "fuel": payload.fuel_liters,
            "cost": payload.rental_cost,
            "op": payload.operator_name,
            "notes": payload.notes,
            "uid": user.user_id,
        },
    )
    log_audit(db, user.company_id, user.user_id, "EQUIPMENT_LOG", "EQUIPMENT", res.lastrowid, {"equipment": payload.equipment_name, "hours": payload.hours_used})
    db.commit()
    return {"id": res.lastrowid, "message": "Equipment log recorded"}
