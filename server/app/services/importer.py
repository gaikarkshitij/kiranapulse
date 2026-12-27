from __future__ import annotations

import csv
import io
import json
import re
import sqlite3
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timezone
from typing import Any

from ..config import DPDP_NOTICE_VERSION
from . import ai_engine


PRODUCTS_TEMPLATE_CSV = (
    "\ufeff"
    "name,hindi_name,is_loose,hsn,gst_pct,sell_unit,mrp,sell_price,cost_price,opening_stock,reorder_level,barcode,aliases\n"
    "Loose Sharbati Wheat Atta,खुला शरबती आटा,yes,1101-L,0,kg,42,38,33,50,15,,khula atta\n"
    "Aashirvaad Select Atta 5kg,आशीर्वाद सेलेक्ट आटा 5 किलो,no,1101,5,bag 5kg,285,270,242,20,5,8901725112998,ashirwad atta 5kg\n"
    "Loose Masoor Dal,खुली मसूर दाल,yes,0713-L,0,kg,115,108,94,30,10,,masoor dal khuli\n"
    "Tata Sampann Masoor Dal 1kg,टाटा संपन्न मसूर दाल 1 किलो,no,0713,5,pkt 1kg,142,135,118,25,8,8904043903996,packed masoor dal\n"
    "Sprite Cold Drink 750ml,स्प्राइट 750 मिली,no,2202,40,bottle 750ml,45,45,37,24,10,8901764042270,sprite cold drink\n"
)

UDHAAR_TEMPLATE_CSV = (
    "\ufeff"
    "name,phone,opening_udhaar,credit_limit,address,lang,buyer_gstin,wa_opt_in,notes\n"
    "Rameshwar Gupta,0000000101,1450,5000,Sector 4 Near Shiv Mandir,hindi,,yes,Old register carry-forward\n"
    "Kavita Sharma,0000000102,620.50,3000,Gali No 2 House 14,hinglish,,yes,Monthly ration family\n"
    "Bansal Traders,0000000103,0,25000,Main Market Shop 9,english,08AABCB1234F1Z5,no,B2B wholesale buyer\n"
)

UPI_STATEMENT_TEMPLATE_CSV = (
    "\ufeff"
    "date_time,utr,reference,payer,amount,status\n"
    "2026-12-27 10:16,636120984512,Bill KP2627-00101,Deepak Verma,230.00,SUCCESS\n"
    "2026-12-27 10:22,636120991204,Bill KP2627-00102,Neha Joshi,152.00,SUCCESS\n"
    "2026-12-27 11:05,636121045588,QR-WALKIN,Walk-in Customer,85.00,SUCCESS\n"
)

# Loose staple HSN mapping when user puts base HSN + is_loose=yes
_LOOSE_HSN_MAP = {
    "1006": "1006-L",
    "1101": "1101-L",
    "1701": "1701-L",
    "0713": "0713-L",
    "1106": "1106-L",
    "1104": "1104-L",
    "1103": "1103-L",
}

_GST_PCT_DEFAULT_HSN = {
    0: "1101-L",
    5: "2106",
    18: "3402",
    40: "2202",
}


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _norm_header(h: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", (h or "").strip().lower()).strip("_")


def _col_letters_to_idx(ref: str) -> int:
    letters = "".join(ch for ch in ref if ch.isalpha()).upper()
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return max(0, idx - 1)


def _parse_xlsx_rows(content: bytes) -> list[list[str]]:
    """Pure-stdlib OOXML (.xlsx) parser reading the first worksheet without external dependencies."""
    try:
        zf = zipfile.ZipFile(io.BytesIO(content))
    except zipfile.BadZipFile as exc:
        raise ValueError("Invalid .xlsx file. Please upload a valid Excel (.xlsx) or CSV file.") from exc

    with zf:
        names = set(zf.namelist())
        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in names:
            ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in ss_root.iter():
                if si.tag.endswith("}si") or si.tag == "si":
                    parts = [t.text or "" for t in si.iter() if t.tag.endswith("}t") or t.tag == "t"]
                    shared_strings.append("".join(parts))

        sheet_path = None
        for cand in ("xl/worksheets/sheet1.xml",):
            if cand in names:
                sheet_path = cand
                break
        if not sheet_path:
            sheets = sorted(n for n in names if n.startswith("xl/worksheets/sheet") and n.endswith(".xml"))
            if not sheets:
                raise ValueError("Excel workbook contains no worksheet.")
            sheet_path = sheets[0]

        root = ET.fromstring(zf.read(sheet_path))
        rows: list[list[str]] = []
        for row_el in root.iter():
            if not (row_el.tag.endswith("}row") or row_el.tag == "row"):
                continue
            row_cells: dict[int, str] = {}
            max_col = -1
            for c_el in row_el:
                if not (c_el.tag.endswith("}c") or c_el.tag == "c"):
                    continue
                ref = c_el.attrib.get("r", "")
                col_idx = _col_letters_to_idx(ref) if ref else (max_col + 1)
                c_type = c_el.attrib.get("t", "")
                val = ""
                if c_type == "inlineStr":
                    val = "".join(t.text or "" for t in c_el.iter() if t.tag.endswith("}t") or t.tag == "t")
                else:
                    v_el = next((ch for ch in c_el if ch.tag.endswith("}v") or ch.tag == "v"), None)
                    raw = (v_el.text or "").strip() if v_el is not None else ""
                    if c_type == "s" and raw.isdigit():
                        s_idx = int(raw)
                        val = shared_strings[s_idx] if 0 <= s_idx < len(shared_strings) else ""
                    elif c_type == "b":
                        val = "true" if raw == "1" else "false"
                    else:
                        val = raw
                row_cells[col_idx] = val.strip()
                if col_idx > max_col:
                    max_col = col_idx
            if max_col >= 0:
                row_list = [row_cells.get(i, "") for i in range(max_col + 1)]
                if any(cell != "" for cell in row_list):
                    rows.append(row_list)
        return rows


def _parse_csv_rows(content: bytes) -> list[list[str]]:
    text = None
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            text = content.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        raise ValueError("Could not decode CSV file text.")

    sample = text[:4096]
    delimiter = ","
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
        delimiter = dialect.delimiter
    except csv.Error:
        if "\t" in sample and "," not in sample:
            delimiter = "\t"
        elif ";" in sample and "," not in sample:
            delimiter = ";"

    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    rows: list[list[str]] = []
    for r in reader:
        cleaned = [cell.strip() for cell in r]
        if any(cell != "" for cell in cleaned):
            rows.append(cleaned)
    return rows


def parse_spreadsheet_bytes(filename: str, content: bytes) -> tuple[list[str], list[dict[str, str]]]:
    """Parse .xlsx, .csv, or .tsv upload into (normalized_headers, list_of_row_dicts)."""
    if not content:
        raise ValueError("Uploaded file is empty.")
    if len(content) > 5 * 1024 * 1024:
        raise ValueError("File too large (max 5 MB).")

    fname = (filename or "").lower().strip()
    is_xlsx = fname.endswith(".xlsx") or content[:4] == b"PK\x03\x04"
    raw_rows = _parse_xlsx_rows(content) if is_xlsx else _parse_csv_rows(content)
    if len(raw_rows) < 2:
        raise ValueError("File must have a header row and at least one data row.")

    headers = [_norm_header(h) for h in raw_rows[0]]
    if not any(headers):
        raise ValueError("Header row is empty.")

    records: list[dict[str, str]] = []
    for row in raw_rows[1:]:
        rec: dict[str, str] = {}
        for idx, h in enumerate(headers):
            if not h:
                continue
            rec[h] = row[idx].strip() if idx < len(row) else ""
        if any(v != "" for v in rec.values()):
            records.append(rec)
    return headers, records


def _pick(rec: dict[str, str], aliases: tuple[str, ...]) -> str:
    for a in aliases:
        v = rec.get(a)
        if v is not None and v.strip() != "":
            return v.strip()
    return ""


def _parse_bool(val: str, default: bool = False) -> bool:
    v = (val or "").strip().lower()
    if not v:
        return default
    if v in ("1", "y", "yes", "true", "haan", "ha", "loose", "khula", "khuli"):
        return True
    if v in ("0", "n", "no", "false", "nahi", "packed", "packaged"):
        return False
    return default


def _parse_float(val: str, default: float | None = None) -> float | None:
    s = (val or "").strip()
    if not s:
        return default
    s = s.replace("₹", "").replace("Rs.", "").replace("Rs", "").replace(",", "").strip()
    try:
        return float(s)
    except ValueError:
        return None


def _infer_base_qty_and_unit(sell_unit_raw: str, is_loose: bool, base_qty_raw: str) -> tuple[int, str]:
    su = (sell_unit_raw or "").strip()
    if base_qty_raw:
        bq = _parse_float(base_qty_raw)
        if bq and bq > 0:
            return int(round(bq)), (su or ("kg" if is_loose else "pcs"))

    low = su.lower()
    if is_loose:
        if "ml" in low or low == "l" or "ltr" in low or "litre" in low or "liter" in low:
            return 1000, su or "L"
        return 1000, su or "kg"

    m_kg = re.search(r"(\d+(?:\.\d+)?)\s*kg\b", low)
    if m_kg:
        return max(1, int(round(float(m_kg.group(1)) * 1000))), su
    m_g = re.search(r"(\d+(?:\.\d+)?)\s*(?:g|gm|gms|gram)\b", low)
    if m_g:
        return max(1, int(round(float(m_g.group(1))))), su
    m_l = re.search(r"(\d+(?:\.\d+)?)\s*(?:l|ltr|litre|liter)\b", low)
    if m_l:
        return max(1, int(round(float(m_l.group(1)) * 1000))), su
    m_ml = re.search(r"(\d+(?:\.\d+)?)\s*ml\b", low)
    if m_ml:
        return max(1, int(round(float(m_ml.group(1))))), su
    if low in ("kg", "l", "ltr", "litre", "liter"):
        return 1000, su
    return 1, su or "pcs"


def import_products(
    conn: sqlite3.Connection,
    filename: str,
    content: bytes,
    by_user_id: int,
    dry_run: bool = True,
    on_duplicate: str = "skip",
) -> dict[str, Any]:
    headers, records = parse_spreadsheet_bytes(filename, content)

    existing_by_name = {
        r["name"].strip().lower(): int(r["id"])
        for r in conn.execute("SELECT id, name FROM products").fetchall()
    }
    existing_by_barcode = {
        r["barcode"].strip().lower(): int(r["id"])
        for r in conn.execute("SELECT id, barcode FROM products WHERE barcode IS NOT NULL AND barcode != ''").fetchall()
    }
    valid_sgs = {r["id"] for r in conn.execute("SELECT id FROM staple_groups").fetchall()}
    rate_map = {
        r["hsn"]: int(r["rate_bp"])
        for r in conn.execute("SELECT hsn, rate_bp FROM tax_rates WHERE effective_to IS NULL").fetchall()
    }

    now = _now()
    preview_rows: list[dict[str, Any]] = []
    created = 0
    updated = 0
    skipped = 0
    errors = 0

    for idx, rec in enumerate(records, start=2):
        row_errs: list[str] = []
        row_warns: list[str] = []

        name = _pick(rec, ("name", "product_name", "item_name", "item", "sku", "product"))
        if not name:
            row_errs.append("Missing product name")

        is_loose_raw = _pick(rec, ("is_loose", "loose", "khula", "pack_type", "type"))
        is_loose = _parse_bool(is_loose_raw, default=("loose" in name.lower() or "khula" in name.lower() or "khuli" in name.lower()))

        sell_raw = _pick(rec, ("sell_price", "selling_price", "price", "rate", "sp", "sell_rupees"))
        mrp_raw = _pick(rec, ("mrp", "mrp_rupees", "mrp_price"))
        cost_raw = _pick(rec, ("cost_price", "cost", "purchase_price", "cp", "cost_rupees"))

        sell_val = _parse_float(sell_raw)
        mrp_val = _parse_float(mrp_raw)
        cost_val = _parse_float(cost_raw, default=0.0)

        if sell_val is None and mrp_val is not None:
            sell_val = mrp_val
        if mrp_val is None and sell_val is not None:
            mrp_val = sell_val
        if sell_val is None or sell_val <= 0:
            row_errs.append("Sell price / MRP must be > 0")
            sell_val = 0.0
            mrp_val = 0.0
        elif mrp_val is not None and mrp_val > 0 and sell_val > mrp_val + 1e-6:
            row_errs.append(f"Sell price (₹{sell_val:g}) cannot exceed MRP (₹{mrp_val:g}) — sell at MRP or discount only")
        if cost_val is None or cost_val < 0:
            cost_val = 0.0
            row_warns.append("Invalid cost price ignored (set to 0)")

        sell_unit_raw = _pick(rec, ("sell_unit", "unit", "uom", "pack_size"))
        base_qty_raw = _pick(rec, ("base_qty_bu", "base_qty"))
        base_qty_bu, sell_unit = _infer_base_qty_and_unit(sell_unit_raw, is_loose, base_qty_raw)

        stock_raw = _pick(rec, ("opening_stock", "stock", "qty", "quantity", "opening_qty", "opening_stock_bu"))
        stock_val = _parse_float(stock_raw, default=0.0)
        if stock_val is None or stock_val < 0:
            row_errs.append("Opening stock cannot be negative")
            stock_val = 0.0
        opening_bu = int(round(stock_val * base_qty_bu)) if "opening_stock_bu" not in rec or not rec.get("opening_stock_bu") else int(round(stock_val))

        reorder_raw = _pick(rec, ("reorder_level", "reorder", "min_stock", "reorder_bu"))
        reorder_val = _parse_float(reorder_raw, default=0.0)
        reorder_bu = int(round((reorder_val or 0.0) * base_qty_bu)) if reorder_val and reorder_val > 0 else max(base_qty_bu * 2, 1)

        barcode = _pick(rec, ("barcode", "ean", "upc", "sku_code")) or None
        hindi_name = _pick(rec, ("hindi_name", "hindi", "local_name"))
        aliases = _pick(rec, ("aliases", "search_tags", "tags", "keywords"))

        # Resolve HSN & GST 2.0 rate
        hsn_in = _pick(rec, ("hsn", "hsn_code", "hsn_sac")).upper()
        gst_pct_raw = _pick(rec, ("gst_pct", "gst", "gst_rate", "tax_pct", "tax_rate"))
        gst_pct_val = _parse_float(gst_pct_raw)

        det = ai_engine._deterministic_classify_sku(name, is_loose) if name else {"hsn": "2106", "staple_group_id": None, "aliases": ""}
        if hsn_in:
            if is_loose and hsn_in in _LOOSE_HSN_MAP and (gst_pct_val is None or gst_pct_val == 0):
                hsn = _LOOSE_HSN_MAP[hsn_in]
            else:
                hsn = hsn_in
        elif gst_pct_val is not None:
            slab = int(round(gst_pct_val))
            if slab in (0, 5, 18, 40):
                hsn = det["hsn"] if rate_map.get(det["hsn"]) == slab * 100 else _GST_PCT_DEFAULT_HSN[slab]
            else:
                hsn = det["hsn"]
                row_warns.append(f"GST {slab}% is not a GST 2.0 slab (0/5/18/40%); defaulted to HSN {hsn}")
        else:
            hsn = det["hsn"]

        if hsn not in rate_map:
            if gst_pct_val is not None and int(round(gst_pct_val)) in (0, 5, 18, 40):
                # Register custom HSN rate cleanly on commit
                rate_bp = int(round(gst_pct_val)) * 100
            else:
                rate_bp = 0 if is_loose else 500
                row_warns.append(f"HSN {hsn} not in rate table; will apply {rate_bp // 100}% GST")
        else:
            rate_bp = rate_map[hsn]

        sg_in = _pick(rec, ("staple_group_id", "staple_group")).upper()
        sg_id = sg_in if sg_in in valid_sgs else det.get("staple_group_id")
        if not aliases and det.get("aliases"):
            aliases = det["aliases"]

        dup_id = None
        if barcode and barcode.lower() in existing_by_barcode:
            dup_id = existing_by_barcode[barcode.lower()]
        elif name and name.lower() in existing_by_name:
            dup_id = existing_by_name[name.lower()]

        action = "create"
        if row_errs:
            action = "error"
            errors += 1
        elif dup_id is not None:
            if on_duplicate == "update":
                action = "update"
                updated += 1
                row_warns.append("Matches existing product — price & stock delta will update")
            else:
                action = "skip"
                skipped += 1
                row_warns.append("Already exists (skipped)")
        else:
            created += 1

        if not dry_run and action in ("create", "update"):
            mrp_p = int(round((mrp_val or sell_val) * 100))
            sell_p = int(round(sell_val * 100))
            cost_p = int(round(cost_val * 100))

            if hsn not in rate_map:
                conn.execute(
                    "INSERT INTO tax_rates (hsn, rate_bp, cess_bp, effective_from, effective_to, description) VALUES (?, ?, 0, '2025-09-22', NULL, ?)",
                    (hsn, rate_bp, f"Imported HSN {hsn} ({rate_bp // 100}%)"),
                )
                rate_map[hsn] = rate_bp

            if action == "create":
                cur = conn.execute(
                    """
                    INSERT INTO products (
                        name, hindi_name, aliases, barcode, staple_group_id, base_qty_bu,
                        sell_unit, purchase_unit, purchase_factor_bu, is_loose, hsn, reorder_level_bu, active, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'lot', ?, ?, ?, ?, 1, ?)
                    """,
                    (
                        name, hindi_name, aliases, barcode, sg_id, base_qty_bu,
                        sell_unit, max(base_qty_bu * 10, 10), 1 if is_loose else 0, hsn, reorder_bu, now,
                    ),
                )
                pid = int(cur.lastrowid)
                bcur = conn.execute(
                    "INSERT INTO batches (product_id, mrp_paise, sell_price_paise, cost_price_paise, active) VALUES (?, ?, ?, ?, 1)",
                    (pid, mrp_p, sell_p, cost_p),
                )
                bid = int(bcur.lastrowid)
                if opening_bu > 0:
                    conn.execute(
                        "INSERT INTO stock_movements (product_id, batch_id, qty_bu, reason, note, at, by_user_id) VALUES (?, ?, ?, 'opening', 'Excel/CSV bulk import', ?, ?)",
                        (pid, bid, opening_bu, now, by_user_id),
                    )
                existing_by_name[name.lower()] = pid
                if barcode:
                    existing_by_barcode[barcode.lower()] = pid
            elif action == "update" and dup_id is not None:
                conn.execute(
                    "UPDATE products SET hsn = ?, is_loose = ?, hindi_name = CASE WHEN ? != '' THEN ? ELSE hindi_name END WHERE id = ?",
                    (hsn, 1 if is_loose else 0, hindi_name, hindi_name, dup_id),
                )
                brow = conn.execute("SELECT id FROM batches WHERE product_id = ? AND active = 1 ORDER BY id ASC LIMIT 1", (dup_id,)).fetchone()
                if brow:
                    bid = int(brow["id"])
                    conn.execute(
                        "UPDATE batches SET mrp_paise = ?, sell_price_paise = ?, cost_price_paise = CASE WHEN ? > 0 THEN ? ELSE cost_price_paise END WHERE id = ?",
                        (mrp_p, sell_p, cost_p, cost_p, bid),
                    )
                else:
                    bcur = conn.execute(
                        "INSERT INTO batches (product_id, mrp_paise, sell_price_paise, cost_price_paise, active) VALUES (?, ?, ?, ?, 1)",
                        (dup_id, mrp_p, sell_p, cost_p),
                    )
                    bid = int(bcur.lastrowid)
                if opening_bu > 0:
                    conn.execute(
                        "INSERT INTO stock_movements (product_id, batch_id, qty_bu, reason, note, at, by_user_id) VALUES (?, ?, ?, 'adjust', 'Excel/CSV stock top-up', ?, ?)",
                        (dup_id, bid, opening_bu, now, by_user_id),
                    )

        preview_rows.append(
            {
                "row_no": idx,
                "action": action,
                "name": name,
                "hindi_name": hindi_name,
                "is_loose": is_loose,
                "hsn": hsn,
                "gst_pct": rate_bp / 100.0,
                "sell_unit": sell_unit,
                "sell_price_rupees": sell_val,
                "mrp_rupees": mrp_val,
                "opening_stock": stock_val,
                "warnings": row_warns,
                "errors": row_errs,
            }
        )

    if not dry_run and (created > 0 or updated > 0):
        conn.execute(
            "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('import', 'products', 'bulk_import', ?, ?, ?)",
            (json.dumps({"filename": filename, "created": created, "updated": updated, "skipped": skipped, "errors": errors}), now, by_user_id),
        )

    return {
        "kind": "products",
        "filename": filename,
        "dry_run": dry_run,
        "detected_columns": headers,
        "total_rows": len(records),
        "summary": {
            "to_create": created,
            "to_update": updated,
            "skipped": skipped,
            "errors": errors,
        },
        "rows": preview_rows[:200],
    }


def import_udhaar_households(
    conn: sqlite3.Connection,
    filename: str,
    content: bytes,
    by_user_id: int,
    dry_run: bool = True,
    on_duplicate: str = "skip",
) -> dict[str, Any]:
    headers, records = parse_spreadsheet_bytes(filename, content)

    existing_phones = {
        r["phone"]: int(r["household_id"])
        for r in conn.execute("SELECT phone, household_id FROM household_phones").fetchall()
    }
    now = _now()
    preview_rows: list[dict[str, Any]] = []
    created = 0
    updated = 0
    skipped = 0
    errors = 0
    total_opening_udhaar_paise = 0

    for idx, rec in enumerate(records, start=2):
        row_errs: list[str] = []
        row_warns: list[str] = []

        name = _pick(rec, ("name", "customer_name", "customer", "household", "party", "party_name"))
        phone_raw = _pick(rec, ("phone", "mobile", "primary_phone", "whatsapp", "phone_no", "mobile_no"))
        phone_clean = "".join(ch for ch in phone_raw if ch.isdigit())[-10:]

        if not name:
            row_errs.append("Missing customer name")
        if len(phone_clean) < 10:
            row_errs.append("Phone must be a 10-digit mobile number")

        udhaar_raw = _pick(rec, ("opening_udhaar", "udhaar", "balance", "opening_balance", "due", "amount_due", "receivable"))
        udhaar_val = _parse_float(udhaar_raw, default=0.0)
        if udhaar_val is None or udhaar_val < 0:
            row_errs.append("Opening udhaar must be >= 0")
            udhaar_val = 0.0

        limit_raw = _pick(rec, ("credit_limit", "limit", "udhaar_limit"))
        limit_val = _parse_float(limit_raw, default=5000.0)
        if limit_val is None or limit_val < 0:
            limit_val = 5000.0

        address = _pick(rec, ("address", "address_note", "locality", "area"))
        lang_raw = _pick(rec, ("lang", "language")).lower()
        lang = lang_raw if lang_raw in ("hindi", "hinglish", "english") else "hindi"
        buyer_gstin = _pick(rec, ("buyer_gstin", "gstin", "gst_no")).upper() or None
        if buyer_gstin and not re.match(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$", buyer_gstin):
            row_warns.append(f"GSTIN '{buyer_gstin}' format looks unusual — verify with customer")
        notes = _pick(rec, ("notes", "note", "remarks"))
        # DPDP-safe default: WhatsApp reminders opted out unless explicitly opted in
        wa_opt_in = _parse_bool(_pick(rec, ("wa_opt_in", "whatsapp_opt_in", "reminders_opt_in", "opt_in")), default=False)

        dup_hh_id = existing_phones.get(phone_clean) if len(phone_clean) == 10 else None
        action = "create"
        if row_errs:
            action = "error"
            errors += 1
        elif dup_hh_id is not None:
            if on_duplicate == "update":
                action = "update"
                updated += 1
                if udhaar_val > 0:
                    row_warns.append(f"Existing customer — will add ₹{udhaar_val:,.2f} opening udhaar entry")
                else:
                    row_warns.append("Existing customer — will update address/limit")
            else:
                action = "skip"
                skipped += 1
                row_warns.append("Phone already exists (skipped)")
        else:
            created += 1

        udhaar_paise = int(round(udhaar_val * 100))
        limit_paise = int(round(limit_val * 100))
        if action in ("create", "update"):
            total_opening_udhaar_paise += udhaar_paise

        if not dry_run and action in ("create", "update"):
            if action == "create":
                status = "active" if wa_opt_in else "opted_out"
                cur = conn.execute(
                    """
                    INSERT INTO households (
                        name, lang, address_note, credit_limit_paise, tags_json,
                        delivery_ok, buyer_gstin, status, notes, created_at
                    ) VALUES (?, ?, ?, ?, '[]', 1, ?, ?, ?, ?)
                    """,
                    (name, lang, address, limit_paise, buyer_gstin, status, notes, now),
                )
                hh_id = int(cur.lastrowid)
                conn.execute(
                    "INSERT INTO household_phones (phone, household_id, is_primary, label) VALUES (?, ?, 1, 'primary')",
                    (phone_clean, hh_id),
                )
                conn.execute(
                    "INSERT INTO consents (household_id, purpose, action, notice_version, at, by_user_id) VALUES (?, 'billing_notice', 'grant', ?, ?, ?)",
                    (hh_id, DPDP_NOTICE_VERSION, now, by_user_id),
                )
                conn.execute(
                    "INSERT INTO consents (household_id, purpose, action, notice_version, at, by_user_id) VALUES (?, 'wa_reminders', ?, ?, ?, ?)",
                    (hh_id, "grant" if wa_opt_in else "withdraw", DPDP_NOTICE_VERSION, now, by_user_id),
                )
                if udhaar_paise > 0:
                    conn.execute(
                        "INSERT INTO udhaar_ledger (household_id, debit_paise, credit_paise, note, at) VALUES (?, ?, 0, ?, ?)",
                        (hh_id, udhaar_paise, f"Opening udhaar import ({notes})" if notes else "Opening udhaar (Excel/CSV import)", now),
                    )
                existing_phones[phone_clean] = hh_id
            elif action == "update" and dup_hh_id is not None:
                conn.execute(
                    """
                    UPDATE households
                    SET address_note = CASE WHEN ? != '' THEN ? ELSE address_note END,
                        credit_limit_paise = CASE WHEN ? > 0 THEN ? ELSE credit_limit_paise END,
                        buyer_gstin = COALESCE(?, buyer_gstin)
                    WHERE id = ?
                    """,
                    (address, address, limit_paise, limit_paise, buyer_gstin, dup_hh_id),
                )
                if udhaar_paise > 0:
                    conn.execute(
                        "INSERT INTO udhaar_ledger (household_id, debit_paise, credit_paise, note, at) VALUES (?, ?, 0, ?, ?)",
                        (dup_hh_id, udhaar_paise, f"Opening udhaar import ({notes})" if notes else "Opening udhaar (Excel/CSV import)", now),
                    )

        preview_rows.append(
            {
                "row_no": idx,
                "action": action,
                "name": name,
                "phone": phone_clean or phone_raw,
                "opening_udhaar_rupees": udhaar_val,
                "credit_limit_rupees": limit_val,
                "address": address,
                "wa_opt_in": wa_opt_in,
                "warnings": row_warns,
                "errors": row_errs,
            }
        )

    if not dry_run and (created > 0 or updated > 0):
        conn.execute(
            "INSERT INTO audit_log (entity, entity_id, action, after_json, at, by_user_id) VALUES ('import', 'udhaar', 'bulk_import', ?, ?, ?)",
            (
                json.dumps(
                    {
                        "filename": filename,
                        "created": created,
                        "updated": updated,
                        "skipped": skipped,
                        "errors": errors,
                        "opening_udhaar_paise": total_opening_udhaar_paise,
                    }
                ),
                now,
                by_user_id,
            ),
        )

    return {
        "kind": "udhaar",
        "filename": filename,
        "dry_run": dry_run,
        "detected_columns": headers,
        "total_rows": len(records),
        "summary": {
            "to_create": created,
            "to_update": updated,
            "skipped": skipped,
            "errors": errors,
            "total_opening_udhaar_paise": total_opening_udhaar_paise,
        },
        "rows": preview_rows[:200],
    }
