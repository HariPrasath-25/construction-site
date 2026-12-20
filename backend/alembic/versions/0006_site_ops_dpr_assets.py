"""Add DPR, site_drawings, snag_items, petty_cash_txns, equipment_logs, and site_ops permissions

Revision ID: 0006_site_ops_dpr_assets
Revises: 0005_labor_payroll_mb
Create Date: 2026-12-20
"""
from typing import Sequence, Union
from alembic import op

revision: str = "0006_site_ops_dpr_assets"
down_revision: Union[str, None] = "0005_labor_payroll_mb"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS daily_progress_reports (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            report_date DATE NOT NULL,
            weather ENUM('SUNNY', 'CLOUDY', 'RAINY', 'STORM') DEFAULT 'SUNNY',
            workforce_count INT NOT NULL DEFAULT 0,
            work_completed TEXT NOT NULL,
            materials_used TEXT NULL,
            hindrances TEXT NULL,
            next_day_plan TEXT NULL,
            photo_url VARCHAR(500) NULL,
            submitted_by BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_site_dpr_date (company_id, site_id, report_date),
            INDEX idx_dpr_company_site (company_id, site_id, report_date),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (submitted_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS site_drawings (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            drawing_no VARCHAR(60) NOT NULL,
            title VARCHAR(180) NOT NULL,
            discipline ENUM('ARCHITECTURAL', 'STRUCTURAL', 'MEP', 'ELECTRICAL', 'PLUMBING', 'APPROVALS', 'OTHER') DEFAULT 'STRUCTURAL',
            revision VARCHAR(20) NOT NULL DEFAULT 'R0',
            status ENUM('GFC', 'FOR_REVIEW', 'SUPERSEDED', 'AS_BUILT') DEFAULT 'GFC',
            file_url VARCHAR(500) NOT NULL,
            notes TEXT NULL,
            uploaded_by BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_site_drawing_rev (company_id, site_id, drawing_no, revision),
            INDEX idx_drawings_company_site (company_id, site_id),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (uploaded_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS snag_items (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            snag_no VARCHAR(60) NOT NULL,
            title VARCHAR(180) NOT NULL,
            location_area VARCHAR(120) NULL,
            category ENUM('QUALITY', 'SAFETY', 'FINISHING', 'MEP', 'STRUCTURAL') DEFAULT 'QUALITY',
            severity ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL') DEFAULT 'MEDIUM',
            status ENUM('OPEN', 'IN_PROGRESS', 'RESOLVED', 'VERIFIED') DEFAULT 'OPEN',
            assigned_to_party_id BIGINT UNSIGNED NULL,
            due_date DATE NULL,
            photo_url VARCHAR(500) NULL,
            resolution_notes TEXT NULL,
            reported_by BIGINT UNSIGNED NOT NULL,
            resolved_at TIMESTAMP NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_company_snag_no (company_id, snag_no),
            INDEX idx_snags_company_site_status (company_id, site_id, status),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (assigned_to_party_id) REFERENCES parties(id) ON DELETE SET NULL,
            FOREIGN KEY (reported_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS petty_cash_txns (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            custodian_user_id BIGINT UNSIGNED NOT NULL,
            txn_date DATE NOT NULL,
            txn_type ENUM('TOPUP', 'EXPENSE') NOT NULL,
            amount DECIMAL(15, 2) NOT NULL CHECK (amount > 0),
            category VARCHAR(80) NULL,
            description VARCHAR(255) NOT NULL,
            receipt_url VARCHAR(500) NULL,
            created_by BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_petty_company_site (company_id, site_id, txn_date),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (custodian_user_id) REFERENCES users(id),
            FOREIGN KEY (created_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS equipment_logs (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            equipment_name VARCHAR(150) NOT NULL,
            equipment_type VARCHAR(80) NOT NULL,
            ownership ENUM('OWNED', 'RENTED') DEFAULT 'RENTED',
            vendor_id BIGINT UNSIGNED NULL,
            log_date DATE NOT NULL,
            hours_used DECIMAL(6, 2) NOT NULL DEFAULT 0.00,
            fuel_liters DECIMAL(8, 2) NOT NULL DEFAULT 0.00,
            rental_cost DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            operator_name VARCHAR(120) NULL,
            notes VARCHAR(255) NULL,
            logged_by BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_equip_company_site (company_id, site_id, log_date),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (vendor_id) REFERENCES parties(id) ON DELETE SET NULL,
            FOREIGN KEY (logged_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        INSERT IGNORE INTO permissions (code, module) VALUES
        ('site_ops:view', 'SITE_OPS'),
        ('site_ops:log', 'SITE_OPS'),
        ('site_ops:manage', 'SITE_OPS')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 2, id FROM permissions WHERE code IN ('site_ops:view', 'site_ops:manage')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 3, id FROM permissions WHERE code IN ('site_ops:view', 'site_ops:log', 'site_ops:manage')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 4, id FROM permissions WHERE code IN ('site_ops:view', 'site_ops:log')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 5, id FROM permissions WHERE code = 'site_ops:view'
    """)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS equipment_logs")
    op.execute("DROP TABLE IF EXISTS petty_cash_txns")
    op.execute("DROP TABLE IF EXISTS snag_items")
    op.execute("DROP TABLE IF EXISTS site_drawings")
    op.execute("DROP TABLE IF EXISTS daily_progress_reports")
