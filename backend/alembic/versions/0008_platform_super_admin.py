"""Add platform super admin flag, tenant plan quotas, and PLATFORM_SUPER_ADMIN role

Revision ID: 0008_platform_super_admin
Revises: 0007_reports_imports_alerts
Create Date: 2026-12-20
"""
from typing import Sequence, Union
from alembic import op
from sqlalchemy import text

revision: str = "0008_platform_super_admin"
down_revision: Union[str, None] = "0007_reports_imports_alerts"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _add_column_if_missing(table: str, column: str, definition: str) -> None:
    conn = op.get_bind()
    exists = conn.execute(
        text("""
            SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = :tbl
              AND COLUMN_NAME = :col
        """),
        {"tbl": table, "col": column},
    ).scalar()
    if not exists:
        op.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def _drop_column_if_exists(table: str, column: str) -> None:
    conn = op.get_bind()
    exists = conn.execute(
        text("""
            SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = :tbl
              AND COLUMN_NAME = :col
        """),
        {"tbl": table, "col": column},
    ).scalar()
    if exists:
        op.execute(f"ALTER TABLE {table} DROP COLUMN {column}")


def upgrade() -> None:
    _add_column_if_missing("companies", "max_sites", "INT NOT NULL DEFAULT 3")
    _add_column_if_missing("companies", "max_users", "INT NOT NULL DEFAULT 10")
    _add_column_if_missing("companies", "subscription_expires_at", "DATE NULL")
    _add_column_if_missing("companies", "notes", "TEXT NULL")
    _add_column_if_missing("users", "is_platform_super_admin", "BOOLEAN NOT NULL DEFAULT FALSE")

    op.execute("""
        INSERT IGNORE INTO permissions (code, module) VALUES
        ('platform:manage', 'PLATFORM')
    """)
    op.execute("""
        INSERT IGNORE INTO roles (id, company_id, name, description) VALUES
        (6, NULL, 'PLATFORM_SUPER_ADMIN', 'Platform operator with cross-tenant onboarding, plan quotas, and workspace switching')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 6, id FROM permissions WHERE code IN ('*', 'platform:manage')
    """)


def downgrade() -> None:
    op.execute("DELETE FROM role_permissions WHERE role_id = 6")
    op.execute("DELETE FROM roles WHERE id = 6 AND name = 'PLATFORM_SUPER_ADMIN'")
    _drop_column_if_exists("users", "is_platform_super_admin")
    _drop_column_if_exists("companies", "notes")
    _drop_column_if_exists("companies", "subscription_expires_at")
    _drop_column_if_exists("companies", "max_users")
    _drop_column_if_exists("companies", "max_sites")
