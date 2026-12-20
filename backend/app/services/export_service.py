"""Reusable CSV, styled Excel (.xlsx), and branded PDF export builders."""
import csv
import io
from datetime import date
from typing import Any, Dict, List


def build_csv_bytes(columns: List[str], rows: List[Dict[str, Any]]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([c.replace("_", " ").title() for c in columns])
    for row in rows:
        writer.writerow([row.get(c, "") for c in columns])
    return buf.getvalue().encode("utf-8")


def build_xlsx_buffer(
    company_name: str,
    title: str,
    sheet_name: str,
    columns: List[str],
    rows: List[Dict[str, Any]],
    summary: Dict[str, Any],
) -> io.BytesIO:
    import openpyxl
    from openpyxl.styles import Alignment, Font, PatternFill

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = sheet_name[:31]

    stamp = date.today().isoformat()
    ws.append([f"{company_name} — {title}"])
    ws["A1"].font = Font(size=14, bold=True, color="1E293B")
    ws.append([f"Generated on: {stamp}"])
    ws["A2"].font = Font(size=10, italic=True, color="64748B")
    ws.append([])

    if summary:
        ws.append(["Summary Metric", "Value"])
        accent_fill = PatternFill(start_color="4F46E5", end_color="4F46E5", fill_type="solid")
        for cell in (ws.cell(row=4, column=1), ws.cell(row=4, column=2)):
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = accent_fill
        for k, v in summary.items():
            ws.append([k, v])
        ws.append([])

    header_row = ws.max_row + 1
    ws.append([c.replace("_", " ").title() for c in columns])
    hdr_fill = PatternFill(start_color="1E293B", end_color="1E293B", fill_type="solid")
    hdr_font = Font(bold=True, color="FFFFFF")
    for idx in range(1, len(columns) + 1):
        c = ws.cell(row=header_row, column=idx)
        c.fill = hdr_fill
        c.font = hdr_font
        c.alignment = Alignment(horizontal="center")

    for row in rows:
        ws.append([row.get(c, "") for c in columns])

    for col in ws.columns:
        max_len = max(len(str(cell.value or "")) for cell in col)
        ws.column_dimensions[col[0].column_letter].width = min(max(max_len + 3, 12), 40)

    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return out


def build_pdf_buffer(
    company_name: str,
    title: str,
    columns: List[str],
    rows: List[Dict[str, Any]],
    summary: Dict[str, Any],
    max_rows: int = 250,
) -> io.BytesIO:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    stamp = date.today().isoformat()
    out = io.BytesIO()
    page_size = landscape(A4) if len(columns) > 7 else A4
    doc = SimpleDocTemplate(out, pagesize=page_size, leftMargin=24, rightMargin=24, topMargin=28, bottomMargin=28)
    styles = getSampleStyleSheet()
    elements = [
        Paragraph(f"<b>{company_name}</b> — {title}", styles["Title"]),
        Paragraph(f"Generated on {stamp} | Total Records: {len(rows)}", styles["Normal"]),
        Spacer(1, 10),
    ]

    if summary:
        sum_rows = [["Metric", "Value"]] + [
            [str(k), f"{v:,.2f}" if isinstance(v, float) else str(v)]
            for k, v in summary.items()
        ]
        st = Table(sum_rows, hAlign="LEFT")
        st.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#4F46E5")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
        ]))
        elements.extend([st, Spacer(1, 12)])

    if rows:
        table_data = [[c.replace("_", " ").title() for c in columns]]
        for row in rows[:max_rows]:
            formatted = [
                f"{row.get(c, ''):,.2f}" if isinstance(row.get(c), float) else str(row.get(c, ""))[:36]
                for c in columns
            ]
            table_data.append(formatted)

        t = Table(table_data, repeatRows=1)
        t.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1E293B")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("FONTSIZE", (0, 0), (-1, -1), 7),
            ("GRID", (0, 0), (-1, -1), 0.3, colors.HexColor("#CBD5E1")),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ]))
        elements.append(t)
    else:
        elements.append(Paragraph("No records match the selected filters.", styles["Normal"]))

    doc.build(elements)
    out.seek(0)
    return out
