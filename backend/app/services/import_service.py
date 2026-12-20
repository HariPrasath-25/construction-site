"""Reusable spreadsheet parsing, type coercion, and template generation utilities."""
import csv
import io
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Dict, List
from fastapi import HTTPException


def parse_decimal(val: Any, field: str, allow_zero: bool = True) -> Decimal:
    raw = str(val or "").strip().replace(",", "").replace("₹", "")
    if not raw:
        if allow_zero:
            return Decimal("0")
        raise ValueError(f"{field} is required")
    try:
        dec = Decimal(raw)
    except InvalidOperation:
        raise ValueError(f"{field} must be a valid number (got '{val}')")
    if dec < 0 or (not allow_zero and dec <= 0):
        raise ValueError(f"{field} must be {'non-negative' if allow_zero else 'greater than 0'}")
    return dec


def parse_flexible_date(val: Any, field: str) -> date:
    if isinstance(val, datetime):
        return val.date()
    if isinstance(val, date):
        return val
    raw = str(val or "").strip()
    if not raw:
        raise ValueError(f"{field} is required (YYYY-MM-DD)")
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(raw, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"{field} invalid date format '{raw}' (use YYYY-MM-DD or DD-MM-YYYY)")


def read_uploaded_spreadsheet(filename: str, content: bytes) -> List[Dict[str, Any]]:
    lower = (filename or "").lower()
    if lower.endswith(".csv"):
        try:
            text_data = content.decode("utf-8-sig")
        except UnicodeDecodeError:
            text_data = content.decode("latin-1")
        reader = csv.DictReader(io.StringIO(text_data))
        rows = []
        for raw_row in reader:
            norm = {
                (k or "").strip().lower().replace(" ", "_"): (v.strip() if isinstance(v, str) else v)
                for k, v in raw_row.items()
                if k is not None
            }
            if any(str(v or "").strip() for v in norm.values()):
                rows.append(norm)
        return rows

    if lower.endswith(".xlsx"):
        try:
            import openpyxl
        except ImportError:
            raise HTTPException(status_code=500, detail="openpyxl is not installed on the server")
        wb = openpyxl.load_workbook(io.BytesIO(content), data_only=True)
        ws = wb.active
        all_rows = list(ws.iter_rows(values_only=True))
        if not all_rows:
            return []
        headers = [str(h or "").strip().lower().replace(" ", "_") for h in all_rows[0]]
        rows = []
        for r in all_rows[1:]:
            if not any(cell is not None and str(cell).strip() != "" for cell in r):
                continue
            row_dict = {}
            for idx, h in enumerate(headers):
                if h:
                    val = r[idx] if idx < len(r) else None
                    row_dict[h] = val.strip() if isinstance(val, str) else val
            rows.append(row_dict)
        return rows

    raise HTTPException(status_code=400, detail="Only .csv and .xlsx files are supported")


def build_template_csv(columns: List[str], sample: List[str]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(columns)
    writer.writerow(sample)
    return buf.getvalue()


def build_template_xlsx(sheet_name: str, columns: List[str], sample: List[str]) -> io.BytesIO:
    import openpyxl
    from openpyxl.styles import Font, PatternFill

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = sheet_name[:31]
    header_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
    header_font = Font(color="FFFFFF", bold=True)
    ws.append(columns)
    for col_idx in range(1, len(columns) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
    ws.append(sample)
    for col in ws.columns:
        max_len = max(len(str(c.value or "")) for c in col)
        ws.column_dimensions[col[0].column_letter].width = min(max_len + 4, 40)

    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return out
