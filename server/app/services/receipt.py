from __future__ import annotations

from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont


def _load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = (
        [
            "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        ]
        if bold
        else [
            "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
    )
    for c in candidates:
        if Path(c).exists():
            return ImageFont.truetype(c, size)
    return ImageFont.load_default()


def render_receipt_raster_escpos(bill: dict[str, Any], width_mm: int = 58) -> bytes:
    """
    PRD v4.0 §7.2 (FR-BL-12):
    Render thermal receipt as 1-bit raster bitmap and emit ESC/POS GS v 0 commands
    so Hindi/Devanagari + UPI QR details print cleanly on any Indian thermal printer
    even without Indic firmware fonts.
    """
    px_width = 384 if width_mm == 58 else 576
    font_title = _load_font(22, bold=True)
    font_body = _load_font(16, bold=False)
    font_small = _load_font(14, bold=False)

    store = bill["store"]
    doc_title = bill.get("document_title") or "TAX INVOICE"
    lines_text: list[tuple[str, Any, bool]] = [
        (doc_title, font_body, True),
        (store["name"], font_title, True),
        (store["address"], font_small, True),
        (f"Ph: {store['phone']}" + (f" | GSTIN: {store['gstin']}" if store.get("gstin") else ""), font_small, True),
    ]
    if bill.get("tax_mode") == "composition":
        lines_text.append(("Composition taxable person - no GST charged", font_small, True))
    lines_text.extend([
        ("-" * 44, font_small, False),
        (f"Bill: {bill['bill_no']}   {bill['created_at'][:16].replace('T', ' ')}", font_small, False),
        (f"Customer: {bill.get('buyer_name_snapshot') or 'Walk-in Cash'}", font_small, False),
        ("-" * 44, font_small, False),
    ])

    for item in bill["lines"]:
        name = item["product_name_snapshot"]
        if item.get("hindi_name"):
            name = f"{name} / {item['hindi_name']}"
        qty_bu = int(item["qty_bu"])
        base_unit = item.get("base_unit") or "count"
        if base_unit in ("g", "ml"):
            q_str = f"{qty_bu/1000:g}{'kg' if base_unit=='g' else 'L'}" if qty_bu >= 1000 else f"{qty_bu}{base_unit}"
        else:
            q_str = f"{qty_bu} pcs"
        amt_str = f"Rs {item['line_total_paise']/100:.2f}"
        lines_text.append((name[:36], font_body, False))
        lines_text.append((f"  {q_str:<16} {amt_str:>16}", font_small, False))

    lines_text.append(("-" * 44, font_small, False))
    mrp_total = int(bill.get("mrp_total_paise") or 0)
    total_savings = int(bill.get("total_savings_paise") or 0)
    if mrp_total > 0 and total_savings > 0:
        lines_text.append((f"MRP Total: Rs {mrp_total/100:.2f}", font_small, False))
        lines_text.append((f"You Saved: -Rs {total_savings/100:.2f}", font_small, False))
    lines_text.append((f"TOTAL: Rs {bill['total_paise']/100:.2f}", font_title, False))
    lines_text.append(("(Incl. of all taxes - MRP/Discount only)", font_small, False))
    if bill.get("tax_mode") == "regular" and bill.get("tax_paise", 0) > 0:
        lines_text.append((f"Incl. GST: Rs {bill['tax_paise']/100:.2f} (in MRP)", font_small, False))
    lines_text.append(
        (
            f"Cash {bill['cash_paise']/100:.0f} | UPI {bill['upi_paise']/100:.0f} | Udhaar {bill['udhaar_paise']/100:.0f}",
            font_small,
            False,
        )
    )
    if bill.get("upi_utr"):
        lines_text.append((f"UPI UTR: {bill['upi_utr']}", font_small, False))
    elif bill.get("upi_ref") and bill.get("upi_paise", 0) > 0:
        lines_text.append((f"UPI Ref: {bill['upi_ref']}", font_small, False))
    lines_text.append(("Dhanyavaad! Phir Padharein", font_body, True))

    est_height = 40 + len(lines_text) * 26
    img = Image.new("1", (px_width, est_height), 1)  # 1 = white
    draw = ImageDraw.Draw(img)
    y = 12
    for text, fnt, centered in lines_text:
        bbox = draw.textbbox((0, 0), text, font=fnt)
        tw = bbox[2] - bbox[0]
        th = max(18, bbox[3] - bbox[1])
        x = max(4, (px_width - tw) // 2) if centered else 6
        draw.text((x, y), text, font=fnt, fill=0)
        y += th + 7

    cropped = img.crop((0, 0, px_width, min(est_height, y + 20)))

    # Convert 1-bit PIL image to ESC/POS GS v 0 raster command
    w_bytes = px_width // 8
    h = cropped.height
    pixels = cropped.load()
    raster = bytearray()
    for row in range(h):
        for bx in range(w_bytes):
            byte = 0
            for bit in range(8):
                px = bx * 8 + bit
                # 0 in PIL "1" mode is black dot -> set bit 1 for printer burn
                if pixels[px, row] == 0:
                    byte |= 1 << (7 - bit)
            raster.append(byte)

    header = b"\x1b@"  # ESC @ initialize
    gs_v_0 = b"\x1dv0\x00" + bytes([w_bytes & 0xFF, (w_bytes >> 8) & 0xFF, h & 0xFF, (h >> 8) & 0xFF])
    feed_and_cut = b"\n\n\n\x1dV\x01"
    return header + gs_v_0 + bytes(raster) + feed_and_cut
