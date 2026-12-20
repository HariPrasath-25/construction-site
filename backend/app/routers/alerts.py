from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.deps.auth import TenantUser, get_current_user
from app.services.alert_engine import sync_company_alerts

router = APIRouter(prefix="/api/v1/alerts", tags=["Notifications & Alerts Center"])


@router.post("/sync")
def sync_alerts(
    user: TenantUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    synced = sync_company_alerts(db, user.company_id)
    return {"synced_alerts": synced}


@router.get("/unread-count")
def get_unread_count(
    user: TenantUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cnt = db.execute(
        text("""
            SELECT COUNT(*) FROM notifications
            WHERE company_id = :cid AND is_read = FALSE
              AND (user_id IS NULL OR user_id = :uid)
        """),
        {"cid": user.company_id, "uid": user.user_id},
    ).scalar() or 0
    return {"unread_count": int(cnt)}


@router.get("")
def list_alerts(
    unread_only: bool = Query(False),
    category: Optional[str] = Query(None),
    auto_sync: bool = Query(True),
    user: TenantUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if auto_sync:
        sync_company_alerts(db, user.company_id)

    params = {"cid": user.company_id, "uid": user.user_id}
    where = "company_id = :cid AND (user_id IS NULL OR user_id = :uid)"
    if unread_only:
        where += " AND is_read = FALSE"
    if category and category.upper() != "ALL":
        where += " AND category = :cat"
        params["cat"] = category.upper()

    rows = db.execute(
        text(f"""
            SELECT * FROM notifications
            WHERE {where}
            ORDER BY is_read ASC, FIELD(severity, 'CRITICAL', 'WARNING', 'INFO'), created_at DESC
            LIMIT 150
        """),
        params,
    ).mappings().all()

    unread_count = db.execute(
        text("""
            SELECT COUNT(*) FROM notifications
            WHERE company_id = :cid AND is_read = FALSE
              AND (user_id IS NULL OR user_id = :uid)
        """),
        {"cid": user.company_id, "uid": user.user_id},
    ).scalar() or 0

    return {
        "unread_count": int(unread_count),
        "items": [dict(r) for r in rows],
    }


@router.patch("/{alert_id}/read")
def mark_alert_read(
    alert_id: int,
    user: TenantUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = db.execute(
        text("""
            UPDATE notifications
            SET is_read = TRUE, read_at = NOW()
            WHERE id = :aid AND company_id = :cid
        """),
        {"aid": alert_id, "cid": user.company_id},
    )
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    db.commit()
    return {"id": alert_id, "is_read": True}


@router.post("/mark-all-read")
def mark_all_read(
    user: TenantUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = db.execute(
        text("""
            UPDATE notifications
            SET is_read = TRUE, read_at = NOW()
            WHERE company_id = :cid AND is_read = FALSE
              AND (user_id IS NULL OR user_id = :uid)
        """),
        {"cid": user.company_id, "uid": user.user_id},
    )
    db.commit()
    return {"marked_read": res.rowcount}


@router.delete("/{alert_id}")
def dismiss_alert(
    alert_id: int,
    user: TenantUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = db.execute(
        text("DELETE FROM notifications WHERE id = :aid AND company_id = :cid"),
        {"aid": alert_id, "cid": user.company_id},
    )
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    db.commit()
    return {"deleted": True}
