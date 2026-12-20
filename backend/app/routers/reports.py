from datetime import date, datetime
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.tenancy import build_site_scope_clause, can_view_all_sites as _can_view_all
from app.deps.auth import TenantUser, require_permission
from app.services.export_service import build_csv_bytes, build_pdf_buffer, build_xlsx_buffer

router = APIRouter(prefix="/api/v1/reports", tags=["Executive Report Center"])

REPORT_CATALOG = [
    {
        "report_type": "site_pnl",
        "title": "Site-wise Profitability (P&L)",
        "description": "Budget vs. receipts, approved expenses, net cashflow, and margin % across construction sites.",
        "formats": ["pdf", "xlsx", "csv"],
    },
    {
        "report_type": "boq_variance",
        "title": "BOQ Budget vs. Actual Variance",
        "description": "Line-by-line BOQ cost head utilization, remaining budget, and overrun status.",
        "formats": ["pdf", "xlsx", "csv"],
    },
    {
        "report_type": "gst_tds_register",
        "title": "GST & TDS Tax Register",
        "description": "Invoice-level CGST, SGST, IGST, TDS (194C/194J), and retention breakdown for compliance filing.",
        "formats": ["pdf", "xlsx", "csv"],
    },
    {
        "report_type": "ar_ap_aging",
        "title": "Outstanding AR/AP Aging",
        "description": "Unpaid and partially paid receivable/payable invoices grouped by 0-30, 31-60, 61-90, and 90+ days overdue.",
        "formats": ["pdf", "xlsx", "csv"],
    },
    {
        "report_type": "inventory_valuation",
        "title": "Site Material Stock Valuation",
        "description": "Current material stock balances per site, reorder thresholds, and estimated stock value.",
        "formats": ["pdf", "xlsx", "csv"],
    },
    {
        "report_type": "labor_payroll",
        "title": "Labor Wage & Payroll Summary",
        "description": "Generated wage sheets by site and period with man-days, gross wages, advances, and net payout.",
        "formats": ["pdf", "xlsx", "csv"],
    },
]


def _site_filter_sql(user: TenantUser, alias: str, site_id: Optional[int], params: Dict[str, Any]) -> str:
    clause = build_site_scope_clause(user, alias, site_id, params)
    if clause is None:
        return " AND 1 = 0 "
    return f" {clause} " if clause else ""


def _build_report_data(
    db: Session,
    user: TenantUser,
    report_type: str,
    site_id: Optional[int],
    start_date: Optional[date],
    end_date: Optional[date],
) -> Tuple[str, List[str], List[Dict[str, Any]], Dict[str, Any]]:
    params: Dict[str, Any] = {"cid": user.company_id}

    if report_type == "site_pnl":
        site_where = ""
        if site_id is not None:
            if not _can_view_all(user) and site_id not in user.assigned_site_ids:
                raise HTTPException(status_code=403, detail="No access to requested site")
            site_where = " AND s.id = :site_id"
            params["site_id"] = site_id
        elif not _can_view_all(user):
            if not user.assigned_site_ids:
                return ("Site-wise Profitability (P&L)", [], [], {})
            ph = ", ".join(f":asid_{i}" for i in range(len(user.assigned_site_ids)))
            for i, sid in enumerate(user.assigned_site_ids):
                params[f"asid_{i}"] = sid
            site_where = f" AND s.id IN ({ph})"

        date_cond = ""
        if start_date:
            date_cond += " AND l.txn_date >= :start_date"
            params["start_date"] = start_date
        if end_date:
            date_cond += " AND l.txn_date <= :end_date"
            params["end_date"] = end_date

        rows = db.execute(
            text(f"""
                SELECT
                    s.site_code,
                    s.name AS site_name,
                    s.status,
                    COALESCE(s.budget_amount, 0) AS budget_amount,
                    COALESCE(SUM(CASE WHEN l.entry_type = 'RECEIPT' AND l.approval_status = 'APPROVED' THEN l.amount ELSE 0 END), 0) AS total_receipts,
                    COALESCE(SUM(CASE WHEN l.entry_type = 'PAYMENT' AND l.approval_status = 'APPROVED' THEN l.amount ELSE 0 END), 0) AS total_expenses,
                    COALESCE(SUM(CASE WHEN l.approval_status = 'PENDING' THEN l.amount ELSE 0 END), 0) AS pending_amount
                FROM sites s
                LEFT JOIN ledger_entries l ON l.site_id = s.id AND l.company_id = s.company_id {date_cond}
                WHERE s.company_id = :cid {site_where}
                GROUP BY s.id, s.site_code, s.name, s.status, s.budget_amount
                ORDER BY s.name ASC
            """),
            params,
        ).mappings().all()

        columns = ["site_code", "site_name", "status", "budget_amount", "total_receipts", "total_expenses", "net_cashflow", "budget_used_pct", "pending_amount"]
        data = []
        tot_budget = tot_rec = tot_exp = 0.0
        for r in rows:
            b = float(r["budget_amount"])
            rec = float(r["total_receipts"])
            exp = float(r["total_expenses"])
            net = rec - exp
            used = round((exp / b * 100.0), 1) if b > 0 else 0.0
            tot_budget += b
            tot_rec += rec
            tot_exp += exp
            data.append({
                "site_code": r["site_code"],
                "site_name": r["site_name"],
                "status": r["status"],
                "budget_amount": round(b, 2),
                "total_receipts": round(rec, 2),
                "total_expenses": round(exp, 2),
                "net_cashflow": round(net, 2),
                "budget_used_pct": used,
                "pending_amount": round(float(r["pending_amount"]), 2),
            })
        summary = {
            "Sites": len(data),
            "Total Budget": round(tot_budget, 2),
            "Total Receipts": round(tot_rec, 2),
            "Total Expenses": round(tot_exp, 2),
            "Net Cashflow": round(tot_rec - tot_exp, 2),
        }
        return ("Site-wise Profitability (P&L)", columns, data, summary)

    if report_type == "boq_variance":
        sf = _site_filter_sql(user, "b", site_id, params)
        rows = db.execute(
            text(f"""
                SELECT
                    s.site_code,
                    s.name AS site_name,
                    b.item_code,
                    b.category,
                    b.description,
                    b.unit,
                    b.planned_qty,
                    b.budget_amount,
                    COALESCE(SUM(CASE WHEN l.entry_type = 'PAYMENT' AND l.approval_status = 'APPROVED' THEN l.amount ELSE 0 END), 0) AS actual_spend
                FROM boq_items b
                JOIN sites s ON s.id = b.site_id
                LEFT JOIN ledger_entries l ON l.boq_item_id = b.id AND l.company_id = b.company_id
                WHERE b.company_id = :cid {sf}
                GROUP BY b.id, s.site_code, s.name, b.item_code, b.category, b.description, b.unit, b.planned_qty, b.budget_amount
                ORDER BY s.site_code, b.item_code
            """),
            params,
        ).mappings().all()

        columns = ["site_code", "item_code", "category", "description", "budget_amount", "actual_spend", "variance", "used_pct", "alert_status"]
        data = []
        tot_b = tot_a = 0.0
        overruns = 0
        for r in rows:
            b = float(r["budget_amount"])
            a = float(r["actual_spend"])
            var = b - a
            pct = round((a / b * 100.0), 1) if b > 0 else 0.0
            status = "OVERRUN" if pct >= 100 else ("WARNING" if pct >= 85 else "ON_TRACK")
            if pct >= 85:
                overruns += 1
            tot_b += b
            tot_a += a
            data.append({
                "site_code": r["site_code"],
                "item_code": r["item_code"],
                "category": r["category"],
                "description": r["description"],
                "budget_amount": round(b, 2),
                "actual_spend": round(a, 2),
                "variance": round(var, 2),
                "used_pct": pct,
                "alert_status": status,
            })
        summary = {
            "BOQ Items": len(data),
            "Total BOQ Budget": round(tot_b, 2),
            "Total Actual Spend": round(tot_a, 2),
            "Net Variance": round(tot_b - tot_a, 2),
            "Warning / Overrun Items": overruns,
        }
        return ("BOQ Budget vs. Actual Variance", columns, data, summary)

    if report_type == "gst_tds_register":
        sf = _site_filter_sql(user, "i", site_id, params)
        date_cond = ""
        if start_date:
            date_cond += " AND i.invoice_date >= :start_date"
            params["start_date"] = start_date
        if end_date:
            date_cond += " AND i.invoice_date <= :end_date"
            params["end_date"] = end_date

        rows = db.execute(
            text(f"""
                SELECT
                    i.invoice_no,
                    i.invoice_date,
                    i.invoice_type,
                    s.site_code,
                    p.name AS party_name,
                    COALESCE(p.gstin, '-') AS party_gstin,
                    i.subtotal,
                    i.cgst_amount,
                    i.sgst_amount,
                    i.igst_amount,
                    i.tds_amount,
                    i.retention_amount,
                    i.net_payable,
                    i.status
                FROM invoices i
                JOIN sites s ON s.id = i.site_id
                JOIN parties p ON p.id = i.party_id
                WHERE i.company_id = :cid AND i.status != 'CANCELLED' {sf} {date_cond}
                ORDER BY i.invoice_date DESC, i.id DESC
            """),
            params,
        ).mappings().all()

        columns = ["invoice_no", "invoice_date", "invoice_type", "site_code", "party_name", "party_gstin", "subtotal", "cgst_amount", "sgst_amount", "igst_amount", "tds_amount", "retention_amount", "net_payable", "status"]
        data = []
        tot_gst = tot_tds = tot_ret = tot_net = 0.0
        for r in rows:
            cg = float(r["cgst_amount"])
            sg = float(r["sgst_amount"])
            ig = float(r["igst_amount"])
            td = float(r["tds_amount"])
            rt = float(r["retention_amount"])
            nt = float(r["net_payable"])
            tot_gst += cg + sg + ig
            tot_tds += td
            tot_ret += rt
            tot_net += nt
            data.append({
                "invoice_no": r["invoice_no"],
                "invoice_date": str(r["invoice_date"]),
                "invoice_type": r["invoice_type"],
                "site_code": r["site_code"],
                "party_name": r["party_name"],
                "party_gstin": r["party_gstin"],
                "subtotal": round(float(r["subtotal"]), 2),
                "cgst_amount": round(cg, 2),
                "sgst_amount": round(sg, 2),
                "igst_amount": round(ig, 2),
                "tds_amount": round(td, 2),
                "retention_amount": round(rt, 2),
                "net_payable": round(nt, 2),
                "status": r["status"],
            })
        summary = {
            "Invoices": len(data),
            "Total GST": round(tot_gst, 2),
            "Total TDS": round(tot_tds, 2),
            "Total Retention": round(tot_ret, 2),
            "Total Net Value": round(tot_net, 2),
        }
        return ("GST & TDS Tax Register", columns, data, summary)

    if report_type == "ar_ap_aging":
        sf = _site_filter_sql(user, "i", site_id, params)
        rows = db.execute(
            text(f"""
                SELECT
                    i.invoice_no,
                    i.invoice_type,
                    s.site_code,
                    p.name AS party_name,
                    i.invoice_date,
                    i.due_date,
                    i.net_payable,
                    i.paid_amount,
                    (i.net_payable - i.paid_amount) AS balance_due,
                    DATEDIFF(CURDATE(), COALESCE(i.due_date, i.invoice_date)) AS days_overdue
                FROM invoices i
                JOIN sites s ON s.id = i.site_id
                JOIN parties p ON p.id = i.party_id
                WHERE i.company_id = :cid AND i.status IN ('UNPAID', 'PARTIAL') {sf}
                ORDER BY days_overdue DESC
            """),
            params,
        ).mappings().all()

        columns = ["invoice_no", "invoice_type", "site_code", "party_name", "due_date", "days_overdue", "aging_bucket", "net_payable", "paid_amount", "balance_due"]
        data = []
        tot_ar = tot_ap = overdue_cnt = 0.0
        for r in rows:
            days = int(r["days_overdue"] or 0)
            if days <= 0:
                bucket = "CURRENT"
            elif days <= 30:
                bucket = "1-30 Days"
            elif days <= 60:
                bucket = "31-60 Days"
            elif days <= 90:
                bucket = "61-90 Days"
            else:
                bucket = "90+ Days"
            bal = float(r["balance_due"])
            if days > 0:
                overdue_cnt += 1
            if r["invoice_type"] == "RECEIVABLE":
                tot_ar += bal
            else:
                tot_ap += bal
            data.append({
                "invoice_no": r["invoice_no"],
                "invoice_type": r["invoice_type"],
                "site_code": r["site_code"],
                "party_name": r["party_name"],
                "due_date": str(r["due_date"] or r["invoice_date"]),
                "days_overdue": max(days, 0),
                "aging_bucket": bucket,
                "net_payable": round(float(r["net_payable"]), 2),
                "paid_amount": round(float(r["paid_amount"]), 2),
                "balance_due": round(bal, 2),
            })
        summary = {
            "Open Invoices": len(data),
            "Overdue Invoices": int(overdue_cnt),
            "Total AR Outstanding": round(tot_ar, 2),
            "Total AP Outstanding": round(tot_ap, 2),
        }
        return ("Outstanding AR/AP Aging", columns, data, summary)

    if report_type == "inventory_valuation":
        sf = _site_filter_sql(user, "sl", site_id, params)
        rows = db.execute(
            text(f"""
                SELECT
                    s.site_code,
                    s.name AS site_name,
                    m.material_code,
                    m.name AS material_name,
                    m.category,
                    m.unit,
                    m.reorder_level,
                    m.standard_rate,
                    COALESCE(SUM(sl.qty_change), 0) AS current_stock
                FROM site_stock_ledger sl
                JOIN sites s ON s.id = sl.site_id
                JOIN material_catalog m ON m.id = sl.material_id
                WHERE sl.company_id = :cid {sf}
                GROUP BY s.site_code, s.name, m.material_code, m.name, m.category, m.unit, m.reorder_level, m.standard_rate
                ORDER BY s.site_code, m.name
            """),
            params,
        ).mappings().all()

        columns = ["site_code", "material_code", "material_name", "category", "unit", "current_stock", "reorder_level", "standard_rate", "stock_value", "stock_status"]
        data = []
        tot_val = 0.0
        low_cnt = 0
        for r in rows:
            qty = float(r["current_stock"])
            reorder = float(r["reorder_level"])
            rate = float(r["standard_rate"])
            val = qty * rate
            low = qty <= reorder
            if low:
                low_cnt += 1
            tot_val += val
            data.append({
                "site_code": r["site_code"],
                "material_code": r["material_code"],
                "material_name": r["material_name"],
                "category": r["category"],
                "unit": r["unit"],
                "current_stock": round(qty, 3),
                "reorder_level": round(reorder, 3),
                "standard_rate": round(rate, 2),
                "stock_value": round(val, 2),
                "stock_status": "LOW_STOCK" if low else "OK",
            })
        summary = {
            "Site-Material Lines": len(data),
            "Low Stock Alerts": low_cnt,
            "Total Stock Value": round(tot_val, 2),
        }
        return ("Site Material Stock Valuation", columns, data, summary)

    if report_type == "labor_payroll":
        sf = _site_filter_sql(user, "w", site_id, params)
        date_cond = ""
        if start_date:
            date_cond += " AND w.period_start >= :start_date"
            params["start_date"] = start_date
        if end_date:
            date_cond += " AND w.period_end <= :end_date"
            params["end_date"] = end_date

        rows = db.execute(
            text(f"""
                SELECT
                    w.sheet_no,
                    s.site_code,
                    w.period_start,
                    w.period_end,
                    w.total_workers,
                    w.total_man_days,
                    w.gross_wages,
                    w.total_advances,
                    w.net_payable,
                    w.status
                FROM wage_sheets w
                JOIN sites s ON s.id = w.site_id
                WHERE w.company_id = :cid {sf} {date_cond}
                ORDER BY w.period_end DESC, w.id DESC
            """),
            params,
        ).mappings().all()

        columns = ["sheet_no", "site_code", "period_start", "period_end", "total_workers", "total_man_days", "gross_wages", "total_advances", "net_payable", "status"]
        data = []
        tot_days = tot_gross = tot_net = 0.0
        for r in rows:
            md = float(r["total_man_days"])
            gw = float(r["gross_wages"])
            np = float(r["net_payable"])
            tot_days += md
            tot_gross += gw
            tot_net += np
            data.append({
                "sheet_no": r["sheet_no"],
                "site_code": r["site_code"],
                "period_start": str(r["period_start"]),
                "period_end": str(r["period_end"]),
                "total_workers": int(r["total_workers"]),
                "total_man_days": round(md, 2),
                "gross_wages": round(gw, 2),
                "total_advances": round(float(r["total_advances"]), 2),
                "net_payable": round(np, 2),
                "status": r["status"],
            })
        summary = {
            "Wage Sheets": len(data),
            "Total Man-Days": round(tot_days, 2),
            "Total Gross Wages": round(tot_gross, 2),
            "Total Net Payable": round(tot_net, 2),
        }
        return ("Labor Wage & Payroll Summary", columns, data, summary)

    raise HTTPException(status_code=404, detail=f"Unknown report_type: {report_type}")


@router.get("/catalog")
def get_report_catalog(user: TenantUser = Depends(require_permission("reports:view"))):
    return REPORT_CATALOG


@router.get("/preview/{report_type}")
def preview_report(
    report_type: str,
    site_id: Optional[int] = Query(None),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    user: TenantUser = Depends(require_permission("reports:view")),
    db: Session = Depends(get_db),
):
    title, columns, data, summary = _build_report_data(db, user, report_type, site_id, start_date, end_date)
    return {
        "report_type": report_type,
        "title": title,
        "generated_at": datetime.utcnow().isoformat() + "Z",
        "columns": columns,
        "summary": summary,
        "row_count": len(data),
        "rows": data,
    }


@router.get("/export/{report_type}")
def export_report(
    report_type: str,
    format: str = Query("xlsx", pattern="^(csv|xlsx|pdf)$"),
    site_id: Optional[int] = Query(None),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    user: TenantUser = Depends(require_permission("reports:view")),
    db: Session = Depends(get_db),
):
    title, columns, data, summary = _build_report_data(db, user, report_type, site_id, start_date, end_date)
    company_name = db.execute(
        text("SELECT name FROM companies WHERE id = :cid"),
        {"cid": user.company_id},
    ).scalar() or "BuildLedger"

    stamp = date.today().isoformat()
    filename_base = f"{report_type}_{stamp}"

    if format == "csv":
        csv_bytes = build_csv_bytes(columns, data)
        return StreamingResponse(
            iter([csv_bytes]),
            media_type="text/csv",
            headers={"Content-Disposition": f"attachment; filename={filename_base}.csv"},
        )

    if format == "xlsx":
        out = build_xlsx_buffer(company_name, title, report_type, columns, data, summary)
        return StreamingResponse(
            out,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f"attachment; filename={filename_base}.xlsx"},
        )

    out = build_pdf_buffer(company_name, title, columns, data, summary)
    return StreamingResponse(
        out,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename_base}.pdf"},
    )
