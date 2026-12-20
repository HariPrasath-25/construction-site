"""Shared multi-tenant RBAC, site-scoping, and sequential document code helpers."""
from datetime import date
from typing import Any, Dict, Optional
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.deps.auth import TenantUser

ALLOWED_SEQUENCE_TABLES = {
    ("material_indents", "indent_no"),
    ("purchase_orders", "po_no"),
    ("grn_entries", "grn_no"),
    ("wage_sheets", "sheet_no"),
    ("work_orders", "wo_no"),
    ("measurement_entries", "mb_no"),
    ("snag_items", "snag_no"),
}


def can_view_all_sites(user: TenantUser) -> bool:
    """Return True if the user has platform super-admin, wildcard, or company-wide site visibility."""
    return user.is_super_admin or "*" in user.permissions or "site:view_all" in user.permissions


def assert_site_access(db: Session, user: TenantUser, site_id: int) -> None:
    """Verify the site belongs to the active tenant and the user is authorized to access it."""
    site = db.execute(
        text("SELECT id FROM sites WHERE id = :sid AND company_id = :cid"),
        {"sid": site_id, "cid": user.company_id},
    ).first()
    if not site:
        raise HTTPException(status_code=404, detail="Site not found")
    if not can_view_all_sites(user) and site_id not in user.assigned_site_ids:
        raise HTTPException(status_code=403, detail="Not authorized for this site")


def build_site_scope_clause(
    user: TenantUser,
    alias: str,
    site_id: Optional[int],
    params: Dict[str, Any],
) -> Optional[str]:
    """
    Build a parameterized SQL `AND <alias>.site_id ...` clause for tenant-scoped queries.

    Returns:
      - `None` when a site-restricted user has zero assigned sites (caller should return empty results).
      - `""` when the user has company-wide visibility and no `site_id` filter was requested.
      - `"AND <alias>.site_id = :site_id"` or `"AND <alias>.site_id IN (...)"` otherwise.
    """
    if site_id is not None:
        if not can_view_all_sites(user) and site_id not in user.assigned_site_ids:
            raise HTTPException(status_code=403, detail="Not authorized for this site")
        params["site_id"] = site_id
        return f"AND {alias}.site_id = :site_id"

    if not can_view_all_sites(user):
        if not user.assigned_site_ids:
            return None
        placeholders = ", ".join(f":sid_{i}" for i in range(len(user.assigned_site_ids)))
        for i, sid in enumerate(user.assigned_site_ids):
            params[f"sid_{i}"] = sid
        return f"AND {alias}.site_id IN ({placeholders})"

    return ""


def next_doc_no(
    db: Session,
    company_id: int,
    table: str,
    col: str,
    prefix: str,
    width: int = 4,
) -> str:
    """Generate a tenant-scoped sequential document number using an explicit table/column allowlist."""
    if (table, col) not in ALLOWED_SEQUENCE_TABLES:
        raise ValueError(f"Unsupported sequence target: {table}.{col}")
    today_tag = date.today().strftime("%Y%m%d")
    pattern = f"{prefix}-{today_tag}-%"
    cnt = db.execute(
        text(f"SELECT COUNT(*) FROM {table} WHERE company_id = :cid AND {col} LIKE :pat"),
        {"cid": company_id, "pat": pattern},
    ).scalar() or 0
    return f"{prefix}-{today_tag}-{int(cnt) + 1:0{width}d}"
