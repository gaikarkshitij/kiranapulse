from __future__ import annotations

import hashlib
import json
import random
import sqlite3
from datetime import datetime, timedelta, timezone

from .config import APP_VERSION, DPDP_NOTICE_VERSION
from .services import backup, billing, replenishment


def _iso(days_ago: int, hour: int = 10, minute: int = 15) -> str:
    dt = datetime.now(timezone.utc) - timedelta(days=days_ago)
    return dt.replace(hour=hour, minute=minute, second=0, microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")


def _date_n_days_ago(days_ago: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days_ago)).strftime("%Y-%m-%d")


def seed_if_empty(conn: sqlite3.Connection) -> bool:
    existing = conn.execute("SELECT COUNT(*) FROM store").fetchone()[0]
    if existing > 0:
        return False
    _run_seed(conn)
    return True


def reset_and_seed(conn: sqlite3.Connection) -> None:
    tables = [
        "audit_log", "breach_incidents", "model_governance_runs", "orders", "nudges", "due_events",
        "household_prediction_overrides", "predictions", "return_lines", "returns", "udhaar_ledger",
        "payments", "parked_bills", "bill_lines", "bills", "invoice_series", "purchase_lines",
        "purchases", "suppliers", "stock_movements", "batches", "tax_rates", "products",
        "staple_groups", "consents", "household_phones", "households", "users", "snapshots", "licence", "store",
    ]
    conn.execute("PRAGMA foreign_keys=OFF;")
    for t in tables:
        conn.execute(f"DELETE FROM {t}")
        conn.execute("DELETE FROM sqlite_sequence WHERE name = ?", (t,))
    conn.execute("PRAGMA foreign_keys=ON;")
    _run_seed(conn)


def _seed_staple_groups_and_taxes(conn: sqlite3.Connection) -> None:
    # 22 Canonical Staple Groups
    staple_groups = [
        ("STAPLE_ATTA", "Wheat Atta", "आटा", "g", 25, 10000),
        ("STAPLE_RICE", "Basmati / Daily Rice", "चावल", "g", 30, 5000),
        ("STAPLE_SUGAR", "Sugar", "चीनी", "g", 28, 2000),
        ("STAPLE_OIL_MUSTARD", "Mustard Oil", "सरसों तेल", "ml", 30, 1000),
        ("STAPLE_OIL_REFINED", "Refined Cooking Oil", "रिफाइंड तेल", "ml", 28, 1000),
        ("STAPLE_DAL_TOOR", "Toor / Arhar Dal", "तूर दाल", "g", 25, 1000),
        ("STAPLE_DAL_MOONG", "Moong Dal", "मूंग दाल", "g", 30, 1000),
        ("STAPLE_DAL_CHANA", "Chana Dal", "चना दाल", "g", 35, 1000),
        ("STAPLE_BESAN", "Besan (Gram Flour)", "बेसन", "g", 35, 1000),
        ("STAPLE_SALT", "Iodized Salt", "नमक", "g", 45, 1000),
        ("STAPLE_TEA", "Tea Leaves", "चाय पत्ती", "g", 30, 500),
        ("STAPLE_COFFEE", "Instant Coffee", "कॉफी", "g", 45, 100),
        ("STAPLE_GHEE", "Desi Ghee", "देसी घी", "ml", 35, 1000),
        ("STAPLE_DETERGENT", "Detergent Powder", "सर्फ / डिटर्जेंट", "g", 30, 1000),
        ("STAPLE_SOAP", "Bath Soap", "नहाने का साबुन", "count", 28, 4),
        ("STAPLE_TOOTHPASTE", "Toothpaste", "टूथपेस्ट", "count", 45, 1),
        ("STAPLE_MILK", "Fresh Milk", "दूध", "ml", 3, 1000),
        ("STAPLE_PANEER", "Paneer", "पनीर", "g", 10, 250),
        ("STAPLE_POHA", "Poha", "पोहा", "g", 25, 1000),
        ("STAPLE_SUJI", "Suji / Rava", "सूजी / रवा", "g", 35, 500),
        ("STAPLE_BISCUIT", "Tea Biscuits", "बिस्कुट", "count", 14, 2),
        ("STAPLE_NOODLES", "Instant Noodles", "मैगी / नूडल्स", "count", 18, 2),
    ]
    conn.executemany(
        "INSERT INTO staple_groups (id, canonical_name, hindi_name, base_unit, default_cycle_days, default_qty_bu) VALUES (?, ?, ?, ?, ?, ?)",
        staple_groups,
    )

    # Effective-dated GST 2.0 rates (effective 2025-09-22 per 56th GST Council)
    tax_rates = [
        ("1006-L", 0, 0, "2025-09-22", None, "Loose unbranded rice (0%)"),
        ("1006", 500, 0, "2025-09-22", None, "Pre-packaged labelled rice (5%)"),
        ("1101-L", 0, 0, "2025-09-22", None, "Loose unbranded wheat atta (0%)"),
        ("1101", 500, 0, "2025-09-22", None, "Pre-packaged labelled atta (5%)"),
        ("1701-L", 0, 0, "2025-09-22", None, "Loose unbranded sugar (0%)"),
        ("1701", 500, 0, "2025-09-22", None, "Packaged branded sugar (5%)"),
        ("0713-L", 0, 0, "2025-09-22", None, "Loose unbranded pulses/dal (0%)"),
        ("0713", 500, 0, "2025-09-22", None, "Packaged labelled pulses (5%)"),
        ("1106", 500, 0, "2025-09-22", None, "Packaged besan (5%)"),
        ("1514", 500, 0, "2025-09-22", None, "Mustard edible oil (5%)"),
        ("1512", 500, 0, "2025-09-22", None, "Refined sunflower/soyabean oil (5%)"),
        ("2501", 0, 0, "2025-09-22", None, "Common/iodized salt (0%)"),
        ("0902", 500, 0, "2025-09-22", None, "Tea (5%)"),
        ("2101", 500, 0, "2025-09-22", None, "Coffee (5% post GST 2.0)"),
        ("0405", 500, 0, "2025-09-22", None, "Desi Ghee (5% post GST 2.0)"),
        ("0401", 0, 0, "2025-09-22", None, "Fresh milk (0%)"),
        ("0406", 0, 0, "2025-09-22", None, "Fresh unpackaged paneer (0%)"),
        ("1104", 500, 0, "2025-09-22", None, "Packaged poha (5%)"),
        ("1103", 500, 0, "2025-09-22", None, "Packaged suji (5%)"),
        ("1905", 500, 0, "2025-09-22", None, "Biscuits (5% post GST 2.0)"),
        ("1902", 500, 0, "2025-09-22", None, "Instant noodles (5% post GST 2.0)"),
        ("3402", 1800, 0, "2025-09-22", None, "Detergent powder/bar (18%)"),
        ("3401", 500, 0, "2025-09-22", None, "Toilet/bath soap (5% post GST 2.0)"),
        ("3306", 500, 0, "2025-09-22", None, "Toothpaste (5% post GST 2.0)"),
        ("0910", 500, 0, "2025-09-22", None, "Spices/masala (5%)"),
    ]
    conn.executemany(
        "INSERT INTO tax_rates (hsn, rate_bp, cess_bp, effective_from, effective_to, description) VALUES (?, ?, ?, ?, ?, ?)",
        tax_rates,
    )


def _seed_sample_products(
    conn: sqlite3.Connection,
    created_at_iso: str,
) -> tuple[dict[str, int], dict[str, int], dict[int, tuple[int, int]]]:
    # 46 Authentic Indian Grocery SKUs (loose + packaged mapped to canonical staple groups)
    # tuple: (name, hindi_name, aliases, barcode, sg_id, base_qty_bu, sell_unit, purchase_unit, pf_bu, is_loose, hsn, reorder_bu, mrp_p, sell_p, cost_p, open_bu)
    products_spec = [
        ("Loose Sugar (Khula Cheeni)", "खुली चीनी", "cheeni, chini, shakkar, khuli cheeni, sugar", None, "STAPLE_SUGAR", 1000, "kg", "sack 50kg", 50000, 1, "1701-L", 20000, 4800, 4600, 4100, 145000),
        ("Madhur Pure Sugar 1kg", "मधुर चीनी 1 किलो", "madhur cheeni, sugar 1kg, chini", "8904043901015", "STAPLE_SUGAR", 1000, "pkt 1kg", "bag 25kg", 25000, 0, "1701", 10000, 5800, 5500, 4800, 120000),
        ("Madhur Pure Sugar 5kg", "मधुर चीनी 5 किलो", "madhur sugar 5kg, bada cheeni, shakkar 5kg", "8904043901022", "STAPLE_SUGAR", 5000, "pkt 5kg", "bundle", 25000, 0, "1701", 15000, 27500, 26000, 23200, 60000),
        ("Aashirvaad Shudh Chakki Atta 10kg", "आशीर्वाद आटा 10 किलो", "atta, aata, ashirwad, gehun atta 10kg", "8901725112011", "STAPLE_ATTA", 10000, "bag 10kg", "lot", 50000, 0, "1101", 40000, 46500, 43500, 39000, 600000),
        ("Aashirvaad Chakki Atta 5kg", "आशीर्वाद आटा 5 किलो", "atta 5kg, aata 5kg, ashirwad 5kg", "8901725112028", "STAPLE_ATTA", 5000, "bag 5kg", "lot", 25000, 0, "1101", 25000, 24000, 22500, 20000, 200000),
        ("Loose MP Sharbati Atta", "खुला शरबती आटा", "khula atta, gehu aata, sharbati", None, "STAPLE_ATTA", 1000, "kg", "sack 50kg", 50000, 1, "1101-L", 25000, 4000, 3800, 3300, 350000),
        ("Fortune Chakki Fresh Atta 10kg", "फॉर्च्यून आटा 10 किलो", "fortune atta, aata 10kg", "8906007281115", "STAPLE_ATTA", 10000, "bag 10kg", "lot", 50000, 0, "1101", 30000, 44500, 41500, 37500, 360000),
        ("India Gate Basmati Rice 5kg", "इंडिया गेट बासमती चावल 5 किलो", "chawal, basmati rice, india gate 5kg", "8901537001011", "STAPLE_RICE", 5000, "bag 5kg", "bundle", 25000, 0, "1006", 20000, 56000, 52000, 46000, 185000),
        ("Loose Kolam / Parmal Rice", "खुला परमल चावल", "khula chawal, parmal, kolam, daily rice", None, "STAPLE_RICE", 1000, "kg", "sack 25kg", 25000, 1, "1006-L", 15000, 5200, 4800, 4100, 90000),
        ("Daawat Rozana Basmati 1kg", "दावत बासमती 1 किलो", "daawat chawal, rozana rice 1kg", "8901537002025", "STAPLE_RICE", 1000, "pkt 1kg", "carton", 20000, 0, "1006", 10000, 11500, 10500, 9200, 38000),
        ("Fortune Kachi Ghani Mustard Oil 1L", "फॉर्च्यून सरसों तेल 1 लीटर", "sarson tel, mustard oil, fortune tel, kachi ghani", "8906007280019", "STAPLE_OIL_MUSTARD", 1000, "pouch 1L", "box 12L", 12000, 0, "1514", 8000, 16500, 15200, 13800, 48000),
        ("Dhara Kachi Ghani Mustard Oil 1L", "धारा सरसों तेल 1 लीटर", "dhara sarson tel, mustard oil", "8901317500112", "STAPLE_OIL_MUSTARD", 1000, "bottle 1L", "box 12L", 12000, 0, "1514", 6000, 17000, 15800, 14100, 32000),
        ("Fortune Sunlite Refined Oil 1L", "फॉर्च्यून रिफाइंड तेल 1 लीटर", "refined tel, sunflower oil, fortune oil", "8906007280026", "STAPLE_OIL_REFINED", 1000, "pouch 1L", "box 12L", 12000, 0, "1512", 8000, 14800, 13800, 12500, 52000),
        ("Saffola Gold Cooking Oil 1L", "सफोला गोल्ड तेल 1 लीटर", "saffola oil, refined tel", "8901088123456", "STAPLE_OIL_REFINED", 1000, "pouch 1L", "box 12L", 12000, 0, "1512", 5000, 18500, 17200, 15500, 24000),
        ("Loose Toor / Arhar Dal", "खुली तूर दाल", "toor dal, arhar dal, tuvar dal, khuli dal", None, "STAPLE_DAL_TOOR", 1000, "kg", "sack 30kg", 30000, 1, "0713-L", 10000, 15500, 14800, 13200, 62000),
        ("Tata Sampann Unpolished Toor Dal 1kg", "टाटा संपन्न तूर दाल 1 किलो", "tata toor dal, arhar dal 1kg", "8904043903019", "STAPLE_DAL_TOOR", 1000, "pkt 1kg", "bundle", 20000, 0, "0713", 8000, 18500, 17200, 15200, 36000),
        ("Loose Yellow Moong Dal", "खुली मूंग दाल", "moong dal, mung dal, peeli dal", None, "STAPLE_DAL_MOONG", 1000, "kg", "sack 30kg", 30000, 1, "0713-L", 8000, 12500, 11800, 10400, 44000),
        ("Loose Chana Dal", "खुली चना दाल", "chana dal, gram dal", None, "STAPLE_DAL_CHANA", 1000, "kg", "sack 30kg", 30000, 1, "0713-L", 8000, 9600, 9000, 7900, 40000),
        ("Fortune Besan 1kg", "फॉर्च्यून बेसन 1 किलो", "besan, gram flour, chana atta", "8906007282228", "STAPLE_BESAN", 1000, "pkt 1kg", "bundle", 20000, 0, "1106", 6000, 11000, 10200, 9000, 28000),
        ("Tata Salt Iodized 1kg", "टाटा नमक 1 किलो", "namak, tata namak, salt 1kg", "8904043904016", "STAPLE_SALT", 1000, "pkt 1kg", "bag 25kg", 25000, 0, "2501", 10000, 2800, 2700, 2300, 65000),
        ("Tata Tea Gold 500g", "टाटा चाय गोल्ड 500 ग्राम", "chai patti, tata tea, chai 500g", "8904043905013", "STAPLE_TEA", 500, "pkt 500g", "box", 10000, 0, "0902", 4000, 31500, 29500, 26000, 18000),
        ("Brooke Bond Red Label Tea 500g", "रेड लेबल चाय 500 ग्राम", "red label, chai patti, tea 500g", "8901030701122", "STAPLE_TEA", 500, "pkt 500g", "box", 10000, 0, "0902", 4000, 29000, 27000, 24000, 16000),
        ("Nescafe Classic Jar 90g", "नेस्कैफे कॉफी 90 ग्राम", "coffee, nescafe jar", "8901058852233", "STAPLE_COFFEE", 90, "jar 90g", "tray", 1080, 0, "2101", 450, 36000, 34000, 30000, 1800),
        ("Amul Pure Desi Ghee 1L", "अमूल देसी घी 1 लीटर", "ghee, amul ghee 1L, desi ghee", "8901262150114", "STAPLE_GHEE", 1000, "tin 1L", "box 12L", 12000, 0, "0405", 6000, 66500, 63500, 58000, 22000),
        ("Gowardhan Cow Ghee 500ml", "गोवर्धन गाय घी 500 मिली", "cow ghee, gay ka ghee, gowardhan", "8904083300112", "STAPLE_GHEE", 500, "jar 500ml", "box", 6000, 0, "0405", 3000, 37500, 35500, 32000, 11000),
        ("Surf Excel Easy Wash 1kg", "सर्फ एक्सेल 1 किलो", "surf, detergent, washing powder 1kg", "8901030801112", "STAPLE_DETERGENT", 1000, "pkt 1kg", "box", 12000, 0, "3402", 8000, 14500, 13800, 12100, 36000),
        ("Tide Plus Detergent 1kg", "टाइड प्लस सर्फ 1 किलो", "tide, surf, detergent powder", "4902430512345", "STAPLE_DETERGENT", 1000, "pkt 1kg", "box", 12000, 0, "3402", 6000, 13200, 12500, 11000, 28000),
        ("Dettol Original Soap 4x125g Pack", "डेटॉल साबुन 4 पैक", "sabun, dettol soap, bath soap", "8901396112233", "STAPLE_SOAP", 4, "pack of 4", "case", 48, 0, "3401", 8, 16800, 15800, 13500, 38),
        ("Lux Velvet Glow Soap 4x100g", "लक्स साबुन 4 पैक", "lux sabun, nahane ka sabun", "8901030812347", "STAPLE_SOAP", 4, "pack of 4", "case", 48, 0, "3401", 8, 13200, 12400, 10800, 34),
        ("Colgate Strong Teeth 200g", "कोलगेट टूथपेस्ट 200 ग्राम", "colgate, toothpaste, manjan", "8901314011121", "STAPLE_TOOTHPASTE", 1, "tube 200g", "box", 24, 0, "3306", 10, 12500, 11800, 10100, 42),
        ("Amul Gold Full Cream Milk 1L", "अमूल गोल्ड दूध 1 लीटर", "doodh, amul milk, full cream", "8901262010012", "STAPLE_MILK", 1000, "pouch 1L", "crate", 12000, 0, "0401", 10000, 6800, 6800, 6200, 36000),
        ("Saras Fresh Paneer 200g", "सरस ताजा पनीर 200 ग्राम", "paneer, fresh paneer", None, "STAPLE_PANEER", 200, "pkt 200g", "crate", 4000, 0, "0406", 1000, 9200, 8800, 7600, 4400),
        ("Loose Thick Poha", "खुला मोटा पोहा", "poha, chivda, breakfast poha", None, "STAPLE_POHA", 1000, "kg", "sack 25kg", 25000, 1, "1104", 6000, 6400, 6000, 5100, 28000),
        ("Rajdhani Suji / Rava 500g", "राजधानी सूजी 500 ग्राम", "suji, rava, sooji", "8906009880118", "STAPLE_SUJI", 500, "pkt 500g", "bundle", 10000, 0, "1103", 3000, 3800, 3500, 2900, 14000),
        ("Parle-G Gold Biscuit Family Pack", "पारले-जी बिस्कुट", "parle g, biscuit, chai biscuit", "8901719112233", "STAPLE_BISCUIT", 1, "pack", "carton", 24, 0, "1905", 12, 3000, 2900, 2400, 64),
        ("Britannia Marie Gold 250g", "ब्रिटानिया मारी गोल्ड", "marie biscuit, britannia", "8901063112233", "STAPLE_BISCUIT", 1, "pack", "carton", 24, 0, "1905", 10, 4000, 3800, 3200, 48),
        ("Maggi 2-Minute Noodles 4-Pack", "मैगी 4 पैक", "maggi, noodles, 2 minute", "8901058001122", "STAPLE_NOODLES", 1, "4-pack", "carton", 24, 0, "1902", 10, 5600, 5400, 4700, 45),
        ("MDH Haldi Powder 200g", "एमडीएच हल्दी 200 ग्राम", "haldi, turmeric powder, masala", "8902102112233", None, 200, "box 200g", "carton", 4000, 0, "0910", 1200, 8800, 8200, 6900, 4200),
        ("Everest Kashmiri Lal Mirch 100g", "एवरेस्ट लाल मिर्च", "mirch, chilli powder, lal mirch", "8901786112233", None, 100, "box 100g", "carton", 2000, 0, "0910", 800, 9800, 9200, 7800, 3100),
        ("Catch Jeera Whole 200g", "कैच जीरा 200 ग्राम", "jeera, cumin seeds", "8901192112233", None, 200, "pkt 200g", "carton", 4000, 0, "0910", 1000, 14500, 13600, 11800, 2800),
        ("Amul Butter Pasteurized 500g", "अमूल मक्खन 500 ग्राम", "makkhan, amul butter", "8901262011118", None, 500, "pack 500g", "box", 10000, 0, "0405", 2000, 29500, 28500, 25500, 6500),
        ("Vim Dishwash Bar 3-Pack", "विम बर्तन साबुन", "vim bar, bartan sabun", "8901030711114", None, 1, "3-pack", "case", 24, 0, "3402", 8, 6000, 5600, 4700, 36),
        ("Harpic Toilet Cleaner 1L", "हार्पिक 1 लीटर", "harpic, toilet cleaner", "8901396334455", None, 1, "bottle 1L", "case", 12, 0, "3402", 4, 21500, 19800, 16800, 16),
        ("Haldiram Aloo Bhujia 400g", "हल्दीराम आलू भुजिया", "bhujia, namkeen, haldiram", "8904063211125", None, 1, "pkt 400g", "carton", 20, 0, "1905", 8, 11000, 10200, 8600, 28),
        ("Loose Kabuli Chana", "खुला काबुली चना", "chole, kabuli chana, white chana", None, None, 1000, "kg", "sack 30kg", 30000, 1, "0713-L", 8000, 15000, 14200, 12500, 22000),
        ("Britannia Whole Wheat Bread", "ब्राउन ब्रेड", "bread, pav, whole wheat", "8901063901122", None, 1, "loaf", "crate", 12, 0, "1905", 10, 5500, 5500, 4800, 8),  # intentionally low stock to demonstrate alert!
    ]

    prod_ids: dict[str, int] = {}
    batch_ids: dict[str, int] = {}
    prod_prices: dict[int, tuple[int, int]] = {}  # pid -> (base_qty_bu, sell_price_paise)

    for spec in products_spec:
        name, hi, aliases, barcode, sg_id, bq, su, pu, pf, loose, hsn, reord, mrp, sp, cp, open_bu = spec
        cur = conn.execute(
            """
            INSERT INTO products (
                name, hindi_name, aliases, barcode, staple_group_id, base_qty_bu,
                sell_unit, purchase_unit, purchase_factor_bu, is_loose, hsn, reorder_level_bu, active, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (name, hi, aliases, barcode, sg_id, bq, su, pu, pf, loose, hsn, reord, created_at_iso),
        )
        pid = cur.lastrowid
        prod_ids[name] = pid
        bcur = conn.execute(
            "INSERT INTO batches (product_id, mrp_paise, sell_price_paise, cost_price_paise, active) VALUES (?, ?, ?, ?, 1)",
            (pid, mrp, sp, cp),
        )
        bid = bcur.lastrowid
        batch_ids[name] = bid
        prod_prices[pid] = (bq, sp)
        conn.execute(
            "INSERT INTO stock_movements (product_id, batch_id, qty_bu, reason, note, at, by_user_id) VALUES (?, ?, ?, 'opening', 'Opening inventory', ?, 1)",
            (pid, bid, open_bu, created_at_iso),
        )

        # Add a second MRP batch for Surf Excel 1kg and Tata Tea Gold 500g to demonstrate multi-MRP quick-pick
        if name in ("Surf Excel Easy Wash 1kg", "Tata Tea Gold 500g"):
            conn.execute(
                "INSERT INTO batches (product_id, mrp_paise, sell_price_paise, cost_price_paise, active) VALUES (?, ?, ?, ?, 1)",
                (pid, mrp + 1000, sp + 700, cp + 500),
            )
    return prod_ids, batch_ids, prod_prices


def seed_custom_store(
    conn: sqlite3.Connection,
    *,
    store_id: str,
    owner_uid: str,
    name: str,
    owner_name: str,
    phone: str,
    address: str,
    state_code: str = "08",
    gstin: str = "",
    tax_mode: str = "regular",
    upi_vpa: str = "",
    lang: str = "hinglish",
    delivery_enabled: bool = True,
    seed_sample_catalog: bool = True,
    owner_pin: str = "1234",
    helper_pin: str = "0000",
) -> None:
    """Initialize a brand-new isolated Kirana store workspace for a Google-authenticated owner."""
    now = _iso(0)
    store_salt = hashlib.sha256(f"kp:{owner_uid}:{store_id}".encode("utf-8")).hexdigest()[:24]
    rec_key = backup.generate_recovery_key()
    rec_hash = backup.hash_recovery_key(rec_key, store_salt)
    grievance_contact = f"{owner_name} ({phone})"

    conn.execute(
        """
        INSERT INTO store (
            id, name, owner_name, address, phone, state_code, gstin, tax_mode, upi_vpa, lang,
            grievance_contact, delivery_enabled, lookahead_days, holdout_pct,
            quiet_start_hour, quiet_end_hour, quiet_override_for_demo,
            max_nudges_per_month, min_days_between_nudges, store_salt,
            onboarding_completed, recovery_key_hash, recovery_key_verified, encryption_passphrase_hint
        ) VALUES (
            1, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            ?, ?, 7, 15,
            21, 9, 0,
            2, 14, ?,
            1, ?, 0, ''
        )
        """,
        (
            name,
            owner_name,
            address,
            phone,
            state_code,
            gstin,
            tax_mode,
            upi_vpa,
            lang,
            grievance_contact,
            1 if delivery_enabled else 0,
            store_salt,
            rec_hash,
        ),
    )

    conn.execute(
        "INSERT INTO users (id, name, role, pin_hash, active, created_at) VALUES (1, ?, 'owner', ?, 1, ?)",
        (owner_name, billing.hash_pin(owner_pin, f"{store_id}-u1"), now),
    )
    conn.execute(
        "INSERT INTO users (id, name, role, pin_hash, active, created_at) VALUES (2, 'Counter Helper', 'helper', ?, 1, ?)",
        (billing.hash_pin(helper_pin, f"{store_id}-u2"), now),
    )

    key_id = f"KP-OSS-{store_id[:10].upper()}"
    sig = hashlib.sha256(f"{key_id}:{store_salt}".encode("utf-8")).hexdigest()
    conn.execute(
        """
        INSERT INTO licence (id, key_id, edition, fingerprint, issued_to, transfers_used, transfers_max, updates_until, statutory_updates, signature_hex)
        VALUES (1, ?, 'Open Source MIT', ?, ?, 0, 99, 'Perpetual', 'Lifetime Free', ?)
        """,
        (key_id, f"CLOUD-{store_salt[:12].upper()}", name, sig),
    )

    _seed_staple_groups_and_taxes(conn)
    if seed_sample_catalog:
        _seed_sample_products(conn, now)


def _run_seed(conn: sqlite3.Connection) -> None:
    store_salt = "kp-jaipur-sharma-2026-salt"
    recovery_key = "KP-7429-SHARMA-8814"
    rec_hash = backup.hash_recovery_key(recovery_key, store_salt)

    conn.execute(
        """
        INSERT INTO store (
            id, name, owner_name, address, phone, state_code, gstin, tax_mode, upi_vpa, lang,
            grievance_contact, delivery_enabled, lookahead_days, holdout_pct,
            quiet_start_hour, quiet_end_hour, quiet_override_for_demo,
            max_nudges_per_month, min_days_between_nudges, store_salt,
            onboarding_completed, recovery_key_hash, recovery_key_verified, encryption_passphrase_hint
        ) VALUES (
            1, 'Sharma Kirana & General Store', 'Ramesh Sharma',
            'Shop 14, Sector 4 Market, Malviya Nagar, Jaipur 302017', '9829011223',
            '08', '08AABCS1429B1Z5', 'regular', 'sharmakirana@okaxis', 'hinglish',
            'Ramesh Sharma (+91-9829011223)', 1, 7, 15,
            21, 9, 1,
            2, 14, ?,
            1, ?, 1, 'Store birth year + shop PIN'
        )
        """,
        (store_salt, rec_hash),
    )

    now = _iso(0)
    conn.execute(
        "INSERT INTO users (id, name, role, pin_hash, active, created_at) VALUES (1, 'Ramesh Sharma', 'owner', ?, 1, ?)",
        (billing.hash_pin("1234", "usr1"), now),
    )
    conn.execute(
        "INSERT INTO users (id, name, role, pin_hash, active, created_at) VALUES (2, 'Aman Verma', 'helper', ?, 1, ?)",
        (billing.hash_pin("0000", "usr2"), now),
    )

    sig = hashlib.sha256(f"KP-2026-JPR-0041:{store_salt}".encode()).hexdigest()
    conn.execute(
        """
        INSERT INTO licence (id, key_id, edition, fingerprint, issued_to, transfers_used, transfers_max, updates_until, statutory_updates, signature_hex)
        VALUES (1, 'KP-2026-JPR-0041', 'Standard Perpetual', 'DEV-LOCAL-WIN11-001', 'Sharma Kirana & General Store', 0, 2, '2028-12-07', 'Lifetime Free', ?)
        """,
        (sig,),
    )

    _seed_staple_groups_and_taxes(conn)
    prod_ids, batch_ids, prod_prices = _seed_sample_products(conn, _iso(150))

    # Suppliers & Purchases
    suppliers = [
        ("Mahaveer Wholesale Mandi", "08AAACM2211D1Z2", "9414012345", "Kukerkheda Anaj Mandi, Jaipur"),
        ("Rajputana FMCG Distributors", "08AABCR8844K1Z9", "9829054321", "Vishwakarma Industrial Area, Jaipur"),
        ("Jaipur Dairy & Cold Chain", "08AAACJ3321L1Z4", "9799011122", "JLN Marg, Jaipur"),
        ("Bansal Soap & Home Care Agency", "08AABCB4455M1Z1", "9314567890", "Sanganer Road, Jaipur"),
        ("Shree Ganesh Oil Mill", "08AAACS9912P1Z8", "9828122334", "Bassi Road, Jaipur"),
    ]
    for s in suppliers:
        conn.execute("INSERT INTO suppliers (name, gstin, phone, address) VALUES (?, ?, ?, ?)", s)

    p_cur = conn.execute(
        "INSERT INTO purchases (supplier_id, invoice_no, invoice_date, total_paise, tax_paise, created_at, by_user_id) VALUES (1, 'MVM-26-884', ?, 1850000, 0, ?, 1)",
        (_date_n_days_ago(12), _iso(12)),
    )
    conn.execute(
        "INSERT INTO purchase_lines (purchase_id, product_id, batch_id, qty_bu, unit_cost_paise, tax_rate_bp, line_total_paise) VALUES (?, ?, ?, 50000, 4100, 0, 205000)",
        (p_cur.lastrowid, prod_ids["Loose Sugar (Khula Cheeni)"], batch_ids["Loose Sugar (Khula Cheeni)"]),
    )

    # 30 Regular Households across segments
    # tuple: (name, primary_phone, alt_phones, fam_size, lang, addr, cred_lim_p, tags, deliv_ok, gstin, status, manual_ration_day)
    households_spec = [
        # 8 Monthly Ration buyers (buy 2nd-6th of month)
        ("Priya Sharma", "9829100001", ["9829100901"], 4, "hindi", "B-42 Malviya Nagar", 800000, ["monthly-ration", "regular"], 1, None, "active", None),
        ("Sunita Agarwal", "9829100002", ["9829100902"], 5, "hindi", "C-18 Sector 4", 1000000, ["monthly-ration", "udhaar"], 1, None, "active", None),
        ("Rajeshwar Verma", "9829100003", [], 4, "hinglish", "D-77 Gaurav Nagar", 600000, ["monthly-ration"], 1, None, "active", None),
        ("Kavita Joshi", "9829100004", ["9829100904"], 3, "hindi", "A-12 Model Town", 500000, ["monthly-ration"], 1, None, "active", None),
        ("Mahesh Pareek", "9829100005", [], 6, "hindi", "E-9 Pradhan Marg", 1200000, ["monthly-ration", "joint-family"], 1, None, "active", None),
        ("Anjali Kulkarni", "9829100006", [], 3, "marathi", "F-202 Pearl Residency", 500000, ["monthly-ration"], 1, None, "active", None),
        ("Suresh Rathore", "9829100007", [], 4, "hindi", "G-14 Satkar Colony", 700000, ["monthly-ration", "udhaar"], 0, None, "active", None),
        ("Meenakshi Reddy", "9829100008", [], 4, "telugu", "H-304 Sunshine Apts", 500000, ["monthly-ration"], 1, None, "active", None),

        # 14 Regular cycle buyers timed so ~10 are DUE in the next 0..7 days!
        ("Neha Kapoor", "9829100009", ["9829100909"], 4, "hinglish", "A-101 Silver Oak", 500000, ["regular", "top-20"], 1, None, "active", None),
        ("Vikram Singh", "9829100010", [], 4, "hindi", "B-19 Sector 3", 600000, ["regular", "udhaar"], 1, None, "active", None),
        ("Pooja Saxena", "9829100011", [], 3, "english", "C-401 Emerald Enclave", 400000, ["regular"], 1, None, "active", None),
        ("Deepak Goyal", "9829100012", ["9829100912"], 5, "hindi", "D-8 Sector 5", 900000, ["regular", "udhaar"], 1, None, "active", None),
        ("Rekha Meena", "9829100013", [], 4, "hindi", "E-55 Kaveri Path", 500000, ["regular"], 1, None, "active", None),
        ("Amitabh Tiwari", "9829100014", [], 3, "hinglish", "F-11 Shanti Nagar", 500000, ["regular"], 0, None, "active", None),
        ("Seema Bhatia", "9829100015", [], 4, "hindi", "G-89 Sector 4", 500000, ["regular"], 1, None, "active", None),
        ("Harish Khandelwal", "9829100016", [], 5, "hindi", "H-22 Sector 6", 700000, ["regular", "udhaar"], 1, None, "active", None),
        ("Nandini Mishra", "9829100017", [], 3, "hindi", "J-302 Lotus Towers", 400000, ["regular"], 1, None, "active", None),
        ("Gaurav Chaudhary", "9829100018", [], 4, "hinglish", "K-14 Sector 2", 500000, ["regular"], 1, None, "active", None),
        ("Ritu Malhotra", "9829100019", [], 2, "english", "L-105 Palm Court", 400000, ["regular"], 1, None, "active", None),
        ("Prakash Jain", "9829100020", [], 5, "hindi", "M-9 Mahaveer Nagar", 800000, ["regular", "udhaar"], 1, None, "active", None),
        ("Shalini Dubey", "9829100021", [], 3, "hindi", "N-41 Sector 7", 500000, ["regular"], 1, None, "active", None),
        ("Karan Mehra", "9829100022", [], 4, "hinglish", "P-16 Model Town", 500000, ["regular"], 1, None, "active", None),

        # 4 Leaking households (regular history, then silent for >45 days)
        ("Rohit Bansal", "9829100023", [], 4, "hinglish", "Q-77 Sector 4", 500000, ["leakage-risk"], 1, None, "active", None),
        ("Vandana Sharma", "9829100024", [], 4, "hindi", "R-12 Gaurav Nagar", 500000, ["leakage-risk"], 1, None, "active", None),
        ("Tarun Mathur", "9829100025", [], 3, "english", "S-503 Green Park", 500000, ["leakage-risk"], 1, None, "active", None),
        ("Geeta Rathore", "9829100026", [], 5, "hindi", "T-24 Sector 5", 500000, ["leakage-risk"], 1, None, "active", None),

        # 2 B2B buyers with GSTINs (for testing DPDP erasure 72-mo B2B retention)
        ("Gupta Chai Stall", "9829100027", [], 2, "hindi", "Near GT Central Gate", 1000000, ["b2b", "bulk"], 0, "08AAACG9911Q1Z3", "active", None),
        ("Saini Tiffin Centre", "9829100028", [], 4, "hindi", "Behind Apex Mall", 1200000, ["b2b", "bulk"], 1, "08AABCS7721R1Z9", "active", None),

        # 2 Opted-out households
        ("Manoj Chauhan", "9829100029", [], 3, "hindi", "U-8 Sector 3", 500000, ["opted-out"], 0, None, "opted_out", None),
        ("Alka Bhargava", "9829100030", [], 3, "english", "V-102 Residency", 500000, ["opted-out"], 0, None, "opted_out", None),
    ]

    hh_ids: list[int] = []
    for spec in households_spec:
        name, p_phone, alts, fsize, lang, addr, clim, tags, deliv, gstin, status, mrd = spec
        cur = conn.execute(
            """
            INSERT INTO households (
                name, family_size, lang, address_note, credit_limit_paise, tags_json,
                delivery_ok, buyer_gstin, status, manual_ration_day, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (name, fsize, lang, addr, clim, json.dumps(tags), deliv, gstin, status, mrd, _iso(150)),
        )
        hh_id = cur.lastrowid
        hh_ids.append(hh_id)
        conn.execute(
            "INSERT INTO household_phones (phone, household_id, is_primary, label) VALUES (?, ?, 1, 'primary')",
            (p_phone, hh_id),
        )
        for idx, ap in enumerate(alts):
            conn.execute(
                "INSERT INTO household_phones (phone, household_id, is_primary, label) VALUES (?, ?, 0, ?)",
                (ap, hh_id, f"family-{idx+1}"),
            )
        conn.execute(
            "INSERT INTO consents (household_id, purpose, action, notice_version, at, by_user_id) VALUES (?, 'billing_notice', 'grant', ?, ?, 1)",
            (hh_id, DPDP_NOTICE_VERSION, _iso(150)),
        )
        conn.execute(
            "INSERT INTO consents (household_id, purpose, action, notice_version, at, by_user_id) VALUES (?, 'wa_reminders', ?, ?, ?, 1)",
            (hh_id, "withdraw" if status == "opted_out" else "grant", DPDP_NOTICE_VERSION, _iso(145)),
        )

    # Helper to create historical bills cleanly
    rng = random.Random(20261207)
    today_dt = datetime.now(timezone.utc).date()

    def _insert_hist_bill(hh_idx: int, days_ago: int, sku_qtys: list[tuple[str, int]], pay_mode: str = "upi") -> int:
        hh_id = hh_ids[hh_idx]
        hh_row = conn.execute("SELECT name, buyer_gstin FROM households WHERE id = ?", (hh_id,)).fetchone()
        ts = _iso(days_ago, hour=rng.choice([9, 10, 11, 17, 18, 19]), minute=rng.randint(0, 55))
        bill_date = ts[:10]
        dt_obj = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        series_id, bill_no = billing.next_bill_number(conn, "KP", dt_obj)

        subtotal = 0
        tax_total = 0
        lines_data = []
        for sku_name, qty_bu in sku_qtys:
            pid = prod_ids[sku_name]
            bid = batch_ids[sku_name]
            prod = conn.execute("SELECT hsn FROM products WHERE id = ?", (pid,)).fetchone()
            bq, unit_p = prod_prices[pid]
            gross = round(qty_bu * unit_p / bq)
            rate_bp = billing.get_effective_tax_rate_bp(conn, prod["hsn"], bill_date)
            tax_p = round(gross * rate_bp / (10000 + rate_bp)) if rate_bp > 0 else 0
            subtotal += gross - tax_p
            tax_total += tax_p
            lines_data.append((pid, bid, sku_name, prod["hsn"], qty_bu, unit_p, rate_bp, tax_p, gross))

        raw_tot = subtotal + tax_total
        tot = round(raw_tot / 100) * 100
        rnd = tot - raw_tot
        cash_p = tot if pay_mode == "cash" else 0
        upi_p = tot if pay_mode == "upi" else 0
        udh_p = tot if pay_mode == "udhaar" else 0

        b_cur = conn.execute(
            """
            INSERT INTO bills (
                series_id, bill_no, household_id, buyer_gstin_snapshot, buyer_name_snapshot,
                tax_mode, subtotal_paise, discount_paise, tax_paise, cgst_paise, sgst_paise,
                roundoff_paise, total_paise, cash_paise, upi_paise, udhaar_paise,
                status, created_at, by_user_id
            ) VALUES (?, ?, ?, ?, ?, 'regular', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, 2)
            """,
            (series_id, bill_no, hh_id, hh_row["buyer_gstin"], hh_row["name"], subtotal, tax_total, tax_total // 2, tax_total - (tax_total // 2), rnd, tot, cash_p, upi_p, udh_p, ts),
        )
        bid_new = b_cur.lastrowid
        for pid, bat_id, sname, hsn, qbu, up, rbp, tp, ltot in lines_data:
            conn.execute(
                """
                INSERT INTO bill_lines (bill_id, product_id, batch_id, product_name_snapshot, hsn_snapshot, qty_bu, unit_price_paise, tax_rate_bp, tax_paise, line_total_paise)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (bid_new, pid, bat_id, sname, hsn, qbu, up, rbp, tp, ltot),
            )
            conn.execute(
                "INSERT INTO stock_movements (product_id, batch_id, qty_bu, reason, note, ref_type, ref_id, at, by_user_id) VALUES (?, ?, ?, 'sale', ?, 'bill', ?, ?, 2)",
                (pid, bat_id, -qbu, f"Bill {bill_no}", bid_new, ts),
            )
        if cash_p > 0:
            conn.execute("INSERT INTO payments (bill_id, household_id, mode, amount_paise, reference, confirmed_by_user_id, at) VALUES (?, ?, 'cash', ?, ?, 2, ?)", (bid_new, hh_id, cash_p, bill_no, ts))
        if upi_p > 0:
            conn.execute("INSERT INTO payments (bill_id, household_id, mode, amount_paise, reference, confirmed_by_user_id, at) VALUES (?, ?, 'upi', ?, ?, 2, ?)", (bid_new, hh_id, upi_p, bill_no, ts))
        if udh_p > 0:
            conn.execute("INSERT INTO udhaar_ledger (household_id, bill_id, debit_paise, credit_paise, note, at) VALUES (?, ?, ?, 0, ?, ?)", (hh_id, bid_new, udh_p, f"Bill {bill_no}", ts))
        return bid_new

    # 1. Seed Monthly Ration households (indices 0..7) buying around 3rd-6th of each of past 4 months
    ration_baskets = [
        [("Madhur Pure Sugar 1kg", 2000), ("Aashirvaad Shudh Chakki Atta 10kg", 10000), ("Fortune Kachi Ghani Mustard Oil 1L", 1000), ("Loose Toor / Arhar Dal", 1000), ("Tata Salt Iodized 1kg", 1000)],
        [("Loose Sugar (Khula Cheeni)", 2000), ("Fortune Chakki Fresh Atta 10kg", 10000), ("Fortune Sunlite Refined Oil 1L", 2000), ("India Gate Basmati Rice 5kg", 5000), ("Surf Excel Easy Wash 1kg", 1000)],
    ]
    for hh_i in range(8):
        basket = ration_baskets[hh_i % 2]
        pay_mode = "udhaar" if hh_i in (1, 6) else "upi"
        # Put bills around day 4..6 of each of the last 4 months
        target_dom = 4 + (hh_i % 3)
        for m_back in (4, 3, 2, 1):
            yr = today_dt.year
            mo = today_dt.month - m_back
            while mo <= 0:
                mo += 12
                yr -= 1
            bdate = datetime(yr, mo, target_dom, tzinfo=timezone.utc).date()
            d_ago = (today_dt - bdate).days
            if d_ago >= 1:
                _insert_hist_bill(hh_i, d_ago, basket, pay_mode=pay_mode if m_back == 1 else rng.choice(["upi", "cash"]))

    # 2. Seed Regular cycle buyers (indices 8..21) so ~10 households land DUE within [today, today + 6d]!
    cycle_configs = [
        (8, 22, [("Madhur Pure Sugar 1kg", 2000), ("Tata Tea Gold 500g", 500), ("Fortune Kachi Ghani Mustard Oil 1L", 1000)], "upi"),
        (9, 24, [("Loose Sugar (Khula Cheeni)", 2000), ("Aashirvaad Shudh Chakki Atta 10kg", 10000), ("Loose Toor / Arhar Dal", 1000)], "udhaar"),
        (10, 20, [("Saffola Gold Cooking Oil 1L", 1000), ("Daawat Rozana Basmati 1kg", 2000), ("Surf Excel Easy Wash 1kg", 1000)], "upi"),
        (11, 25, [("Loose Sugar (Khula Cheeni)", 3000), ("Fortune Sunlite Refined Oil 1L", 2000), ("Dettol Original Soap 4x125g Pack", 4)], "udhaar"),
        (12, 21, [("Aashirvaad Chakki Atta 5kg", 5000), ("Loose Yellow Moong Dal", 1000), ("Brooke Bond Red Label Tea 500g", 500)], "cash"),
        (13, 26, [("Madhur Pure Sugar 1kg", 2000), ("Dhara Kachi Ghani Mustard Oil 1L", 1000), ("Tata Sampann Unpolished Toor Dal 1kg", 1000)], "upi"),
        (14, 19, [("Loose Kolam / Parmal Rice", 3000), ("Fortune Besan 1kg", 1000), ("Tide Plus Detergent 1kg", 1000)], "cash"),
        (15, 23, [("Amul Pure Desi Ghee 1L", 1000), ("Aashirvaad Shudh Chakki Atta 10kg", 10000), ("Loose Sugar (Khula Cheeni)", 2000)], "udhaar"),
        (16, 18, [("Loose Thick Poha", 1000), ("Rajdhani Suji / Rava 500g", 500), ("Parle-G Gold Biscuit Family Pack", 2)], "upi"),
        (17, 27, [("Fortune Kachi Ghani Mustard Oil 1L", 1000), ("Loose Chana Dal", 1000), ("Lux Velvet Glow Soap 4x100g", 4)], "cash"),
        # Indices 18..21 bought recently so they are status='ok' (not due yet)
        (18, 25, [("Madhur Pure Sugar 1kg", 1000), ("Nescafe Classic Jar 90g", 90)], "upi"),
        (19, 28, [("India Gate Basmati Rice 5kg", 5000), ("Amul Pure Desi Ghee 1L", 1000)], "udhaar"),
        (20, 22, [("Colgate Strong Teeth 200g", 1), ("Tata Tea Gold 500g", 500)], "upi"),
        (21, 24, [("Loose Sugar (Khula Cheeni)", 2000), ("Fortune Sunlite Refined Oil 1L", 1000)], "cash"),
    ]
    for hh_i, cyc, items, pmode in cycle_configs:
        # Target last purchase so next predicted date lands in +0..+5 days for 8..17, and +12..+18 days for 18..21
        if hh_i <= 17:
            days_until_due = (hh_i - 8) % 6  # 0..5 days from today
            last_ago = cyc - days_until_due
        else:
            last_ago = 6 + (hh_i - 18) * 2
        # Build 5 historical cycles going backward
        ages = [last_ago + k * cyc + rng.randint(-1, 1) for k in range(5)]
        for idx_a, ag in enumerate(reversed(ages)):
            if ag <= 145:
                _insert_hist_bill(hh_i, ag, items, pay_mode=pmode if idx_a >= 3 else rng.choice(["upi", "cash"]))

    # 3. Leaking households (indices 22..25): regular 20-day buyers whose last purchase was 46-60 days ago!
    for idx_l, hh_i in enumerate(range(22, 26)):
        cyc = 20
        start_ago = 46 + idx_l * 4
        for k in range(4):
            _insert_hist_bill(
                hh_i,
                start_ago + k * cyc,
                [("Loose Sugar (Khula Cheeni)", 2000), ("Fortune Kachi Ghani Mustard Oil 1L", 1000), ("Aashirvaad Chakki Atta 5kg", 5000)],
                pay_mode="cash",
            )

    # 4. B2B buyers (indices 26, 27)
    _insert_hist_bill(26, 18, [("Loose Sugar (Khula Cheeni)", 10000), ("Tata Tea Gold 500g", 2000), ("Amul Gold Full Cream Milk 1L", 6000)], "upi")
    _insert_hist_bill(26, 5, [("Loose Sugar (Khula Cheeni)", 10000), ("Tata Tea Gold 500g", 2000)], "upi")
    _insert_hist_bill(27, 14, [("Loose MP Sharbati Atta", 25000), ("Fortune Sunlite Refined Oil 1L", 5000), ("Loose Toor / Arhar Dal", 5000)], "upi")
    _insert_hist_bill(27, 2, [("Loose MP Sharbati Atta", 25000), ("Saras Fresh Paneer 200g", 2000)], "upi")

    # 5. Today's counter bills (for realistic Daily Close on day 0)
    _insert_hist_bill(18, 0, [("Amul Gold Full Cream Milk 1L", 2000), ("Parle-G Gold Biscuit Family Pack", 2)], "cash")
    _insert_hist_bill(19, 0, [("Saras Fresh Paneer 200g", 400), ("Maggi 2-Minute Noodles 4-Pack", 1)], "upi")

    # Add an older 35-day-old udhaar bill + partial payment so Udhaar Aging spans 0-15, 16-30, and 30+ buckets
    _insert_hist_bill(1, 36, [("Madhur Pure Sugar 5kg", 5000), ("Amul Pure Desi Ghee 1L", 1000)], "udhaar")
    _insert_hist_bill(9, 21, [("India Gate Basmati Rice 5kg", 5000)], "udhaar")
    # Partial settlement on Sunita Agarwal
    conn.execute("INSERT INTO payments (household_id, mode, amount_paise, reference, confirmed_by_user_id, at) VALUES (?, 'udhaar_settle', 50000, 'UPI-PARTIAL', 1, ?)", (hh_ids[1], _iso(8)))
    conn.execute("INSERT INTO udhaar_ledger (household_id, payment_id, debit_paise, credit_paise, note, at) VALUES (?, last_insert_rowid(), 0, 50000, 'Partial UPI payment', ?)", (hh_ids[1], _iso(8)))

    # 6. Historical resolved due_events + nudges over past 140 days (deterministic 15% SHA-256 holdout)
    # Gives Lift Dashboard immediate real statistics (~72% treatment vs ~55% holdout) that update live as new bills arrive
    for w_idx in range(1, 11):
        days_ago = w_idx * 12 + 10
        pred_date = _date_n_days_ago(days_ago)
        cycle_id = f"HIST-{w_idx:02d}"
        for hh_i in range(0, 22):
            if (hh_i + w_idx) % 2 != 0:
                continue
            hh_id = hh_ids[hh_i]
            arm = replenishment.assign_holdout_arm(hh_id, cycle_id, store_salt, 15)
            # Treatment has ~73% repurchase rate; holdout has ~53% repurchase rate (deterministic hash)
            h_val = int(hashlib.sha256(f"outcome:{hh_id}:{cycle_id}".encode()).hexdigest()[:8], 16) % 100
            bought = (h_val < 74) if arm == "treatment" else (h_val < 53)
            outcome = "bought" if bought else "missed"
            est_val = rng.choice([28500, 34000, 42000, 51000])
            basket_json = json.dumps([{"staple_group_id": "STAPLE_SUGAR", "canonical_name": "Sugar", "suggested_qty_bu": 2000, "base_unit": "g"}])
            de_cur = conn.execute(
                """
                INSERT INTO due_events (
                    household_id, due_cycle_id, groups_json, basket_json, predicted_date,
                    estimated_value_paise, confidence, arm, status, outcome, created_at, resolved_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'high', ?, 'resolved', ?, ?, ?)
                """,
                (hh_id, cycle_id, json.dumps(["STAPLE_SUGAR", "STAPLE_OIL_MUSTARD"]), basket_json, pred_date, est_val, arm, outcome, _iso(days_ago + 7), _iso(max(1, days_ago - 3))),
            )
            if arm == "treatment":
                conn.execute(
                    """
                    INSERT INTO nudges (due_event_id, household_id, kind, template_id, message_text, channel, sent_at, by_user_id)
                    VALUES (?, ?, 'replenishment', 'replenishment_delivery_hi', 'Namaste ji, ration reminder', 'wa_deeplink', ?, 1)
                    """,
                    (de_cur.lastrowid, hh_id, _iso(days_ago + 6, hour=9, minute=30)),
                )

    # 7. Run replenishment engine to populate live predictions & active Morning Queue!
    replenishment.compute_all_predictions(conn)

    # 8. Seed 2 sample Pending Orders ("Order aaya") so the Pending Orders tab is immediately populated
    conn.execute(
        """
        INSERT INTO orders (household_id, items_json, delivery_slot, note, status, created_at, updated_at)
        VALUES (?, ?, 'Morning 9-11 AM', 'Replied HAAN on WhatsApp', 'new', ?, ?)
        """,
        (
            hh_ids[8],
            json.dumps([
                {"product_id": prod_ids["Madhur Pure Sugar 1kg"], "product_name": "Madhur Pure Sugar 1kg", "qty_bu": 2000},
                {"product_id": prod_ids["Tata Tea Gold 500g"], "product_name": "Tata Tea Gold 500g", "qty_bu": 500},
            ]),
            _iso(0, hour=8, minute=40),
            _iso(0, hour=8, minute=40),
        ),
    )
    conn.execute(
        """
        INSERT INTO orders (household_id, items_json, delivery_slot, note, status, created_at, updated_at)
        VALUES (?, ?, 'Evening 5-7 PM', 'Packed at counter', 'packed', ?, ?)
        """,
        (
            hh_ids[0],
            json.dumps([
                {"product_id": prod_ids["Aashirvaad Shudh Chakki Atta 10kg"], "product_name": "Aashirvaad Shudh Chakki Atta 10kg", "qty_bu": 10000},
                {"product_id": prod_ids["Fortune Kachi Ghani Mustard Oil 1L"], "product_name": "Fortune Kachi Ghani Mustard Oil 1L", "qty_bu": 1000},
            ]),
            _iso(0, hour=9, minute=10),
            _iso(0, hour=9, minute=25),
        ),
    )
