# BuildLedger — Multi-Tenant Construction Financial & Site Operations SaaS

A full-stack multi-tenant SaaS application built with **React (Vite + TypeScript + Tailwind CSS + Recharts)**, **Python FastAPI**, and **MySQL 8**, featuring data-driven **RBAC**, **Maker-Checker** ledger approvals, **BOQ & Project Milestones**, **Invoicing with GST/TDS/Retention & AR/AP Aging**, **Material Procurement & Site Inventory**, **Labor Attendance (NMR), Payroll & Subcontractor Measurement Books**, **Daily Progress Reports (DPR), Drawings Vault, Snags, Petty Cash & Equipment Logs**, and immutable **Audit Logs**.

## What's Included (Milestones 1–6)
- **Site Operations & Field Logs (`/site-ops`)**: Daily Progress Reports (weather, workforce, hindrances, progress photos), Drawings Vault with revision & GFC/Superseded status control (PDF/Image/DWG/DXF), Quality & Safety Snag/Punch Lists, Site Petty Cash Wallets with live cash-in-hand balance, and Plant/Machinery Runtime & Fuel Logs.
- **Labor Attendance (NMR), Payroll & Subcontractor MB (`/labor`)**: Worker Roster, Daily Nominal Muster Roll, automated Wage Sheets with one-click Cashbook payouts, Subcontractor Work Orders, and Measurement Book billing.
- **Material Procurement & Site Inventory (`/procurement`)**: Material Catalog, Site Indents, Purchase Orders, GRN gate entries, Site Consumption Issues, Inter-Site Stock Transfers, and Low-Stock Alerts.
- **Invoices, GST/TDS & AR/AP (`/invoices`, `/parties/:partyId/statement`)**: Vendor Bills & Client RA Invoices with GST/TDS/Retention, aging buckets, one-click Cashbook settlement, and CSV Party Statements.
- **Construction Sites, BOQ & Milestones (`/sites`, `/sites/:siteId`)** + **Cashbook & Approvals (`/ledger`)** + **Team & RBAC (`/team`)** + **Audit Logs (`/audit`)**.

## Upgrading an Existing Database to Milestone 6
Run Alembic from `backend/` to apply migration `0006_site_ops_dpr_assets`:

```bash
cd backend
alembic upgrade head
```

Or on a fresh MySQL instance, load `backend/sql/schema.sql` and `backend/sql/seed.sql`.

### Milestone 7 — Executive Report Center, Bulk Excel/CSV Importer & Alerts Center (`v1.7.0`)
- **Database Migration**: `alembic upgrade head` applies `0007_reports_imports_alerts` (`import_jobs`, `notifications`, plus `reports:view` and `imports:manage` RBAC permissions).
- **Executive Report Center (`/reports`)**: Live in-browser previews and one-click **PDF**, **Excel (.xlsx)**, and **CSV** exports for Site P&L, BOQ Variance, GST & TDS Tax Register, Outstanding AR/AP Aging, Site Material Stock Valuation, and Labor Payroll Summary.
- **Bulk Excel/CSV Importer (`/imports`)**: Downloadable `.xlsx`/`.csv` sample templates, dry-run row validation, and batch import for Parties, BOQ Items, Cashbook Ledger, Workers, and Material Catalogs with full import job history.
- **Alerts & Notifications Center (`/alerts`)**: Automated operational alert scanner (BOQ overruns, low stock, overdue invoices, pending approvals, high/critical snags, delayed milestones) with sidebar unread badge, category filters, mark-read, and deep links.

### Milestone 8 — Platform Super Admin Control Plane & Mobile PWA Polish (`v1.8.0`)
- **Database Migration**: `alembic upgrade head` applies `0008_platform_super_admin` (`companies.max_sites`, `companies.max_users`, `companies.subscription_expires_at`, `companies.notes`, `users.is_platform_super_admin`, `PLATFORM_SUPER_ADMIN` role, and `platform:manage` permission).
- **Platform Control Plane (`/platform`)**: Cross-tenant SaaS KPIs, onboard new construction companies with initial admin credentials, update subscription tiers (`STARTER` / `GROWTH` / `ENTERPRISE`) and site/user quotas (enforced on site & team creation), suspend/activate tenants, and one-click **Switch Workspace** into any tenant.
- **Mobile PWA Polish**: Installable Progressive Web App (`manifest.webmanifest`, vector `icon.svg`, network-first `sw.js` service worker), in-app **Install Mobile App** prompt, offline connectivity banner, and a field-engineer **Mobile Bottom Quick-Nav Bar** (Home, DPR, Cashbook, Stock, Alerts).

### Architecture Refactoring (`v2.0.0`)
- **Centralized Multi-Tenant Core (`app/core/tenancy.py`)**: Deduplicated site-scoping, RBAC checks (including `is_super_admin` propagation), and allowlisted sequential document numbering across all domain routers.
- **Decoupled Service Layer (`app/services/`)**: Extracted `export_service.py` (CSV/XLSX/PDF), `import_service.py` (spreadsheet parsing & template generation), and `alert_engine.py` (6-domain operational scanner) out of HTTP routers.
- **Production Observability & Hardening**: Added `RequestContextMiddleware` (`X-Request-ID` + structured request latency logs), centralized global exception handlers (`app/core/exceptions.py`), Pydantic v2 `SettingsConfigDict`, hardened SQLAlchemy connection pooling, safe password verification, and filename sanitization.
- **Frontend Architecture**: Added route-level `React.lazy()` code splitting + `<ErrorBoundary>`, declarative `config/navigation.ts`, `hooks/usePwaStatus.ts`, and shared `utils/format.ts` & `utils/download.ts`.
- **Unit Tests**: Added `backend/tests/test_core_refactoring.py` (`python -m unittest discover -s tests`).
