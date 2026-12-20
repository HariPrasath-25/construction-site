"""Add boq_items, site_milestones, and ledger_entries.boq_item_id

Revision ID: 0002_boq_and_milestones
Revises: 0001_initial_schema
Create Date: 2026-12-20
"""
from typing import Sequence, Union
from alembic import op
from sqlalchemy import text

revision: str = "0002_boq_and_milestones"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS boq_items (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            item_code VARCHAR(40) NOT NULL,
            category VARCHAR(80) NOT NULL,
            description VARCHAR(255) NOT NULL,
            unit VARCHAR(20) NOT NULL DEFAULT 'LS',
            planned_qty DECIMAL(14, 3) NOT NULL DEFAULT 1.000,
            unit_rate DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            budget_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_site_boq_code (site_id, item_code),
            INDEX idx_boq_company_site (company_id, site_id),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS site_milestones (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            title VARCHAR(150) NOT NULL,
            phase_order INT NOT NULL DEFAULT 1,
            planned_start DATE NULL,
            planned_end DATE NULL,
            actual_end DATE NULL,
            progress_pct TINYINT UNSIGNED NOT NULL DEFAULT 0,
            status ENUM('NOT_STARTED', 'IN_PROGRESS', 'DELAYED', 'COMPLETED') DEFAULT 'NOT_STARTED',
            notes TEXT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_milestones_company_site (company_id, site_id),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
        )
    """)

    # Safely add boq_item_id column to ledger_entries if upgrading an existing M1 database
    conn = op.get_bind()
    col_exists = conn.execute(
        text("""
            SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'ledger_entries'
              AND COLUMN_NAME = 'boq_item_id'
        """)
    ).scalar_one()
    if not col_exists:
        op.execute("ALTER TABLE ledger_entries ADD COLUMN boq_item_id BIGINT UNSIGNED NULL AFTER party_id")
        op.execute("CREATE INDEX idx_ledger_tenant_boq ON ledger_entries (company_id, boq_item_id)")
        op.execute(
            "ALTER TABLE ledger_entries ADD CONSTRAINT fk_ledger_boq_item "
            "FOREIGN KEY (boq_item_id) REFERENCES boq_items(id) ON DELETE SET NULL"
        )

    # Seed Milestone 2 RBAC permissions
    op.execute("""
        INSERT IGNORE INTO permissions (code, module) VALUES
        ('boq:manage', 'SITES'),
        ('milestone:manage', 'SITES')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 2, id FROM permissions WHERE code = 'boq:manage'
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 3, id FROM permissions WHERE code IN ('boq:manage', 'milestone:manage')
    """)


def downgrade() -> None:
    conn = op.get_bind()
    col_exists = conn.execute(
        text("""
            SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND TABLE_NAME = 'ledger_entries'
              AND COLUMN_NAME = 'boq_item_id'
        """)
    ).scalar_one()
    if col_exists:
        op.execute("ALTER TABLE ledger_entries DROP FOREIGN KEY fk_ledger_boq_item")
        op.execute("ALTER TABLE ledger_entries DROP COLUMN boq_item_id")
    op.execute("DROP TABLE IF EXISTS site_milestones")
    op.execute("DROP TABLE IF EXISTS boq_items")
