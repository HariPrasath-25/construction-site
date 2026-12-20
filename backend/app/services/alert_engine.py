"""Operational alert scanning engine decoupled from the alerts router."""
from sqlalchemy import text
from sqlalchemy.orm import Session


def _upsert_alert(
    db: Session,
    company_id: int,
    alert_key: str,
    category: str,
    severity: str,
    title: str,
    message: str,
    link_path: str,
) -> None:
    db.execute(
        text("""
            INSERT INTO notifications (company_id, alert_key, category, severity, title, message, link_path)
            VALUES (:cid, :akey, :cat, :sev, :title, :msg, :link)
            ON DUPLICATE KEY UPDATE
                severity = VALUES(severity),
                title = VALUES(title),
                message = VALUES(message),
                link_path = VALUES(link_path)
        """),
        {
            "cid": company_id,
            "akey": alert_key[:120],
            "cat": category,
            "sev": severity,
            "title": title[:180],
            "msg": message,
            "link": link_path[:255],
        },
    )


def _scan_boq_overruns(db: Session, company_id: int) -> int:
    rows = db.execute(
        text("""
            SELECT
                b.id, b.site_id, s.site_code, b.item_code, b.description, b.budget_amount,
                COALESCE(SUM(CASE WHEN l.entry_type = 'PAYMENT' AND l.approval_status = 'APPROVED' THEN l.amount ELSE 0 END), 0) AS actual_spend
            FROM boq_items b
            JOIN sites s ON s.id = b.site_id
            LEFT JOIN ledger_entries l ON l.boq_item_id = b.id AND l.company_id = b.company_id
            WHERE b.company_id = :cid AND b.budget_amount > 0
            GROUP BY b.id, b.site_id, s.site_code, b.item_code, b.description, b.budget_amount
            HAVING (actual_spend / b.budget_amount) >= 0.85
        """),
        {"cid": company_id},
    ).mappings().all()
    for r in rows:
        pct = float(r["actual_spend"]) / float(r["budget_amount"]) * 100.0
        _upsert_alert(
            db, company_id, f"boq_overrun_{r['id']}", "BUDGET",
            "CRITICAL" if pct >= 100 else "WARNING",
            f"BOQ {'Overrun' if pct >= 100 else 'Near Limit'}: {r['site_code']} / {r['item_code']}",
            f"{r['description']} is at {pct:.1f}% of budget (₹{float(r['actual_spend']):,.0f} of ₹{float(r['budget_amount']):,.0f}).",
            f"/sites/{r['site_id']}",
        )
    return len(rows)


def _scan_low_stock(db: Session, company_id: int) -> int:
    rows = db.execute(
        text("""
            SELECT
                sl.site_id, s.site_code, sl.material_id, m.name AS material_name, m.unit, m.reorder_level,
                COALESCE(SUM(sl.qty_change), 0) AS current_stock
            FROM site_stock_ledger sl
            JOIN sites s ON s.id = sl.site_id
            JOIN material_catalog m ON m.id = sl.material_id
            WHERE sl.company_id = :cid AND m.reorder_level > 0
            GROUP BY sl.site_id, s.site_code, sl.material_id, m.name, m.unit, m.reorder_level
            HAVING current_stock <= m.reorder_level
        """),
        {"cid": company_id},
    ).mappings().all()
    for r in rows:
        _upsert_alert(
            db, company_id, f"low_stock_{r['site_id']}_{r['material_id']}", "INVENTORY",
            "WARNING" if float(r["current_stock"]) > 0 else "CRITICAL",
            f"Low Stock: {r['material_name']} at {r['site_code']}",
            f"Available stock is {float(r['current_stock']):g} {r['unit']} (reorder level: {float(r['reorder_level']):g} {r['unit']}).",
            "/procurement",
        )
    return len(rows)


def _scan_overdue_invoices(db: Session, company_id: int) -> int:
    rows = db.execute(
        text("""
            SELECT i.id, i.invoice_no, i.invoice_type, p.name AS party_name, i.due_date,
                   (i.net_payable - i.paid_amount) AS balance_due
            FROM invoices i
            JOIN parties p ON p.id = i.party_id
            WHERE i.company_id = :cid
              AND i.status IN ('UNPAID', 'PARTIAL')
              AND i.due_date IS NOT NULL
              AND i.due_date < CURDATE()
        """),
        {"cid": company_id},
    ).mappings().all()
    for r in rows:
        _upsert_alert(
            db, company_id, f"overdue_inv_{r['id']}", "INVOICE", "CRITICAL",
            f"Overdue {r['invoice_type']}: {r['invoice_no']}",
            f"{r['party_name']} has ₹{float(r['balance_due']):,.0f} overdue since {r['due_date']}.",
            "/invoices",
        )
    return len(rows)


def _scan_pending_approvals(db: Session, company_id: int) -> int:
    row = db.execute(
        text("""
            SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS total_amt
            FROM ledger_entries
            WHERE company_id = :cid AND approval_status = 'PENDING'
        """),
        {"cid": company_id},
    ).mappings().first()
    if row and int(row["cnt"]) > 0:
        _upsert_alert(
            db, company_id, "pending_ledger_approvals", "APPROVAL", "WARNING",
            f"{int(row['cnt'])} Cashbook Entries Awaiting Approval",
            f"Total pending amount of ₹{float(row['total_amt']):,.0f} requires manager or accountant review.",
            "/ledger",
        )
        return 1
    return 0


def _scan_open_snags(db: Session, company_id: int) -> int:
    rows = db.execute(
        text("""
            SELECT sn.id, sn.snag_no, sn.title, sn.severity, s.site_code
            FROM snag_items sn
            JOIN sites s ON s.id = sn.site_id
            WHERE sn.company_id = :cid
              AND sn.status IN ('OPEN', 'IN_PROGRESS')
              AND sn.severity IN ('HIGH', 'CRITICAL')
        """),
        {"cid": company_id},
    ).mappings().all()
    for r in rows:
        _upsert_alert(
            db, company_id, f"open_snag_{r['id']}", "SNAG",
            "CRITICAL" if r["severity"] == "CRITICAL" else "WARNING",
            f"{r['severity']} Snag {r['snag_no']} ({r['site_code']})",
            f"{r['title']} is still open and requires site corrective action.",
            "/site-ops",
        )
    return len(rows)


def _scan_delayed_milestones(db: Session, company_id: int) -> int:
    rows = db.execute(
        text("""
            SELECT m.id, m.site_id, s.site_code, m.title, m.planned_end
            FROM site_milestones m
            JOIN sites s ON s.id = m.site_id
            WHERE m.company_id = :cid
              AND m.status != 'COMPLETED'
              AND m.planned_end IS NOT NULL
              AND m.planned_end < CURDATE()
        """),
        {"cid": company_id},
    ).mappings().all()
    for r in rows:
        _upsert_alert(
            db, company_id, f"overdue_milestone_{r['id']}", "MILESTONE", "WARNING",
            f"Delayed Milestone: {r['title']} ({r['site_code']})",
            f"Target completion date {r['planned_end']} has passed and milestone is not yet completed.",
            f"/sites/{r['site_id']}",
        )
    return len(rows)


def sync_company_alerts(db: Session, company_id: int) -> int:
    """Run all operational alert scanners for a tenant and commit upserted alerts."""
    scanners = (
        _scan_boq_overruns,
        _scan_low_stock,
        _scan_overdue_invoices,
        _scan_pending_approvals,
        _scan_open_snags,
        _scan_delayed_milestones,
    )
    total = sum(scanner(db, company_id) for scanner in scanners)
    db.commit()
    return total
