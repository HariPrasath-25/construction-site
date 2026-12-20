"""Add invoices, invoice_payments, and invoice RBAC permissions

Revision ID: 0003_invoicing_gst_tds
Revises: 0002_boq_and_milestones
Create Date: 2026-12-20
"""
from typing import Sequence, Union
from alembic import op

revision: str = "0003_invoicing_gst_tds"
down_revision: Union[str, None] = "0002_boq_and_milestones"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS invoices (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            party_id BIGINT UNSIGNED NOT NULL,
            boq_item_id BIGINT UNSIGNED NULL,
            invoice_type ENUM('PAYABLE', 'RECEIVABLE') NOT NULL,
            invoice_no VARCHAR(80) NOT NULL,
            invoice_date DATE NOT NULL,
            due_date DATE NULL,
            subtotal DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            gst_rate DECIMAL(5, 2) NOT NULL DEFAULT 18.00,
            gst_type ENUM('INTRA_STATE', 'INTER_STATE', 'EXEMPT') DEFAULT 'INTRA_STATE',
            cgst_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            sgst_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            igst_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            tds_rate DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
            tds_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            retention_pct DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
            retention_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            gross_total DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            net_payable DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            paid_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            status ENUM('UNPAID', 'PARTIAL', 'PAID', 'CANCELLED') DEFAULT 'UNPAID',
            bill_attachment_url VARCHAR(500) NULL,
            notes TEXT NULL,
            created_by BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_company_invoice (company_id, invoice_type, invoice_no),
            INDEX idx_invoices_company_type_status (company_id, invoice_type, status),
            INDEX idx_invoices_company_party (company_id, party_id),
            INDEX idx_invoices_company_site (company_id, site_id),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id),
            FOREIGN KEY (party_id) REFERENCES parties(id),
            FOREIGN KEY (boq_item_id) REFERENCES boq_items(id) ON DELETE SET NULL,
            FOREIGN KEY (created_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS invoice_payments (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            invoice_id BIGINT UNSIGNED NOT NULL,
            ledger_entry_id BIGINT UNSIGNED NOT NULL,
            allocated_amount DECIMAL(15, 2) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_inv_pay_invoice (invoice_id),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE,
            FOREIGN KEY (ledger_entry_id) REFERENCES ledger_entries(id) ON DELETE CASCADE
        )
    """)

    op.execute("""
        INSERT IGNORE INTO permissions (code, module) VALUES
        ('invoice:view', 'INVOICES'),
        ('invoice:manage', 'INVOICES')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 2, id FROM permissions WHERE code IN ('invoice:view', 'invoice:manage')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 3, id FROM permissions WHERE code IN ('invoice:view', 'invoice:manage')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 5, id FROM permissions WHERE code = 'invoice:view'
    """)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS invoice_payments")
    op.execute("DROP TABLE IF EXISTS invoices")
