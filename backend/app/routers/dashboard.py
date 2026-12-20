from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.deps.auth import TenantUser, require_permission

router = APIRouter(prefix="/api/v1/dashboard", tags=["Dashboard"])


@router.get("/summary")
def get_dashboard_summary(
    site_id: Optional[int] = Query(default=None),
    user: TenantUser = Depends(require_permission("dashboard:view")),
    db: Session = Depends(get_db),
):
    site_filter_sql = ""
    params: dict = {"cid": user.company_id}
    can_view_all = "*" in user.permissions or "site:view_all" in user.permissions

    if site_id:
        if not can_view_all and site_id not in user.assigned_site_ids:
            raise HTTPException(status_code=403, detail="Not authorized for this site")
        site_filter_sql = "AND l.site_id = :site_id"
        params["site_id"] = site_id
    elif not can_view_all:
        if not user.assigned_site_ids:
            return {
                "kpis": {
                    "total_receipts": 0.0,
                    "total_payments": 0.0,
                    "net_cash_balance": 0.0,
                    "pending_approvals_count": 0,
                    "boq_overrun_count": 0,
                    "total_payable_due": 0.0,
                    "total_receivable_due": 0.0,
                    "low_stock_count": 0,
                    "pending_indents_count": 0,
                    "today_workers_present": 0,
                    "active_work_orders_count": 0,
                    "open_snags_count": 0,
                },
                "site_breakdown": [],
                "monthly_cashflow": [],
                "top_vendors": [],
                "boq_alerts": [],
                "low_stock_alerts": [],
            }
        placeholders = ", ".join(f":sid_{i}" for i in range(len(user.assigned_site_ids)))
        site_filter_sql = f"AND l.site_id IN ({placeholders})"
        for i, sid in enumerate(user.assigned_site_ids):
            params[f"sid_{i}"] = sid

    kpi_row = db.execute(
        text(f"""
            SELECT
                COALESCE(SUM(CASE WHEN entry_type = 'RECEIPT' AND approval_status = 'APPROVED' THEN amount ELSE 0 END), 0) AS total_receipts,
                COALESCE(SUM(CASE WHEN entry_type = 'PAYMENT' AND approval_status = 'APPROVED' THEN amount ELSE 0 END), 0) AS total_payments,
                COALESCE(SUM(CASE WHEN approval_status = 'PENDING' THEN 1 ELSE 0 END), 0) AS pending_approvals_count
            FROM ledger_entries l
            WHERE l.company_id = :cid {site_filter_sql}
        """),
        params,
    ).mappings().first()

    inv_kpi = db.execute(
        text(f"""
            SELECT
                COALESCE(SUM(CASE WHEN invoice_type = 'PAYABLE' AND status IN ('UNPAID', 'PARTIAL') THEN (net_payable - paid_amount) ELSE 0 END), 0) AS payable_due,
                COALESCE(SUM(CASE WHEN invoice_type = 'RECEIVABLE' AND status IN ('UNPAID', 'PARTIAL') THEN (net_payable - paid_amount) ELSE 0 END), 0) AS receivable_due
            FROM invoices l
            WHERE l.company_id = :cid {site_filter_sql}
        """),
        params,
    ).mappings().first()

    pending_indents_count = int(
        db.execute(
            text(f"""
                SELECT COUNT(*)
                FROM material_indents l
                WHERE l.company_id = :cid AND l.status = 'PENDING' {site_filter_sql}
            """),
            params,
        ).scalar() or 0
    )

    today_workers_present = int(
        db.execute(
            text(f"""
                SELECT COUNT(*)
                FROM daily_attendance l
                WHERE l.company_id = :cid AND l.work_date = CURDATE()
                  AND l.status IN ('PRESENT', 'HALF_DAY') {site_filter_sql}
            """),
            params,
        ).scalar() or 0
    )

    active_work_orders_count = int(
        db.execute(
            text(f"""
                SELECT COUNT(*)
                FROM work_orders l
                WHERE l.company_id = :cid AND l.status = 'ACTIVE' {site_filter_sql}
            """),
            params,
        ).scalar() or 0
    )

    open_snags_count = int(
        db.execute(
            text(f"""
                SELECT COUNT(*)
                FROM snag_items l
                WHERE l.company_id = :cid AND l.status IN ('OPEN', 'IN_PROGRESS') {site_filter_sql}
            """),
            params,
        ).scalar() or 0
    )

    stock_rows = db.execute(
        text(f"""
            SELECT
                l.site_id, s.name AS site_name,
                l.material_id, m.material_code, m.name AS material_name, m.unit, m.reorder_level,
                SUM(l.qty_change) AS on_hand_qty
            FROM site_stock_ledger l
            JOIN sites s ON l.site_id = s.id
            JOIN material_catalog m ON l.material_id = m.id
            WHERE l.company_id = :cid AND m.reorder_level > 0 {site_filter_sql}
            GROUP BY l.site_id, s.name, l.material_id, m.material_code, m.name, m.unit, m.reorder_level
            HAVING SUM(l.qty_change) <= m.reorder_level
            ORDER BY (SUM(l.qty_change) / m.reorder_level) ASC
            LIMIT 8
        """),
        params,
    ).mappings().all()

    low_stock_alerts = [
        {
            "site_id": r["site_id"],
            "site_name": r["site_name"],
            "material_id": r["material_id"],
            "material_code": r["material_code"],
            "material_name": r["material_name"],
            "unit": r["unit"],
            "on_hand_qty": round(float(r["on_hand_qty"] or 0), 3),
            "reorder_level": round(float(r["reorder_level"] or 0), 3),
        }
        for r in stock_rows
    ]

    total_receipts = float(kpi_row["total_receipts"])
    total_payments = float(kpi_row["total_payments"])
    pending_count = int(kpi_row["pending_approvals_count"])

    site_rows = db.execute(
        text(f"""
            SELECT
                s.id AS site_id,
                s.name AS site_name,
                s.status AS site_status,
                s.budget_amount,
                COALESCE(SUM(CASE WHEN l.entry_type = 'RECEIPT' THEN l.amount ELSE 0 END), 0) AS receipts,
                COALESCE(SUM(CASE WHEN l.entry_type = 'PAYMENT' THEN l.amount ELSE 0 END), 0) AS payments
            FROM sites s
            LEFT JOIN ledger_entries l
                ON l.site_id = s.id AND l.company_id = :cid AND l.approval_status = 'APPROVED'
            WHERE s.company_id = :cid {site_filter_sql.replace('l.site_id', 's.id')}
            GROUP BY s.id, s.name, s.status, s.budget_amount
            ORDER BY payments DESC
        """),
        params,
    ).mappings().all()

    site_breakdown = []
    for r in site_rows:
        budget = float(r["budget_amount"] or 0)
        receipts = float(r["receipts"])
        payments = float(r["payments"])
        site_breakdown.append({
            "site_id": r["site_id"],
            "site_name": r["site_name"],
            "site_status": r["site_status"],
            "budget": budget,
            "receipts": receipts,
            "payments": payments,
            "net_balance": receipts - payments,
            "budget_used_pct": round((payments / budget * 100), 1) if budget > 0 else 0.0,
            "spend_share_pct": round((payments / total_payments * 100), 1) if total_payments > 0 else 0.0,
        })

    monthly_rows = db.execute(
        text(f"""
            SELECT
                DATE_FORMAT(txn_date, '%Y-%m') AS month,
                SUM(CASE WHEN entry_type = 'RECEIPT' THEN amount ELSE 0 END) AS receipts,
                SUM(CASE WHEN entry_type = 'PAYMENT' THEN amount ELSE 0 END) AS payments
            FROM ledger_entries l
            WHERE l.company_id = :cid AND l.approval_status = 'APPROVED' {site_filter_sql}
            GROUP BY DATE_FORMAT(txn_date, '%Y-%m')
            ORDER BY month ASC
        """),
        params,
    ).mappings().all()

    top_vendors = db.execute(
        text(f"""
            SELECT
                COALESCE(p.name, l.particulars) AS vendor_name,
                COALESCE(p.trade_category, 'General') AS trade,
                SUM(l.amount) AS total_spend
            FROM ledger_entries l
            LEFT JOIN parties p ON l.party_id = p.id
            WHERE l.company_id = :cid AND l.entry_type = 'PAYMENT'
              AND l.approval_status = 'APPROVED' {site_filter_sql}
            GROUP BY vendor_name, trade
            ORDER BY total_spend DESC
            LIMIT 10
        """),
        params,
    ).mappings().all()

    boq_rows = db.execute(
        text(f"""
            SELECT
                b.id AS boq_item_id,
                b.site_id,
                s.name AS site_name,
                b.item_code,
                b.category,
                b.description,
                b.budget_amount,
                COALESCE(SUM(CASE WHEN l.entry_type = 'PAYMENT' AND l.approval_status = 'APPROVED' THEN l.amount ELSE 0 END), 0) AS actual_spend
            FROM boq_items b
            JOIN sites s ON b.site_id = s.id
            LEFT JOIN ledger_entries l ON l.boq_item_id = b.id AND l.company_id = :cid
            WHERE b.company_id = :cid {site_filter_sql.replace('l.site_id', 'b.site_id')}
            GROUP BY b.id, b.site_id, s.name, b.item_code, b.category, b.description, b.budget_amount
        """),
        params,
    ).mappings().all()

    boq_alerts = []
    overrun_count = 0
    for r in boq_rows:
        budget = float(r["budget_amount"] or 0)
        actual = float(r["actual_spend"] or 0)
        if budget <= 0 and actual <= 0:
            continue
        util = round((actual / budget) * 100, 1) if budget > 0 else 100.0
        if util >= 85.0:
            level = "OVERRUN" if util >= 100.0 else "WARNING"
            if level == "OVERRUN":
                overrun_count += 1
            boq_alerts.append({
                "boq_item_id": r["boq_item_id"],
                "site_id": r["site_id"],
                "site_name": r["site_name"],
                "item_code": r["item_code"],
                "category": r["category"],
                "description": r["description"],
                "budget_amount": budget,
                "actual_spend": actual,
                "utilization_pct": util,
                "alert_level": level,
            })
    boq_alerts.sort(key=lambda x: x["utilization_pct"], reverse=True)

    return {
        "kpis": {
            "total_receipts": total_receipts,
            "total_payments": total_payments,
            "net_cash_balance": total_receipts - total_payments,
            "pending_approvals_count": pending_count,
            "boq_overrun_count": overrun_count,
            "total_payable_due": round(float(inv_kpi["payable_due"]), 2),
            "total_receivable_due": round(float(inv_kpi["receivable_due"]), 2),
            "low_stock_count": len(low_stock_alerts),
            "pending_indents_count": pending_indents_count,
            "today_workers_present": today_workers_present,
            "active_work_orders_count": active_work_orders_count,
            "open_snags_count": open_snags_count,
        },
        "site_breakdown": site_breakdown,
        "monthly_cashflow": [
            {"month": r["month"], "receipts": float(r["receipts"]), "payments": float(r["payments"])}
            for r in monthly_rows
        ],
        "top_vendors": [
            {"vendor_name": r["vendor_name"], "trade": r["trade"], "total_spend": float(r["total_spend"])}
            for r in top_vendors
        ],
        "boq_alerts": boq_alerts[:10],
        "low_stock_alerts": low_stock_alerts,
    }
