from datetime import date
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.audit import log_audit
from app.core.database import get_db
from app.deps.auth import TenantUser, get_current_user, require_permission
from app.schemas.schemas import MilestoneCreate, MilestoneUpdate

router = APIRouter(prefix="/api/v1/sites/{site_id}/milestones", tags=["Project Milestones"])


@router.get("")
def list_milestones(
    site_id: int,
    user: TenantUser = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, site_id)

    rows = db.execute(
        text("""
            SELECT * FROM site_milestones
            WHERE company_id = :cid AND site_id = :sid
            ORDER BY phase_order ASC, id ASC
        """),
        {"cid": user.company_id, "sid": site_id},
    ).mappings().all()

    items = [dict(r) for r in rows]
    total = len(items)
    completed = sum(1 for m in items if m["status"] == "COMPLETED")
    delayed = sum(1 for m in items if m["status"] == "DELAYED")
    overall_pct = round(sum(int(m["progress_pct"]) for m in items) / total, 1) if total > 0 else 0.0

    return {
        "items": items,
        "summary": {
            "total": total,
            "completed": completed,
            "delayed": delayed,
            "overall_progress_pct": overall_pct,
        },
    }


@router.post("")
def create_milestone(
    site_id: int,
    body: MilestoneCreate,
    user: TenantUser = Depends(require_permission("milestone:manage")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, site_id)

    payload = body.model_dump()
    if payload["progress_pct"] == 100 and payload["status"] != "COMPLETED":
        payload["status"] = "COMPLETED"
        payload["actual_end"] = payload["actual_end"] or date.today()
    elif payload["status"] == "COMPLETED" and payload["progress_pct"] < 100:
        payload["progress_pct"] = 100

    res = db.execute(
        text("""
            INSERT INTO site_milestones
            (company_id, site_id, title, phase_order, planned_start, planned_end, actual_end, progress_pct, status, notes)
            VALUES
            (:cid, :sid, :title, :phase_order, :planned_start, :planned_end, :actual_end, :progress_pct, :status, :notes)
        """),
        {**payload, "cid": user.company_id, "sid": site_id},
    )
    milestone_id = res.lastrowid
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="MILESTONE_CREATED",
        entity_type="site_milestone",
        entity_id=milestone_id,
        payload={"site_id": site_id, **payload},
    )
    db.commit()
    return {"id": milestone_id, "message": "Milestone created"}


@router.patch("/{milestone_id}")
def update_milestone(
    site_id: int,
    milestone_id: int,
    body: MilestoneUpdate,
    user: TenantUser = Depends(require_permission("milestone:manage")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, site_id)

    existing = db.execute(
        text("SELECT * FROM site_milestones WHERE id = :mid AND site_id = :sid AND company_id = :cid"),
        {"mid": milestone_id, "sid": site_id, "cid": user.company_id},
    ).mappings().first()
    if not existing:
        raise HTTPException(status_code=404, detail="Milestone not found")

    updates = body.model_dump(exclude_unset=True)
    if not updates:
        return {"id": milestone_id, "message": "No changes provided"}

    if updates.get("progress_pct") == 100:
        updates["status"] = "COMPLETED"
        if not updates.get("actual_end") and not existing["actual_end"]:
            updates["actual_end"] = date.today()
    elif updates.get("status") == "COMPLETED" and updates.get("progress_pct") is None:
        updates["progress_pct"] = 100

    set_clauses = [f"{col} = :{col}" for col in updates.keys()]
    db.execute(
        text(f"UPDATE site_milestones SET {', '.join(set_clauses)} WHERE id = :mid AND site_id = :sid AND company_id = :cid"),
        {**updates, "mid": milestone_id, "sid": site_id, "cid": user.company_id},
    )
    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="MILESTONE_UPDATED",
        entity_type="site_milestone",
        entity_id=milestone_id,
        payload={"site_id": site_id, **updates},
    )
    db.commit()
    return {"id": milestone_id, "message": "Milestone updated"}


@router.delete("/{milestone_id}")
def delete_milestone(
    site_id: int,
    milestone_id: int,
    user: TenantUser = Depends(require_permission("milestone:manage")),
    db: Session = Depends(get_db),
):
    _assert_site_access(db, user, site_id)

    res = db.execute(
        text("DELETE FROM site_milestones WHERE id = :mid AND site_id = :sid AND company_id = :cid"),
        {"mid": milestone_id, "sid": site_id, "cid": user.company_id},
    )
    if res.rowcount == 0:
        raise HTTPException(status_code=404, detail="Milestone not found")

    log_audit(
        db,
        company_id=user.company_id,
        user_id=user.user_id,
        action="MILESTONE_DELETED",
        entity_type="site_milestone",
        entity_id=milestone_id,
        payload={"site_id": site_id},
    )
    db.commit()
    return {"message": "Milestone deleted"}
