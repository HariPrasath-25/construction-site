"""Unit tests for BuildLedger core tenancy, security, import, and export services."""
import unittest
from datetime import date
from decimal import Decimal
from fastapi import HTTPException

from app.core.security import hash_password, verify_password
from app.core.tenancy import build_site_scope_clause, can_view_all_sites
from app.deps.auth import TenantUser
from app.services.export_service import build_csv_bytes
from app.services.import_service import (
    build_template_csv,
    parse_decimal,
    parse_flexible_date,
    read_uploaded_spreadsheet,
)


class TestSecurity(unittest.TestCase):
    def test_password_roundtrip_and_malformed_hash(self):
        hashed = hash_password("StrongPass#2026")
        self.assertTrue(verify_password("StrongPass#2026", hashed))
        self.assertFalse(verify_password("wrong", hashed))
        self.assertFalse(verify_password("any", "not-a-valid-bcrypt-hash"))


class TestTenancyScoping(unittest.TestCase):
    def test_super_admin_and_wildcard_can_view_all(self):
        sa = TenantUser(1, 1, "COMPANY_ADMIN", set(), [], is_super_admin=True)
        self.assertTrue(can_view_all_sites(sa))
        params = {}
        self.assertEqual(build_site_scope_clause(sa, "l", None, params), "")

    def test_restricted_user_with_no_sites_returns_none(self):
        eng = TenantUser(2, 1, "SITE_ENGINEER", {"ledger:view"}, [], is_super_admin=False)
        self.assertFalse(can_view_all_sites(eng))
        self.assertIsNone(build_site_scope_clause(eng, "l", None, {}))

    def test_restricted_user_in_clause_and_forbidden_site(self):
        eng = TenantUser(2, 1, "SITE_ENGINEER", {"ledger:view"}, [10, 20], is_super_admin=False)
        params = {}
        clause = build_site_scope_clause(eng, "l", None, params)
        self.assertEqual(clause, "AND l.site_id IN (:sid_0, :sid_1)")
        self.assertEqual(params, {"sid_0": 10, "sid_1": 20})

        with self.assertRaises(HTTPException) as ctx:
            build_site_scope_clause(eng, "l", 99, {})
        self.assertEqual(ctx.exception.status_code, 403)


class TestImportAndExportServices(unittest.TestCase):
    def test_parse_decimal_and_dates(self):
        self.assertEqual(parse_decimal("₹1,25,000.50", "amount"), Decimal("125000.50"))
        self.assertEqual(parse_flexible_date("20-12-2026", "txn_date"), date(2026, 12, 20))
        self.assertEqual(parse_flexible_date("2026-12-20", "txn_date"), date(2026, 12, 20))
        with self.assertRaises(ValueError):
            parse_decimal("-5", "amount")
        with self.assertRaises(ValueError):
            parse_flexible_date("invalid-date", "txn_date")

    def test_csv_template_and_spreadsheet_roundtrip(self):
        csv_text = build_template_csv(["Name", "Amount"], ["Sri Steels", "45000"])
        rows = read_uploaded_spreadsheet("parties.csv", csv_text.encode("utf-8"))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["name"], "Sri Steels")
        self.assertEqual(rows[0]["amount"], "45000")

    def test_csv_export_bytes(self):
        out = build_csv_bytes(["site_code", "net_cashflow"], [{"site_code": "S-01", "net_cashflow": 50000}])
        decoded = out.decode("utf-8")
        self.assertIn("Site Code,Net Cashflow", decoded)
        self.assertIn("S-01,50000", decoded)


if __name__ == "__main__":
    unittest.main()
