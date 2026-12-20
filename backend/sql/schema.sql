CREATE DATABASE IF NOT EXISTS buildledger CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE buildledger;

-- 1. TENANTS (Construction Companies)
CREATE TABLE IF NOT EXISTS companies (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    slug VARCHAR(100) NOT NULL UNIQUE,
    gstin VARCHAR(20) NULL,
    currency_code CHAR(3) DEFAULT 'INR',
    plan_tier ENUM('STARTER', 'GROWTH', 'ENTERPRISE') DEFAULT 'STARTER',
    max_sites INT NOT NULL DEFAULT 3,
    max_users INT NOT NULL DEFAULT 10,
    subscription_expires_at DATE NULL,
    notes TEXT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. RBAC TABLES (Data-Driven Permissions)
CREATE TABLE IF NOT EXISTS roles (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    company_id BIGINT UNSIGNED NULL,
    name VARCHAR(60) NOT NULL,
    description VARCHAR(255) NULL,
    UNIQUE KEY uq_company_role (company_id, name),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS permissions (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(80) NOT NULL UNIQUE,
    module VARCHAR(50) NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
    role_id BIGINT UNSIGNED NOT NULL,
    permission_id BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (role_id, permission_id),
    FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
    FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
);

-- 3. USERS
CREATE TABLE IF NOT EXISTS users (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    company_id BIGINT UNSIGNED NOT NULL,
    role_id BIGINT UNSIGNED NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_users_company (company_id),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
    FOREIGN KEY (role_id) REFERENCES roles(id)
);

-- 4. CONSTRUCTION SITES
CREATE TABLE IF NOT EXISTS sites (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    company_id BIGINT UNSIGNED NOT NULL,
    site_code VARCHAR(40) NOT NULL,
    name VARCHAR(150) NOT NULL,
    location VARCHAR(255) NULL,
    budget_amount DECIMAL(15, 2) DEFAULT 0.00,
    status ENUM('PLANNING', 'ACTIVE', 'ON_HOLD', 'COMPLETED') DEFAULT 'ACTIVE',
    start_date DATE NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_company_site_code (company_id, site_code),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_site_assignments (
    user_id BIGINT UNSIGNED NOT NULL,
    site_id BIGINT UNSIGNED NOT NULL,
    PRIMARY KEY (user_id, site_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (site_id) REFERENCES sites(id) ON DELETE CASCADE
);

-- 4B. BOQ / COST CODES PER SITE (Milestone 2)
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
);

-- 4C. PROJECT MILESTONES / PHASES PER SITE (Milestone 2)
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
);

-- 5. PARTIES (Subcontractors, Material Vendors, Clients, Staff)
CREATE TABLE IF NOT EXISTS parties (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    company_id BIGINT UNSIGNED NOT NULL,
    name VARCHAR(150) NOT NULL,
    party_type ENUM('SUBCONTRACTOR', 'VENDOR', 'CLIENT', 'STAFF') NOT NULL,
    trade_category VARCHAR(80) NULL,
    phone VARCHAR(20) NULL,
    gstin VARCHAR(20) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_parties_company_type (company_id, party_type),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

-- 6. UNIFIED LEDGER
CREATE TABLE IF NOT EXISTS ledger_entries (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    company_id BIGINT UNSIGNED NOT NULL,
    site_id BIGINT UNSIGNED NOT NULL,
    party_id BIGINT UNSIGNED NULL,
    boq_item_id BIGINT UNSIGNED NULL,
    txn_date DATE NOT NULL,
    entry_type ENUM('RECEIPT', 'PAYMENT') NOT NULL,
    amount DECIMAL(15, 2) NOT NULL CHECK (amount > 0),
    payment_mode ENUM('NEFT', 'RTGS', 'UPI', 'CASH', 'CHEQUE', 'IMPS') NOT NULL,
    ref_no VARCHAR(100) NULL,
    particulars VARCHAR(255) NOT NULL,
    remarks TEXT NULL,
    bill_attachment_url VARCHAR(500) NULL,
    approval_status ENUM('PENDING', 'APPROVED', 'REJECTED') DEFAULT 'PENDING',
    created_by BIGINT UNSIGNED NOT NULL,
    approved_by BIGINT UNSIGNED NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_ledger_tenant_date (company_id, txn_date),
    INDEX idx_ledger_tenant_site (company_id, site_id, approval_status),
    INDEX idx_ledger_tenant_party (company_id, party_id),
    INDEX idx_ledger_tenant_boq (company_id, boq_item_id),
    FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
    FOREIGN KEY (site_id) REFERENCES sites(id),
    FOREIGN KEY (party_id) REFERENCES parties(id),
    FOREIGN KEY (boq_item_id) REFERENCES boq_items(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users(id),
    FOREIGN KEY (approved_by) REFERENCES users(id)
);

-- 6B. INVOICES: VENDOR BILLS (PAYABLE) & CLIENT RA BILLS (RECEIVABLE) (Milestone 3)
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
);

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
);

-- 6C. MATERIAL PROCUREMENT & SITE INVENTORY (Milestone 4)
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
);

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
);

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
);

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
);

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
);

-- 6D. LABOR ATTENDANCE (NMR), PAYROLL & SUBCONTRACTOR MEASUREMENT BOOK (Milestone 5)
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
);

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
);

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
);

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
);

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
);

-- 6E. SITE OPERATIONS: DPR, DRAWINGS VAULT, SNAGS, PETTY CASH & EQUIPMENT (Milestone 6)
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
);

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
);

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
);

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
);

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
);

-- 7. AUDIT LOGS
CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    company_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    action VARCHAR(80) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id BIGINT UNSIGNED NOT NULL,
    payload JSON NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_audit_company (company_id, created_at)
);

-- 8. BULK IMPORT JOBS & NOTIFICATIONS / ALERTS (Milestone 7)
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
);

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
);
