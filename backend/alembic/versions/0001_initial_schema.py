"""Initial BuildLedger schema and audit:view permission

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-20
"""
from pathlib import Path
from typing import Sequence, Union
from alembic import op

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    sql_dir = Path(__file__).resolve().parents[2] / "sql"
    for filename in ("schema.sql", "seed.sql"):
        sql_text = (sql_dir / filename).read_text(encoding="utf-8")
        for stmt in sql_text.split(";"):
            cleaned = stmt.strip()
            if not cleaned or cleaned.upper().startswith("CREATE DATABASE") or cleaned.upper().startswith("USE "):
                continue
            op.execute(cleaned)


def downgrade() -> None:
    for tbl in (
        "audit_logs",
        "ledger_entries",
        "parties",
        "user_site_assignments",
        "sites",
        "users",
        "role_permissions",
        "permissions",
        "roles",
        "companies",
    ):
        op.execute(f"DROP TABLE IF EXISTS {tbl}")
