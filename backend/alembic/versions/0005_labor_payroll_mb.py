"""Add workers, daily_attendance, wage_sheets, work_orders, measurement_entries, and labor RBAC permissions

Revision ID: 0005_labor_payroll_mb
Revises: 0004_procurement_inventory
Create Date: 2026-12-20
"""
from typing import Sequence, Union
from alembic import op

revision: str = "0005_labor_payroll_mb"
down_revision: Union[str, None] = "0004_procurement_inventory"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS workers (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NULL,
            worker_code VARCHAR(40) NOT NULL,
            full_name VARCHAR(120) NOT NULL,
            trade VARCHAR(80) NOT NULL,
            phone VARCHAR(20) NULL,
            daily_wage DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            overtime_hourly_rate DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            is_active BOOLEAN DEFAULT TRUE,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_company_worker_code (company_id, worker_code),
            INDEX idx_workers_company_site (company_id, site_id, is_active),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE SET NULL
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS daily_attendance (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            worker_id BIGINT UNSIGNED NOT NULL,
            boq_item_id BIGINT UNSIGNED NULL,
            work_date DATE NOT NULL,
            status ENUM('PRESENT', 'HALF_DAY', 'ABSENT') DEFAULT 'PRESENT',
            overtime_hours DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
            wage_earned DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            advance_paid DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
            notes VARCHAR(255) NULL,
            marked_by BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_worker_work_date (company_id, worker_id, work_date),
            INDEX idx_att_company_site_date (company_id, site_id, work_date),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (worker_id) REFERENCES workers(id) ON DELETE CASCADE,
            FOREIGN KEY (boq_item_id) REFERENCES boq_items(id) ON DELETE SET NULL,
            FOREIGN KEY (marked_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS wage_sheets (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            sheet_no VARCHAR(60) NOT NULL,
            period_start DATE NOT NULL,
            period_end DATE NOT NULL,
            total_workers INT NOT NULL DEFAULT 0,
            total_man_days DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
            gross_wages DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            total_advances DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            net_payable DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            status ENUM('DRAFT', 'APPROVED', 'PAID') DEFAULT 'DRAFT',
            ledger_entry_id BIGINT UNSIGNED NULL,
            notes TEXT NULL,
            created_by BIGINT UNSIGNED NOT NULL,
            approved_by BIGINT UNSIGNED NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_company_wage_sheet (company_id, sheet_no),
            INDEX idx_wage_company_site (company_id, site_id),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (ledger_entry_id) REFERENCES ledger_entries(id) ON DELETE SET NULL,
            FOREIGN KEY (created_by) REFERENCES users(id),
            FOREIGN KEY (approved_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS work_orders (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            subcontractor_id BIGINT UNSIGNED NOT NULL,
            boq_item_id BIGINT UNSIGNED NULL,
            wo_no VARCHAR(60) NOT NULL,
            title VARCHAR(180) NOT NULL,
            trade VARCHAR(80) NOT NULL,
            unit VARCHAR(20) NOT NULL DEFAULT 'SqFt',
            contract_qty DECIMAL(14, 3) NOT NULL DEFAULT 1.000,
            unit_rate DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            contract_value DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            retention_pct DECIMAL(5, 2) NOT NULL DEFAULT 5.00,
            start_date DATE NULL,
            end_date DATE NULL,
            status ENUM('ACTIVE', 'COMPLETED', 'TERMINATED') DEFAULT 'ACTIVE',
            notes TEXT NULL,
            created_by BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_company_wo_no (company_id, wo_no),
            INDEX idx_wo_company_site (company_id, site_id),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (subcontractor_id) REFERENCES parties(id),
            FOREIGN KEY (boq_item_id) REFERENCES boq_items(id) ON DELETE SET NULL,
            FOREIGN KEY (created_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS measurement_entries (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            work_order_id BIGINT UNSIGNED NOT NULL,
            mb_no VARCHAR(60) NOT NULL,
            entry_date DATE NOT NULL,
            description VARCHAR(255) NOT NULL,
            length_val DECIMAL(12, 3) NULL,
            width_val DECIMAL(12, 3) NULL,
            height_val DECIMAL(12, 3) NULL,
            measured_qty DECIMAL(14, 3) NOT NULL,
            unit_rate DECIMAL(15, 2) NOT NULL,
            gross_amount DECIMAL(15, 2) NOT NULL,
            retention_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            net_certified_amount DECIMAL(15, 2) NOT NULL,
            status ENUM('RECORDED', 'CERTIFIED', 'BILLED') DEFAULT 'RECORDED',
            invoice_id BIGINT UNSIGNED NULL,
            recorded_by BIGINT UNSIGNED NOT NULL,
            certified_by BIGINT UNSIGNED NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_company_mb_no (company_id, mb_no),
            INDEX idx_mb_company_wo (company_id, work_order_id),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (work_order_id) REFERENCES work_orders(id) ON DELETE CASCADE,
            FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE SET NULL,
            FOREIGN KEY (recorded_by) REFERENCES users(id),
            FOREIGN KEY (certified_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        INSERT IGNORE INTO permissions (code, module) VALUES
        ('labor:view', 'LABOR'),
        ('labor:attendance', 'LABOR'),
        ('labor:manage', 'LABOR')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 2, id FROM permissions WHERE code IN ('labor:view', 'labor:manage')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 3, id FROM permissions WHERE code IN ('labor:view', 'labor:attendance', 'labor:manage')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 4, id FROM permissions WHERE code IN ('labor:view', 'labor:attendance')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 5, id FROM permissions WHERE code = 'labor:view'
    """)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS measurement_entries")
    op.execute("DROP TABLE IF EXISTS work_orders")
    op.execute("DROP TABLE IF EXISTS wage_sheets")
    op.execute("DROP TABLE IF EXISTS daily_attendance")
    op.execute("DROP TABLE IF EXISTS workers")
