"""Add material catalog, indents, purchase orders, GRNs, site stock ledger, and inventory permissions

Revision ID: 0004_procurement_inventory
Revises: 0003_invoicing_gst_tds
Create Date: 2026-12-20
"""
from typing import Sequence, Union
from alembic import op

revision: str = "0004_procurement_inventory"
down_revision: Union[str, None] = "0003_invoicing_gst_tds"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS material_catalog (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            material_code VARCHAR(40) NOT NULL,
            name VARCHAR(150) NOT NULL,
            category VARCHAR(80) NOT NULL,
            unit VARCHAR(20) NOT NULL DEFAULT 'Nos',
            reorder_level DECIMAL(14, 3) NOT NULL DEFAULT 0.000,
            standard_rate DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_company_material_code (company_id, material_code),
            INDEX idx_material_company_cat (company_id, category),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS material_indents (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            material_id BIGINT UNSIGNED NOT NULL,
            boq_item_id BIGINT UNSIGNED NULL,
            indent_no VARCHAR(60) NOT NULL,
            requested_qty DECIMAL(14, 3) NOT NULL,
            required_by_date DATE NULL,
            priority ENUM('LOW', 'NORMAL', 'URGENT') DEFAULT 'NORMAL',
            status ENUM('PENDING', 'APPROVED', 'ORDERED', 'REJECTED') DEFAULT 'PENDING',
            notes TEXT NULL,
            requested_by BIGINT UNSIGNED NOT NULL,
            approved_by BIGINT UNSIGNED NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_company_indent_no (company_id, indent_no),
            INDEX idx_indents_company_site_status (company_id, site_id, status),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (material_id) REFERENCES material_catalog(id),
            FOREIGN KEY (boq_item_id) REFERENCES boq_items(id) ON DELETE SET NULL,
            FOREIGN KEY (requested_by) REFERENCES users(id),
            FOREIGN KEY (approved_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS purchase_orders (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            vendor_id BIGINT UNSIGNED NOT NULL,
            indent_id BIGINT UNSIGNED NULL,
            boq_item_id BIGINT UNSIGNED NULL,
            material_id BIGINT UNSIGNED NOT NULL,
            po_no VARCHAR(60) NOT NULL,
            po_date DATE NOT NULL,
            expected_delivery DATE NULL,
            ordered_qty DECIMAL(14, 3) NOT NULL,
            received_qty DECIMAL(14, 3) NOT NULL DEFAULT 0.000,
            unit_rate DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            gst_rate DECIMAL(5, 2) NOT NULL DEFAULT 18.00,
            subtotal DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            gst_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            total_amount DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
            status ENUM('DRAFT', 'ISSUED', 'PARTIAL', 'RECEIVED', 'CANCELLED') DEFAULT 'ISSUED',
            notes TEXT NULL,
            created_by BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_company_po_no (company_id, po_no),
            INDEX idx_po_company_site_status (company_id, site_id, status),
            INDEX idx_po_company_vendor (company_id, vendor_id),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (vendor_id) REFERENCES parties(id),
            FOREIGN KEY (indent_id) REFERENCES material_indents(id) ON DELETE SET NULL,
            FOREIGN KEY (boq_item_id) REFERENCES boq_items(id) ON DELETE SET NULL,
            FOREIGN KEY (material_id) REFERENCES material_catalog(id),
            FOREIGN KEY (created_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS grn_entries (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            po_id BIGINT UNSIGNED NOT NULL,
            material_id BIGINT UNSIGNED NOT NULL,
            grn_no VARCHAR(60) NOT NULL,
            received_date DATE NOT NULL,
            challan_no VARCHAR(80) NULL,
            vehicle_no VARCHAR(40) NULL,
            received_qty DECIMAL(14, 3) NOT NULL,
            rejected_qty DECIMAL(14, 3) NOT NULL DEFAULT 0.000,
            accepted_qty DECIMAL(14, 3) NOT NULL,
            remarks TEXT NULL,
            received_by BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY uq_company_grn_no (company_id, grn_no),
            INDEX idx_grn_company_site (company_id, site_id),
            INDEX idx_grn_po (po_id),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (po_id) REFERENCES purchase_orders(id) ON DELETE CASCADE,
            FOREIGN KEY (material_id) REFERENCES material_catalog(id),
            FOREIGN KEY (received_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS site_stock_ledger (
            id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
            company_id BIGINT UNSIGNED NOT NULL,
            site_id BIGINT UNSIGNED NOT NULL,
            material_id BIGINT UNSIGNED NOT NULL,
            boq_item_id BIGINT UNSIGNED NULL,
            txn_date DATE NOT NULL,
            txn_type ENUM('IN', 'OUT', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT') NOT NULL,
            qty_change DECIMAL(14, 3) NOT NULL,
            ref_type VARCHAR(40) NULL,
            ref_id BIGINT UNSIGNED NULL,
            notes VARCHAR(255) NULL,
            created_by BIGINT UNSIGNED NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_stock_company_site_mat (company_id, site_id, material_id),
            INDEX idx_stock_company_date (company_id, txn_date),
            FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
            FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE,
            FOREIGN KEY (material_id) REFERENCES material_catalog(id),
            FOREIGN KEY (boq_item_id) REFERENCES boq_items(id) ON DELETE SET NULL,
            FOREIGN KEY (created_by) REFERENCES users(id)
        )
    """)

    op.execute("""
        INSERT IGNORE INTO permissions (code, module) VALUES
        ('inventory:view', 'INVENTORY'),
        ('inventory:indent', 'INVENTORY'),
        ('inventory:manage', 'INVENTORY')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 2, id FROM permissions WHERE code IN ('inventory:view', 'inventory:manage')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 3, id FROM permissions WHERE code IN ('inventory:view', 'inventory:indent', 'inventory:manage')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 4, id FROM permissions WHERE code IN ('inventory:view', 'inventory:indent')
    """)
    op.execute("""
        INSERT IGNORE INTO role_permissions (role_id, permission_id)
        SELECT 5, id FROM permissions WHERE code = 'inventory:view'
    """)


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS site_stock_ledger")
    op.execute("DROP TABLE IF EXISTS grn_entries")
    op.execute("DROP TABLE IF EXISTS purchase_orders")
    op.execute("DROP TABLE IF EXISTS material_indents")
    op.execute("DROP TABLE IF EXISTS material_catalog")
