from datetime import date
from typing import Optional, List
from pydantic import BaseModel, Field


class CompanyRegisterRequest(BaseModel):
    company_name: str = Field(min_length=2, max_length=150)
    gstin: Optional[str] = Field(default=None, max_length=20)
    admin_name: str = Field(min_length=2, max_length=120)
    email: str
    password: str = Field(min_length=6)


class LoginRequest(BaseModel):
    email: str
    password: str


class SiteCreate(BaseModel):
    site_code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=2, max_length=150)
    location: Optional[str] = Field(default=None, max_length=255)
    budget_amount: float = Field(ge=0, default=0.0)
    status: str = Field(default="ACTIVE", pattern="^(PLANNING|ACTIVE|ON_HOLD|COMPLETED)$")
    start_date: Optional[date] = None


class SiteUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    location: Optional[str] = Field(default=None, max_length=255)
    budget_amount: Optional[float] = Field(default=None, ge=0)
    status: Optional[str] = Field(default=None, pattern="^(PLANNING|ACTIVE|ON_HOLD|COMPLETED)$")
    start_date: Optional[date] = None


class BOQItemCreate(BaseModel):
    item_code: str = Field(min_length=2, max_length=40)
    category: str = Field(min_length=2, max_length=80)
    description: str = Field(min_length=2, max_length=255)
    unit: str = Field(default="LS", min_length=1, max_length=20)
    planned_qty: float = Field(gt=0, default=1.0)
    unit_rate: float = Field(ge=0, default=0.0)
    budget_amount: Optional[float] = Field(default=None, ge=0)


class BOQItemUpdate(BaseModel):
    item_code: Optional[str] = Field(default=None, min_length=2, max_length=40)
    category: Optional[str] = Field(default=None, min_length=2, max_length=80)
    description: Optional[str] = Field(default=None, min_length=2, max_length=255)
    unit: Optional[str] = Field(default=None, min_length=1, max_length=20)
    planned_qty: Optional[float] = Field(default=None, gt=0)
    unit_rate: Optional[float] = Field(default=None, ge=0)
    budget_amount: Optional[float] = Field(default=None, ge=0)


class MilestoneCreate(BaseModel):
    title: str = Field(min_length=2, max_length=150)
    phase_order: int = Field(default=1, ge=1)
    planned_start: Optional[date] = None
    planned_end: Optional[date] = None
    actual_end: Optional[date] = None
    progress_pct: int = Field(default=0, ge=0, le=100)
    status: str = Field(default="NOT_STARTED", pattern="^(NOT_STARTED|IN_PROGRESS|DELAYED|COMPLETED)$")
    notes: Optional[str] = None


class MilestoneUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=150)
    phase_order: Optional[int] = Field(default=None, ge=1)
    planned_start: Optional[date] = None
    planned_end: Optional[date] = None
    actual_end: Optional[date] = None
    progress_pct: Optional[int] = Field(default=None, ge=0, le=100)
    status: Optional[str] = Field(default=None, pattern="^(NOT_STARTED|IN_PROGRESS|DELAYED|COMPLETED)$")
    notes: Optional[str] = None


class InvoiceCreate(BaseModel):
    site_id: int
    party_id: int
    boq_item_id: Optional[int] = None
    invoice_type: str = Field(pattern="^(PAYABLE|RECEIVABLE)$")
    invoice_no: str = Field(min_length=2, max_length=80)
    invoice_date: date
    due_date: Optional[date] = None
    subtotal: float = Field(gt=0)
    gst_rate: float = Field(ge=0, le=28, default=18.0)
    gst_type: str = Field(default="INTRA_STATE", pattern="^(INTRA_STATE|INTER_STATE|EXEMPT)$")
    tds_rate: float = Field(ge=0, le=20, default=0.0)
    retention_pct: float = Field(ge=0, le=25, default=0.0)
    bill_attachment_url: Optional[str] = Field(default=None, max_length=500)
    notes: Optional[str] = None


class InvoiceSettleRequest(BaseModel):
    amount: float = Field(gt=0)
    txn_date: date
    payment_mode: str = Field(pattern="^(NEFT|RTGS|UPI|CASH|CHEQUE|IMPS)$")
    ref_no: Optional[str] = Field(default=None, max_length=100)
    remarks: Optional[str] = None


# ---- Milestone 4: Procurement & Site Inventory ----
class MaterialCreate(BaseModel):
    material_code: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=2, max_length=150)
    category: str = Field(min_length=2, max_length=80)
    unit: str = Field(default="Nos", min_length=1, max_length=20)
    reorder_level: float = Field(ge=0, default=0.0)
    standard_rate: float = Field(ge=0, default=0.0)


class MaterialUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    category: Optional[str] = Field(default=None, min_length=2, max_length=80)
    unit: Optional[str] = Field(default=None, min_length=1, max_length=20)
    reorder_level: Optional[float] = Field(default=None, ge=0)
    standard_rate: Optional[float] = Field(default=None, ge=0)


class IndentCreate(BaseModel):
    site_id: int
    material_id: int
    boq_item_id: Optional[int] = None
    indent_no: Optional[str] = Field(default=None, max_length=60)
    requested_qty: float = Field(gt=0)
    required_by_date: Optional[date] = None
    priority: str = Field(default="NORMAL", pattern="^(LOW|NORMAL|URGENT)$")
    notes: Optional[str] = None


class PurchaseOrderCreate(BaseModel):
    site_id: int
    vendor_id: int
    indent_id: Optional[int] = None
    boq_item_id: Optional[int] = None
    material_id: int
    po_no: Optional[str] = Field(default=None, max_length=60)
    po_date: date
    expected_delivery: Optional[date] = None
    ordered_qty: float = Field(gt=0)
    unit_rate: float = Field(ge=0)
    gst_rate: float = Field(ge=0, le=28, default=18.0)
    notes: Optional[str] = None


class GRNCreate(BaseModel):
    po_id: int
    grn_no: Optional[str] = Field(default=None, max_length=60)
    received_date: date
    challan_no: Optional[str] = Field(default=None, max_length=80)
    vehicle_no: Optional[str] = Field(default=None, max_length=40)
    received_qty: float = Field(gt=0)
    rejected_qty: float = Field(ge=0, default=0.0)
    remarks: Optional[str] = None


class StockIssueRequest(BaseModel):
    site_id: int
    material_id: int
    boq_item_id: Optional[int] = None
    txn_date: date
    quantity: float = Field(gt=0)
    notes: Optional[str] = Field(default=None, max_length=255)


class StockTransferRequest(BaseModel):
    from_site_id: int
    to_site_id: int
    material_id: int
    txn_date: date
    quantity: float = Field(gt=0)
    notes: Optional[str] = Field(default=None, max_length=255)


# ---- Milestone 5: Labor Attendance (NMR), Payroll & Subcontractor MB ----
class WorkerCreate(BaseModel):
    site_id: Optional[int] = None
    worker_code: str = Field(min_length=2, max_length=40)
    full_name: str = Field(min_length=2, max_length=120)
    trade: str = Field(min_length=2, max_length=80)
    phone: Optional[str] = Field(default=None, max_length=20)
    daily_wage: float = Field(ge=0)
    overtime_hourly_rate: float = Field(ge=0, default=0.0)


class WorkerUpdate(BaseModel):
    site_id: Optional[int] = None
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    trade: Optional[str] = Field(default=None, min_length=2, max_length=80)
    phone: Optional[str] = Field(default=None, max_length=20)
    daily_wage: Optional[float] = Field(default=None, ge=0)
    overtime_hourly_rate: Optional[float] = Field(default=None, ge=0)
    is_active: Optional[bool] = None


class AttendanceItemInput(BaseModel):
    worker_id: int
    status: str = Field(pattern="^(PRESENT|HALF_DAY|ABSENT)$")
    overtime_hours: float = Field(ge=0, le=16, default=0.0)
    advance_paid: float = Field(ge=0, default=0.0)
    boq_item_id: Optional[int] = None
    notes: Optional[str] = Field(default=None, max_length=255)


class AttendanceBulkRequest(BaseModel):
    site_id: int
    work_date: date
    entries: List[AttendanceItemInput]


class WageSheetGenerateRequest(BaseModel):
    site_id: int
    period_start: date
    period_end: date
    notes: Optional[str] = None


class WageSheetPayRequest(BaseModel):
    txn_date: date
    payment_mode: str = Field(pattern="^(NEFT|RTGS|UPI|CASH|CHEQUE|IMPS)$")
    ref_no: Optional[str] = Field(default=None, max_length=100)
    remarks: Optional[str] = None


class WorkOrderCreate(BaseModel):
    site_id: int
    subcontractor_id: int
    boq_item_id: Optional[int] = None
    wo_no: Optional[str] = Field(default=None, max_length=60)
    title: str = Field(min_length=2, max_length=180)
    trade: str = Field(min_length=2, max_length=80)
    unit: str = Field(default="SqFt", min_length=1, max_length=20)
    contract_qty: float = Field(gt=0)
    unit_rate: float = Field(ge=0)
    retention_pct: float = Field(ge=0, le=25, default=5.0)
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    notes: Optional[str] = None


class MeasurementCreate(BaseModel):
    work_order_id: int
    mb_no: Optional[str] = Field(default=None, max_length=60)
    entry_date: date
    description: str = Field(min_length=2, max_length=255)
    length_val: Optional[float] = Field(default=None, gt=0)
    width_val: Optional[float] = Field(default=None, gt=0)
    height_val: Optional[float] = Field(default=None, gt=0)
    measured_qty: Optional[float] = Field(default=None, gt=0)


class MeasurementBillRequest(BaseModel):
    invoice_no: Optional[str] = Field(default=None, max_length=80)
    invoice_date: date
    due_date: Optional[date] = None
    gst_rate: float = Field(ge=0, le=28, default=18.0)
    gst_type: str = Field(default="INTRA_STATE", pattern="^(INTRA_STATE|INTER_STATE|EXEMPT)$")
    tds_rate: float = Field(ge=0, le=20, default=1.0)


# ---- Milestone 6: Site Operations (DPR, Drawings, Snags, Petty Cash, Equipment) ----
class DPRCreate(BaseModel):
    site_id: int
    report_date: date
    weather: str = Field(default="SUNNY", pattern="^(SUNNY|CLOUDY|RAINY|STORM)$")
    workforce_count: int = Field(ge=0, default=0)
    work_completed: str = Field(min_length=3)
    materials_used: Optional[str] = None
    hindrances: Optional[str] = None
    next_day_plan: Optional[str] = None
    photo_url: Optional[str] = Field(default=None, max_length=500)


class DrawingCreate(BaseModel):
    site_id: int
    drawing_no: str = Field(min_length=2, max_length=60)
    title: str = Field(min_length=2, max_length=180)
    discipline: str = Field(
        default="STRUCTURAL",
        pattern="^(ARCHITECTURAL|STRUCTURAL|MEP|ELECTRICAL|PLUMBING|APPROVALS|OTHER)$",
    )
    revision: str = Field(default="R0", min_length=1, max_length=20)
    status: str = Field(default="GFC", pattern="^(GFC|FOR_REVIEW|SUPERSEDED|AS_BUILT)$")
    file_url: str = Field(min_length=3, max_length=500)
    notes: Optional[str] = None


class DrawingStatusUpdate(BaseModel):
    status: str = Field(pattern="^(GFC|FOR_REVIEW|SUPERSEDED|AS_BUILT)$")


class SnagCreate(BaseModel):
    site_id: int
    snag_no: Optional[str] = Field(default=None, max_length=60)
    title: str = Field(min_length=2, max_length=180)
    location_area: Optional[str] = Field(default=None, max_length=120)
    category: str = Field(default="QUALITY", pattern="^(QUALITY|SAFETY|FINISHING|MEP|STRUCTURAL)$")
    severity: str = Field(default="MEDIUM", pattern="^(LOW|MEDIUM|HIGH|CRITICAL)$")
    assigned_to_party_id: Optional[int] = None
    due_date: Optional[date] = None
    photo_url: Optional[str] = Field(default=None, max_length=500)


class SnagUpdate(BaseModel):
    status: str = Field(pattern="^(OPEN|IN_PROGRESS|RESOLVED|VERIFIED)$")
    resolution_notes: Optional[str] = None


class PettyCashCreate(BaseModel):
    site_id: int
    txn_date: date
    txn_type: str = Field(pattern="^(TOPUP|EXPENSE)$")
    amount: float = Field(gt=0)
    category: Optional[str] = Field(default=None, max_length=80)
    description: str = Field(min_length=2, max_length=255)
    receipt_url: Optional[str] = Field(default=None, max_length=500)


class EquipmentLogCreate(BaseModel):
    site_id: int
    equipment_name: str = Field(min_length=2, max_length=150)
    equipment_type: str = Field(min_length=2, max_length=80)
    ownership: str = Field(default="RENTED", pattern="^(OWNED|RENTED)$")
    vendor_id: Optional[int] = None
    log_date: date
    hours_used: float = Field(ge=0, default=0.0)
    fuel_liters: float = Field(ge=0, default=0.0)
    rental_cost: float = Field(ge=0, default=0.0)
    operator_name: Optional[str] = Field(default=None, max_length=120)
    notes: Optional[str] = Field(default=None, max_length=255)


class PartyCreate(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    party_type: str = Field(pattern="^(SUBCONTRACTOR|VENDOR|CLIENT|STAFF)$")
    trade_category: Optional[str] = Field(default=None, max_length=80)
    phone: Optional[str] = Field(default=None, max_length=20)
    gstin: Optional[str] = Field(default=None, max_length=20)


class PartyUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=150)
    party_type: Optional[str] = Field(default=None, pattern="^(SUBCONTRACTOR|VENDOR|CLIENT|STAFF)$")
    trade_category: Optional[str] = Field(default=None, max_length=80)
    phone: Optional[str] = Field(default=None, max_length=20)
    gstin: Optional[str] = Field(default=None, max_length=20)


class LedgerCreate(BaseModel):
    site_id: int
    party_id: Optional[int] = None
    boq_item_id: Optional[int] = None
    txn_date: date
    entry_type: str = Field(pattern="^(RECEIPT|PAYMENT)$")
    amount: float = Field(gt=0)
    payment_mode: str = Field(pattern="^(NEFT|RTGS|UPI|CASH|CHEQUE|IMPS)$")
    ref_no: Optional[str] = Field(default=None, max_length=100)
    particulars: str = Field(min_length=2, max_length=255)
    remarks: Optional[str] = None
    bill_attachment_url: Optional[str] = Field(default=None, max_length=500)


class LedgerUpdate(BaseModel):
    site_id: Optional[int] = None
    party_id: Optional[int] = None
    boq_item_id: Optional[int] = None
    txn_date: Optional[date] = None
    entry_type: Optional[str] = Field(default=None, pattern="^(RECEIPT|PAYMENT)$")
    amount: Optional[float] = Field(default=None, gt=0)
    payment_mode: Optional[str] = Field(default=None, pattern="^(NEFT|RTGS|UPI|CASH|CHEQUE|IMPS)$")
    ref_no: Optional[str] = Field(default=None, max_length=100)
    particulars: Optional[str] = Field(default=None, min_length=2, max_length=255)
    remarks: Optional[str] = None
    bill_attachment_url: Optional[str] = Field(default=None, max_length=500)


class LedgerRejectRequest(BaseModel):
    reason: Optional[str] = Field(default=None, max_length=255)


class UserCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: str
    password: str = Field(min_length=6)
    role_name: str = Field(pattern="^(COMPANY_ADMIN|ACCOUNTANT|PROJECT_MANAGER|SITE_ENGINEER|VIEWER)$")
    assigned_site_ids: List[int] = []


class UserUpdate(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    role_name: Optional[str] = Field(
        default=None,
        pattern="^(COMPANY_ADMIN|ACCOUNTANT|PROJECT_MANAGER|SITE_ENGINEER|VIEWER)$",
    )
    is_active: Optional[bool] = None
    assigned_site_ids: Optional[List[int]] = None
