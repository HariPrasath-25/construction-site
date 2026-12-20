"""Add import_jobs, notifications tables and reports/imports RBAC permissions

Revision ID: 0007_reports_imports_alerts
Revises: 0006_site_ops_dpr_assets
Create Date: 2026-12-20
"""
from typing import Sequence, Union
from alembic import op

revision: str = "0007_reports_imports_alerts"
down_revision: Union[str, None] = "0006_site_ops_dpr_assets"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS import_jobs (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            entity_type ENUM('PARTIES', 'BOQ_ITEMS', 'LEDGER', 'WORKERS', 'MATERIALS') NOT NULL,
            filename VARCHAR(255) NOT NULL,
            total_rows INT NOT NULL DEFAULT 0,
            imported_rows INT NOT NULL DEFAULT 0,
            failed_rows INT NOT NULL DEFAULT 0,
            status ENUM('COMPLETED', 'PARTIAL', 'FAILED') NOT NULL DEFAULT 'COMPLETED',
            error_summary TEXT NULL,
            uploaded_by BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_import_jobs_company (company_id, created_at),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (uploaded_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS notifications (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            user_id BIGINT UNSIGNED NULL,
            alert_key VARCHAR(120) NULL,
            category ENUM('BUDGET', 'INVENTORY', 'INVOICE', 'APPROVAL', 'SNAG', 'MILESTONE', 'SYSTEM') NOT NULL DEFAULT 'SYSTEM',
            severity ENUM('INFO', 'WARNING', 'CRITICAL') NOT NULL DEFAULT 'WARNING',
            title VARCHAR(180) NOT NULL,
            message TEXT NOT NULL,
            link_path VARCHAR(255) NULL,
            is_read BOOLEAN NOT NULL DEFAULT FALSE,
            read_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_company_alert_key (company_id, alert_key),
            INDEX idx_notif_company_read (company_id, is_read, created_at),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
    """)

    op.execute("""
        INSERT IGNORE INTO permissions (code, module) VALUES
        ('reports:view', 'REPORTS'),
        ('imports:manage', 'REPORTS')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 2, id FROM permissions WHERE code IN ('reports:view', 'imports:manage')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 3, id FROM permissions WHERE code IN ('reports:view', 'imports:manage')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 5, id FROM permissions WHERE code = 'reports:view'
    """)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS notifications")
    op.execute("DROP TABLE IF EXISTS import_jobs")
