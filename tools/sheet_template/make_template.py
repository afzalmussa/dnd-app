r"""Make the blank printable sheet the app's PDF export fills in, from a sheet exported by Aurora Builder.

Usage: python make_template.py "path\to\sheet.pdf"
Writes data-pack/sheet-template/template.json (git-ignored, like the rest of the data pack): pages 1 to 3
as vector pictures with every form value removed, plus where each named field sits.
"""
import json
import sys
from pathlib import Path

import pymupdf

ROOT = Path(__file__).resolve().parents[2]

# Text Aurora prints straight onto the page (not in form fields), so it belongs to that character and is removed.
# One list of rectangles per page, in PDF points.
PRINTED = [
    [(220, 411, 394, 582), (408, 128, 583, 633), (408, 655, 583, 754), (100, 770, 520, 792)],
    [(33, 352, 201, 401), (33, 420, 201, 459), (33, 478, 201, 513), (33, 534, 201, 567),
     (33, 612, 201, 690), (33, 714, 201, 752), (100, 770, 520, 792)],
    [(411, 33, 580, 595), (100, 770, 520, 792)],
]


def make(pdf):
    doc = pymupdf.open(pdf)
    if doc.page_count < 3 or not any(w.field_name == "details_str_score" for w in doc[0].widgets()):
        sys.exit("This is not an Aurora Builder character sheet (the expected form fields are missing).")
    pages = []
    for i, rects in enumerate(PRINTED):
        page = doc[i]
        fields = []
        for w in list(page.widgets() or []):
            if w.field_name != "hidden_layout_helper":
                align = doc.xref_get_key(w.xref, "Q")
                fields.append({
                    "name": w.field_name, "rect": [round(v, 1) for v in w.rect], "size": w.text_fontsize or 8,
                    "align": ["left", "center", "right"][int(align[1])] if align[0] == "int" else "left",
                    "multiline": bool(w.field_flags & 4096), "check": w.field_type_string == "CheckBox",
                })
            page.delete_widget(w)
        for r in rects:
            page.add_redact_annot(pymupdf.Rect(r))
        page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE)
        pages.append({"width": page.rect.width, "height": page.rect.height, "svg": page.get_svg_image(text_as_path=True), "fields": fields})
    out = ROOT / "data-pack" / "sheet-template" / "template.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"pages": pages}), encoding="utf-8")
    return out


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    print("Wrote", make(sys.argv[1]))
