import json
from typing import Any, Dict, Optional
from sqlalchemy import text
from sqlalchemy.orm import Session


def log_audit(
    db: Session,
    company_id: int,
    user_id: int,
    action: str,
    entity_type: str,
    entity_id: int,
    payload: Optional[Dict[str, Any]] = None,
) -> None:
    """Persist an immutable tenant-scoped audit trail record."""
    serialized = json.dumps(payload, default=str) if payload is not None else None
    db.execute(
        text("""
            INSERT INTO audit_logs (company_id, user_id, action, entity_type, entity_id, payload)
            VALUES (:cid, :uid, :action, :etype, :eid, :payload)
        """),
        {
            "cid": company_id,
            "uid": user_id,
            "action": action,
            "etype": entity_type,
            "eid": entity_id,
            "payload": serialized,
        },
    )
