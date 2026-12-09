"""Synthetic developer fixtures only; no real candidate or participant data."""
from pathlib import Path
from io import BytesIO
from docx import Document
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from pypdf import PdfReader, PdfWriter
from PIL import Image, ImageDraw
import pypdfium2 as pdfium

root = Path(__file__).resolve().parents[2]
out = root / "data" / "synthetic" / "eng002"
out.mkdir(parents=True, exist_ok=True)
text = (root / "data/synthetic/cv_01.txt").read_text(encoding="utf-8")
doc = Document()
doc.core_properties.author = "CareerMatch synthetic fixture"
for line in text.splitlines():
    doc.add_paragraph(line)
doc.save(out / "synthetic_cv.docx")
Document().save(out / "empty.docx")
pdf = canvas.Canvas(str(out / "synthetic_cv.pdf"))
for i, line in enumerate(text.splitlines()):
    pdf.drawString(36, 800 - i*20, line)
pdf.save()
image = Image.new("RGB", (1000, 450), "white")
draw = ImageDraw.Draw(image)
draw.text((40,40), "SYNTHETIC IMAGE ONLY CV - no selectable text\nSkills: Python, SQL\nGerman B1", fill="black")
buf = BytesIO()
image.save(buf, format="PNG")
scan = canvas.Canvas(str(out / "image_only.pdf"))
scan.drawImage(ImageReader(buf), 36, 450, width=500, height=225)
scan.save()
writer = PdfWriter()
writer.append(PdfReader(out / "synthetic_cv.pdf"))
writer.encrypt("synthetic-test-password")
with (out / "password_protected.pdf").open("wb") as stream:
    writer.write(stream)
long_pdf = canvas.Canvas(str(out / "too_many_pages.pdf"))
for i in range(21):
    long_pdf.drawString(36,800,f"SYNTHETIC page limit fixture {i+1}")
    long_pdf.showPage()
long_pdf.save()
(out / "renamed_text.pdf").write_text("SYNTHETIC TXT renamed to PDF", encoding="utf-8")
(out / "broken.docx").write_bytes(b"PK\x03\x04SYNTHETIC broken archive")
for name in ("synthetic_cv.pdf", "image_only.pdf", "password_protected.pdf"):
    pdf = pdfium.PdfDocument(out / name, password="synthetic-test-password" if name == "password_protected.pdf" else None)
    pdf[0].render(scale=0.9).to_pil().save(out / f"{name}.png")
print("Created labelled synthetic PDF/DOCX fixtures and PDF page previews.")
