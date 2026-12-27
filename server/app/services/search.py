from __future__ import annotations

import re
import sqlite3
from typing import Any

# Devanagari to phonetic Roman mapping so Hindi script queries ("चीनी", "सरसों तेल", "आटा")
# match Roman/Hinglish catalog aliases seamlessly offline.
DEVANAGARI_WORD_MAP = {
    "चीनी": "chini sugar",
    "शक्कर": "shakkar sugar",
    "आटा": "atta wheat flour",
    "गेहूँ": "gehun wheat",
    "चावल": "chawal rice",
    "बासमती": "basmati rice",
    "तेल": "tel oil",
    "सरसों": "sarson mustard",
    "सरसो": "sarson mustard",
    "मूंगफली": "mungfali groundnut",
    "रिफाइंड": "refined oil",
    "घी": "ghee",
    "दाल": "dal",
    "तूर": "toor arhar dal",
    "अरहर": "arhar toor dal",
    "मूंग": "moong dal",
    "चना": "chana dal",
    "उड़द": "urad dal",
    "बेसन": "besan gram flour",
    "नमक": "namak salt",
    "चाय": "chai tea patti",
    "कॉफी": "coffee",
    "दूध": "doodh milk",
    "पनीर": "paneer",
    "साबुन": "sabun soap",
    "सर्फ": "surf detergent",
    "डिटर्जेंट": "detergent surf",
    "पेस्ट": "paste toothpaste",
    "टूथपेस्ट": "toothpaste",
    "पोहा": "poha",
    "सूजी": "suji rava",
    "रवा": "rava suji",
    "मैदा": "maida",
    "मक्खन": "makkhan butter",
    "बिस्कुट": "biscuit",
    "मैगी": "maggi noodles",
    "हल्दी": "haldi turmeric",
    "मिर्च": "mirch chilli",
    "धनिया": "dhaniya coriander",
    "जीरा": "jeera cumin",
}

DEVANAGARI_CHAR_MAP = {
    "अ": "a", "आ": "aa", "इ": "i", "ई": "i", "उ": "u", "ऊ": "u", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au",
    "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "च": "ch", "छ": "chh", "ज": "j", "झ": "jh",
    "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
    "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
    "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
    "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh", "ष": "sh", "स": "s", "ह": "h",
    "ड़": "d", "ढ़": "dh",
    "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "े": "e", "ै": "ai", "ो": "o", "ौ": "au",
    "ं": "n", "ँ": "n", "्": "", "़": "",
}


def devanagari_to_roman(text: str) -> str:
    if not text:
        return ""
    tokens = text.split()
    out_tokens: list[str] = []
    for tok in tokens:
        if tok in DEVANAGARI_WORD_MAP:
            out_tokens.append(DEVANAGARI_WORD_MAP[tok])
        elif any("\u0900" <= ch <= "\u097f" for ch in tok):
            out_tokens.append("".join(DEVANAGARI_CHAR_MAP.get(ch, ch) for ch in tok))
        else:
            out_tokens.append(tok)
    return " ".join(out_tokens)


def normalize_phonetic(text: str) -> str:
    s = devanagari_to_roman(text).lower().strip()
    s = re.sub(r"[^\w\s]", " ", s)
    # Hinglish phonetic collapsing
    replacements = [
        ("chh", "ch"),
        ("sh", "s"),
        ("ph", "f"),
        ("bh", "b"),
        ("dh", "d"),
        ("kh", "k"),
        ("gh", "g"),
        ("th", "t"),
        ("ee", "i"),
        ("oo", "u"),
        ("aa", "a"),
        ("ck", "k"),
        ("qu", "k"),
        ("q", "k"),
        ("v", "w"),
        ("z", "j"),
    ]
    for src, dst in replacements:
        s = s.replace(src, dst)
    # Collapse repeated letters (atta -> ata, chini -> cini, etc.)
    s = re.sub(r"(.)\1+", r"\1", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _trigrams(s: str) -> set[str]:
    if not s:
        return set()
    padded = f"  {s} "
    return {padded[i : i + 3] for i in range(max(1, len(padded) - 2))}


def _trigram_sim(a: str, b: str) -> float:
    ta, tb = _trigrams(a), _trigrams(b)
    if not ta or not tb:
        return 0.0
    return len(ta & tb) / len(ta | tb)


def search_products(
    conn: sqlite3.Connection,
    query: str = "",
    limit: int = 100,
    staple_only: bool = False,
    low_stock_only: bool = False,
    is_loose: bool | None = None,
) -> list[dict[str, Any]]:
    sql = """
        SELECT
            p.*,
            COALESCE(vs.stock_bu, 0) AS stock_bu,
            sg.canonical_name AS staple_group_name,
            sg.hindi_name AS staple_group_hindi,
            sg.base_unit AS base_unit
        FROM products p
        LEFT JOIN v_product_stock vs ON vs.product_id = p.id
        LEFT JOIN staple_groups sg ON sg.id = p.staple_group_id
        WHERE p.active = 1
    """
    if staple_only:
        sql += " AND p.staple_group_id IS NOT NULL"
    if low_stock_only:
        sql += " AND COALESCE(vs.stock_bu, 0) <= p.reorder_level_bu"
    if is_loose is True:
        sql += " AND p.is_loose = 1"
    elif is_loose is False:
        sql += " AND p.is_loose = 0"

    rows = conn.execute(sql).fetchall()
    if not rows:
        return []

    batches_by_prod: dict[int, list[dict[str, Any]]] = {}
    for b in conn.execute("SELECT * FROM batches WHERE active = 1 ORDER BY mrp_paise ASC, id ASC").fetchall():
        batches_by_prod.setdefault(b["product_id"], []).append(dict(b))

    # Active GST rates lookup
    rate_rows = conn.execute(
        "SELECT hsn, rate_bp, cess_bp FROM tax_rates WHERE effective_to IS NULL ORDER BY effective_from DESC"
    ).fetchall()
    rate_map = {r["hsn"]: dict(r) for r in rate_rows}

    q_raw = (query or "").strip()
    q_lower = q_raw.lower()
    q_phon = normalize_phonetic(q_raw)
    q_tokens = [t for t in q_phon.split() if t]

    scored: list[tuple[float, dict[str, Any]]] = []
    for row in rows:
        item = dict(row)
        item["batches"] = batches_by_prod.get(item["id"], [])
        item["gst_rate_bp"] = rate_map.get(item["hsn"], {}).get("rate_bp", 0)

        if not q_raw:
            score = 1.0 if item["staple_group_id"] else 0.5
            scored.append((score, item))
            continue

        barcode = (item.get("barcode") or "").lower()
        name_l = item["name"].lower()
        hindi_l = (item.get("hindi_name") or "").lower()
        aliases_l = (item.get("aliases") or "").lower()

        # 1. Exact barcode match
        if barcode and q_lower == barcode:
            scored.append((1000.0, item))
            continue

        # 2. Raw prefix / substring
        score = 0.0
        if barcode and q_lower in barcode:
            score = max(score, 500.0)
        if q_lower in hindi_l:
            score = max(score, 420.0)
        if name_l.startswith(q_lower):
            score = max(score, 400.0)
        elif q_lower in name_l:
            score = max(score, 320.0)

        alias_parts = [a.strip() for a in aliases_l.split(",") if a.strip()]
        for ap in alias_parts:
            if ap == q_lower:
                score = max(score, 450.0)
            elif ap.startswith(q_lower):
                score = max(score, 360.0)
            elif q_lower in ap:
                score = max(score, 290.0)

        # 3. Phonetic + trigram match across name, hindi_name, and aliases
        cand_fields = [item["name"], item.get("hindi_name") or "", item.get("aliases") or "", item.get("staple_group_name") or ""]
        phon_joined = normalize_phonetic(" ".join(cand_fields))
        phon_words = phon_joined.split()

        if q_phon:
            if q_phon in phon_joined:
                score = max(score, 340.0)
            # Token-wise best match
            if q_tokens:
                tok_scores = []
                for qt in q_tokens:
                    best_tok = 0.0
                    for pw in phon_words:
                        if pw == qt:
                            best_tok = max(best_tok, 1.0)
                        elif pw.startswith(qt) or qt.startswith(pw):
                            best_tok = max(best_tok, 0.88)
                        else:
                            best_tok = max(best_tok, _trigram_sim(qt, pw))
                    tok_scores.append(best_tok)
                avg_tok = sum(tok_scores) / len(tok_scores)
                if min(tok_scores) >= 0.38 or avg_tok >= 0.45:
                    score = max(score, 260.0 * avg_tok)
            # Whole phrase trigram against individual alias and product name
            for fld in [item["name"], *alias_parts]:
                pf = normalize_phonetic(fld)
                if pf:
                    sim = _trigram_sim(q_phon, pf)
                    if sim >= 0.30:
                        score = max(score, 240.0 * sim)

        if score >= 75.0:
            scored.append((score, item))

    scored.sort(key=lambda pair: (-pair[0], pair[1]["name"]))
    return [item for _, item in scored[:limit]]
