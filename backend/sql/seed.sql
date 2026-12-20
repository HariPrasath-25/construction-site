USE buildledger;

-- Global Permissions Catalog
INSERT IGNORE INTO permissions (code, module) VALUES
('*', 'SYSTEM'),
('dashboard:view', 'DASHBOARD'),
('site:view_all', 'SITES'),
('site:create', 'SITES'),
('site:update', 'SITES'),
('boq:manage', 'SITES'),
('milestone:manage', 'SITES'),
('party:view', 'PARTIES'),
('party:create', 'PARTIES'),
('ledger:view', 'LEDGER'),
('ledger:create', 'LEDGER'),
('ledger:create_receipt', 'LEDGER'),
('ledger:approve', 'LEDGER'),
('invoice:view', 'INVOICES'),
('invoice:manage', 'INVOICES'),
('inventory:view', 'INVENTORY'),
('inventory:indent', 'INVENTORY'),
('inventory:manage', 'INVENTORY'),
('labor:view', 'LABOR'),
('labor:attendance', 'LABOR'),
('labor:manage', 'LABOR'),
('site_ops:view', 'SITE_OPS'),
('site_ops:log', 'SITE_OPS'),
('site_ops:manage', 'SITE_OPS'),
('reports:view', 'REPORTS'),
('imports:manage', 'REPORTS'),
('user:manage', 'ADMIN'),
('audit:view', 'ADMIN'),
('platform:manage', 'PLATFORM');

-- System Template Roles (company_id IS NULL)
INSERT IGNORE INTO roles (id, company_id, name, description) VALUES
(1, NULL, 'COMPANY_ADMIN', 'Full access across company sites, ledgers, approvals, and team roles'),
(2, NULL, 'ACCOUNTANT', 'Full financial ledger access, receipts, payments, and payout approvals'),
(3, NULL, 'PROJECT_MANAGER', 'Manage assigned sites, view site budgets, and approve site expenses'),
(4, NULL, 'SITE_ENGINEER', 'Submit expense drafts for assigned sites (requires approval)'),
(5, NULL, 'VIEWER', 'Read-only access to assigned sites and statements'),
(6, NULL, 'PLATFORM_SUPER_ADMIN', 'Platform operator with cross-tenant onboarding, plan quotas, and workspace switching');

-- Map Permissions to Template Roles
-- COMPANY_ADMIN -> '*'
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 1, id FROM permissions WHERE code = '*';

-- ACCOUNTANT
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 2, id FROM permissions WHERE code IN (
    'dashboard:view', 'site:view_all', 'boq:manage', 'party:view', 'party:create',
    'ledger:view', 'ledger:create', 'ledger:create_receipt', 'ledger:approve',
    'invoice:view', 'invoice:manage',
    'inventory:view', 'inventory:manage',
    'labor:view', 'labor:manage',
    'site_ops:view', 'site_ops:manage',
    'reports:view', 'imports:manage',
    'audit:view'
);

-- PROJECT_MANAGER
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 3, id FROM permissions WHERE code IN (
    'dashboard:view', 'site:update', 'boq:manage', 'milestone:manage',
    'party:view', 'party:create',
    'ledger:view', 'ledger:create', 'ledger:approve',
    'invoice:view', 'invoice:manage',
    'inventory:view', 'inventory:indent', 'inventory:manage',
    'labor:view', 'labor:attendance', 'labor:manage',
    'site_ops:view', 'site_ops:log', 'site_ops:manage',
    'reports:view', 'imports:manage'
);

-- SITE_ENGINEER
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 4, id FROM permissions WHERE code IN (
    'dashboard:view', 'party:view', 'ledger:view', 'ledger:create',
    'inventory:view', 'inventory:indent',
    'labor:view', 'labor:attendance',
    'site_ops:view', 'site_ops:log'
);

-- VIEWER
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 5, id FROM permissions WHERE code IN (
    'dashboard:view', 'party:view', 'ledger:view', 'invoice:view', 'inventory:view', 'labor:view', 'site_ops:view', 'reports:view'
);

-- PLATFORM_SUPER_ADMIN
INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT 6, id FROM permissions WHERE code IN ('*', 'platform:manage');
