import json
import math
from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.deps.auth import TenantUser, require_permission

router = APIRouter(prefix="/api/v1/audit-logs", tags=["Audit Logs"])


@router.get("")
def list_audit_logs(
    entity_type: Optional[str] = Query(default=None),
    action: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
    user: TenantUser = Depends(require_permission("audit:view")),
    db: Session = Depends(get_db),
):
    filters = ["a.company_id = :cid"]
    params: dict = {"cid": user.company_id}

    if entity_type:
        filters.append("a.entity_type = :etype")
        params["etype"] = entity_type
    if action:
        filters.append("a.action = :action")
        params["action"] = action
    if search:
        filters.append("(u.full_name LIKE :q OR u.email LIKE :q OR a.action LIKE :q OR a.entity_type LIKE :q)")
        params["q"] = f"%{search.strip()}%"

    where_sql = " AND ".join(filters)

    total = db.execute(
        text(f"""
            SELECT COUNT(*)
            FROM audit_logs a
            LEFT JOIN users u ON a.user_id = u.id
            WHERE {where_sql}
        """),
        params,
    ).scalar_one()

    offset = (page - 1) * page_size
    rows = db.execute(
        text(f"""
            SELECT a.id, a.action, a.entity_type, a.entity_id, a.payload, a.created_at,
                   u.full_name AS actor_name, u.email AS actor_email
            FROM audit_logs a
            LEFT JOIN users u ON a.user_id = u.id
            WHERE {where_sql}
            ORDER BY a.created_at DESC, a.id DESC
            LIMIT :limit OFFSET :offset
        """),
        {**params, "limit": page_size, "offset": offset},
    ).mappings().all()

    items = []
    for r in rows:
        item = dict(r)
        if isinstance(item.get("payload"), str):
            try:
                item["payload"] = json.loads(item["payload"])
            except ValueError:
                pass
        items.append(item)

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)),
    }
