from sqlalchemy import Column, BigInteger, Integer, SmallInteger, String, Boolean, Enum, DECIMAL, Date, Text, TIMESTAMP, ForeignKey
from sqlalchemy.sql import func
from app.core.database import Base


class Company(Base):
    __tablename__ = "companies"
    id = Column(BigInteger, primary_key=True, autoincrement=True)
    name = Column(String(150), nullable=False)
    slug = Column(String(100), nullable=False, unique=True)
    gstin = Column(String(20), nullable=True)
    currency_code = Column(String(3), default="INR")
    plan_tier = Column(Enum("STARTER", "GROWTH", "ENTERPRISE"), default="STARTER")
    is_active = Column(Boolean, default=True)
    created_at = Column(TIMESTAMP, server_default=func.now())


class Role(Base):
    __tablename__ = "roles"
    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_id = Column(BigInteger, ForeignKey("companies.id", ondelete="CASCADE"), nullable=True)
    name = Column(String(60), nullable=False)
    description = Column(String(255), nullable=True)


class User(Base):
    __tablename__ = "users"
    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_id = Column(BigInteger, ForeignKey("companies.id", ondelete="CASCADE"), nullable=False)
    role_id = Column(BigInteger, ForeignKey("roles.id"), nullable=False)
    full_name = Column(String(120), nullable=False)
    email = Column(String(150), nullable=False, unique=True)
    password_hash = Column(String(255), nullable=False)
    is_active = Column(Boolean, default=True)
    created_at = Column(TIMESTAMP, server_default=func.now())


class Site(Base):
    __tablename__ = "sites"
    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_id = Column(BigInteger, ForeignKey("companies.id", ondelete="CASCADE"), nullable=False)
    site_code = Column(String(40), nullable=False)
    name = Column(String(150), nullable=False)
    location = Column(String(255), nullable=True)
    budget_amount = Column(DECIMAL(15, 2), default=0.00)
    status = Column(Enum("PLANNING", "ACTIVE", "ON_HOLD", "COMPLETED"), default="ACTIVE")
    start_date = Column(Date, nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now())


class BOQItem(Base):
    __tablename__ = "boq_items"
    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_id = Column(BigInteger, ForeignKey("companies.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(BigInteger, ForeignKey("sites.id", ondelete="CASCADE"), nullable=False)
    item_code = Column(String(40), nullable=False)
    category = Column(String(80), nullable=False)
    description = Column(String(255), nullable=False)
    unit = Column(String(20), nullable=False, default="LS")
    planned_qty = Column(DECIMAL(14, 3), nullable=False, default=1.000)
    unit_rate = Column(DECIMAL(15, 2), nullable=False, default=0.00)
    budget_amount = Column(DECIMAL(15, 2), nullable=False, default=0.00)
    created_at = Column(TIMESTAMP, server_default=func.now())


class SiteMilestone(Base):
    __tablename__ = "site_milestones"
    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_id = Column(BigInteger, ForeignKey("companies.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(BigInteger, ForeignKey("sites.id", ondelete="CASCADE"), nullable=False)
    title = Column(String(150), nullable=False)
    phase_order = Column(Integer, nullable=False, default=1)
    planned_start = Column(Date, nullable=True)
    planned_end = Column(Date, nullable=True)
    actual_end = Column(Date, nullable=True)
    progress_pct = Column(SmallInteger, nullable=False, default=0)
    status = Column(Enum("NOT_STARTED", "IN_PROGRESS", "DELAYED", "COMPLETED"), default="NOT_STARTED")
    notes = Column(Text, nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now())


class Party(Base):
    __tablename__ = "parties"
    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_id = Column(BigInteger, ForeignKey("companies.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(150), nullable=False)
    party_type = Column(Enum("SUBCONTRACTOR", "VENDOR", "CLIENT", "STAFF"), nullable=False)
    trade_category = Column(String(80), nullable=True)
    phone = Column(String(20), nullable=True)
    gstin = Column(String(20), nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now())


class LedgerEntry(Base):
    __tablename__ = "ledger_entries"
    id = Column(BigInteger, primary_key=True, autoincrement=True)
    company_id = Column(BigInteger, ForeignKey("companies.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(BigInteger, ForeignKey("sites.id"), nullable=False)
    party_id = Column(BigInteger, ForeignKey("parties.id"), nullable=True)
    boq_item_id = Column(BigInteger, ForeignKey("boq_items.id", ondelete="SET NULL"), nullable=True)
    txn_date = Column(Date, nullable=False)
    entry_type = Column(Enum("RECEIPT", "PAYMENT"), nullable=False)
    amount = Column(DECIMAL(15, 2), nullable=False)
    payment_mode = Column(Enum("NEFT", "RTGS", "UPI", "CASH", "CHEQUE", "IMPS"), nullable=False)
    ref_no = Column(String(100), nullable=True)
    particulars = Column(String(255), nullable=False)
    remarks = Column(Text, nullable=True)
    bill_attachment_url = Column(String(500), nullable=True)
    approval_status = Column(Enum("PENDING", "APPROVED", "REJECTED"), default="PENDING")
    created_by = Column(BigInteger, ForeignKey("users.id"), nullable=False)
    approved_by = Column(BigInteger, ForeignKey("users.id"), nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now())
