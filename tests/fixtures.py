"""Generate small, synthetic format samples for browser tests."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

out = Path("fixtures")
out.mkdir(exist_ok=True)
value = "Approved funding is 15800."
for name, part, body in [
    ("report.docx", "word/document.xml", f'<p><r><t>Report</t></r></p><p><r><t>{value}</t></r></p>'),
    ("deck.pptx", "ppt/slides/slide1.xml", f'<p><r><t>{value}</t></r></p>'),
    ("sheet.xlsx", "xl/worksheets/sheet1.xml", f'<row r="2"><c r="A2" t="inlineStr"><is><t>{value}</t></is></c></row>'),
    ("report.odt", "content.xml", f'<p>{value}</p>'),
]:
    with ZipFile(out / name, "w", ZIP_DEFLATED) as z:
        z.writestr(part, f'<document xmlns="urn:fixture">{body}</document>')

# Minimal PDF with one Helvetica text line and a proper cross-reference table.
stream = f"BT /F1 12 Tf 48 730 Td ({value}) Tj ET\n"
pdf = "%PDF-1.4\n"
offsets = []
for i, obj in enumerate([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    f"<< /Length {len(stream)} >>\nstream\n{stream}endstream",
], 1):
    offsets.append(len(pdf))
    pdf += f"{i} 0 obj\n{obj}\nendobj\n"
start = len(pdf)
pdf += "xref\n0 6\n0000000000 65535 f \n"
pdf += "".join(f"{pos:010d} 00000 n \n" for pos in offsets)
pdf += f"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{start}\n%%EOF\n"
(out / "report.pdf").write_bytes(pdf.encode("ascii"))
