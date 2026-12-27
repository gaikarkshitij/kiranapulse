from __future__ import annotations

import hashlib
import re
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from .config import DB_PATH, STORES_DIR, ensure_directories

_STORE_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{3,47}$")

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS store (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    address TEXT NOT NULL,
    phone TEXT NOT NULL,
    state_code TEXT NOT NULL DEFAULT '08',
    gstin TEXT DEFAULT '',
    tax_mode TEXT NOT NULL DEFAULT 'regular' CHECK (tax_mode IN ('unregistered', 'composition', 'regular')),
    upi_vpa TEXT NOT NULL DEFAULT '',
    lang TEXT NOT NULL DEFAULT 'hinglish',
    grievance_contact TEXT NOT NULL DEFAULT '',
    delivery_enabled INTEGER NOT NULL DEFAULT 1,
    lookahead_days INTEGER NOT NULL DEFAULT 7,
    holdout_pct INTEGER NOT NULL DEFAULT 15 CHECK (holdout_pct >= 5 AND holdout_pct <= 50),
    quiet_start_hour INTEGER NOT NULL DEFAULT 21,
    quiet_end_hour INTEGER NOT NULL DEFAULT 9,
    quiet_override_for_demo INTEGER NOT NULL DEFAULT 0,
    max_nudges_per_month INTEGER NOT NULL DEFAULT 2,
    min_days_between_nudges INTEGER NOT NULL DEFAULT 14,
    store_salt TEXT NOT NULL,
    onboarding_completed INTEGER NOT NULL DEFAULT 1,
    recovery_key_hash TEXT NOT NULL DEFAULT '',
    recovery_key_verified INTEGER NOT NULL DEFAULT 0,
    encryption_passphrase_hint TEXT NOT NULL DEFAULT '',
    last_backup_at TEXT DEFAULT '',
    ai_preferred_model TEXT NOT NULL DEFAULT 'litert-community/gemma-4-E2B-it-litert-lm',
    ai_preferred_runtime TEXT NOT NULL DEFAULT 'auto',
    ai_litert_server_url TEXT NOT NULL DEFAULT 'http://127.0.0.1:9379',
    ai_enable_thinking INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('owner', 'helper')),
    pin_hash TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS households (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    family_size INTEGER DEFAULT NULL,
    lang TEXT NOT NULL DEFAULT 'hindi',
    address_note TEXT NOT NULL DEFAULT '',
    credit_limit_paise INTEGER NOT NULL DEFAULT 500000,
    tags_json TEXT NOT NULL DEFAULT '[]',
    delivery_ok INTEGER NOT NULL DEFAULT 1,
    buyer_gstin TEXT DEFAULT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'opted_out', 'anonymized')),
    manual_ration_day INTEGER DEFAULT NULL,
    paused_until TEXT DEFAULT NULL,
    suppress_until TEXT DEFAULT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS household_phones (
    phone TEXT PRIMARY KEY,
    household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
    is_primary INTEGER NOT NULL DEFAULT 0,
    label TEXT NOT NULL DEFAULT 'primary'
);

CREATE TABLE IF NOT EXISTS consents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    household_id INTEGER NOT NULL REFERENCES households(id),
    purpose TEXT NOT NULL CHECK (purpose IN ('billing_notice', 'wa_reminders')),
    action TEXT NOT NULL CHECK (action IN ('grant', 'withdraw')),
    notice_version TEXT NOT NULL,
    at TEXT NOT NULL,
    by_user_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS staple_groups (
    id TEXT PRIMARY KEY,
    canonical_name TEXT NOT NULL,
    hindi_name TEXT NOT NULL,
    base_unit TEXT NOT NULL CHECK (base_unit IN ('g', 'ml', 'count')),
    default_cycle_days INTEGER NOT NULL DEFAULT 30,
    default_qty_bu INTEGER NOT NULL DEFAULT 1000
);

CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    hindi_name TEXT NOT NULL DEFAULT '',
    aliases TEXT NOT NULL DEFAULT '',
    barcode TEXT DEFAULT NULL,
    staple_group_id TEXT REFERENCES staple_groups(id),
    base_qty_bu INTEGER NOT NULL DEFAULT 1000,
    sell_unit TEXT NOT NULL DEFAULT 'kg',
    purchase_unit TEXT NOT NULL DEFAULT 'bag',
    purchase_factor_bu INTEGER NOT NULL DEFAULT 10000,
    is_loose INTEGER NOT NULL DEFAULT 0,
    hsn TEXT NOT NULL DEFAULT '1701',
    reorder_level_bu INTEGER NOT NULL DEFAULT 5000,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tax_rates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hsn TEXT NOT NULL,
    rate_bp INTEGER NOT NULL,
    cess_bp INTEGER NOT NULL DEFAULT 0,
    effective_from TEXT NOT NULL,
    effective_to TEXT DEFAULT NULL,
    description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS batches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id),
    mrp_paise INTEGER NOT NULL,
    sell_price_paise INTEGER NOT NULL,
    cost_price_paise INTEGER NOT NULL DEFAULT 0,
    expiry_date TEXT DEFAULT NULL,
    active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS stock_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id INTEGER NOT NULL REFERENCES products(id),
    batch_id INTEGER REFERENCES batches(id),
    qty_bu INTEGER NOT NULL,
    reason TEXT NOT NULL CHECK (reason IN ('opening', 'sale', 'purchase', 'adjust', 'return', 'convert')),
    note TEXT NOT NULL DEFAULT '',
    ref_type TEXT DEFAULT NULL,
    ref_id INTEGER DEFAULT NULL,
    at TEXT NOT NULL,
    by_user_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    gstin TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
    invoice_no TEXT NOT NULL,
    invoice_date TEXT NOT NULL,
    total_paise INTEGER NOT NULL,
    tax_paise INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    by_user_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS purchase_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id),
    batch_id INTEGER REFERENCES batches(id),
    qty_bu INTEGER NOT NULL,
    unit_cost_paise INTEGER NOT NULL,
    tax_rate_bp INTEGER NOT NULL DEFAULT 0,
    line_total_paise INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS invoice_series (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fy TEXT NOT NULL,
    prefix TEXT NOT NULL,
    next_no INTEGER NOT NULL DEFAULT 1,
    UNIQUE(fy, prefix)
);

CREATE TABLE IF NOT EXISTS bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    series_id INTEGER REFERENCES invoice_series(id),
    bill_no TEXT NOT NULL UNIQUE,
    household_id INTEGER REFERENCES households(id),
    buyer_gstin_snapshot TEXT DEFAULT NULL,
    buyer_name_snapshot TEXT DEFAULT NULL,
    tax_mode TEXT NOT NULL,
    subtotal_paise INTEGER NOT NULL,
    discount_paise INTEGER NOT NULL DEFAULT 0,
    tax_paise INTEGER NOT NULL DEFAULT 0,
    cgst_paise INTEGER NOT NULL DEFAULT 0,
    sgst_paise INTEGER NOT NULL DEFAULT 0,
    roundoff_paise INTEGER NOT NULL DEFAULT 0,
    total_paise INTEGER NOT NULL,
    cash_paise INTEGER NOT NULL DEFAULT 0,
    upi_paise INTEGER NOT NULL DEFAULT 0,
    udhaar_paise INTEGER NOT NULL DEFAULT 0,
    source_nudge_id INTEGER DEFAULT NULL,
    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'returned', 'partial_return')),
    created_at TEXT NOT NULL,
    by_user_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS bill_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id),
    batch_id INTEGER REFERENCES batches(id),
    product_name_snapshot TEXT NOT NULL,
    hsn_snapshot TEXT NOT NULL,
    qty_bu INTEGER NOT NULL,
    unit_price_paise INTEGER NOT NULL,
    mrp_paise_snapshot INTEGER NOT NULL DEFAULT 0,
    tax_rate_bp INTEGER NOT NULL,
    tax_paise INTEGER NOT NULL,
    line_total_paise INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS parked_bills (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    household_id INTEGER REFERENCES households(id),
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    by_user_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bill_id INTEGER REFERENCES bills(id),
    household_id INTEGER REFERENCES households(id),
    mode TEXT NOT NULL CHECK (mode IN ('cash', 'upi', 'udhaar_settle', 'refund_cash', 'refund_upi')),
    amount_paise INTEGER NOT NULL,
    reference TEXT NOT NULL DEFAULT '',
    upi_ref TEXT NOT NULL DEFAULT '',
    utr TEXT NOT NULL DEFAULT '',
    reconciled INTEGER NOT NULL DEFAULT 0,
    reconciled_at TEXT DEFAULT NULL,
    reconciled_note TEXT NOT NULL DEFAULT '',
    confirmed_by_user_id INTEGER REFERENCES users(id),
    at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS upi_statement_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reconcile_date TEXT NOT NULL,
    txn_at TEXT NOT NULL DEFAULT '',
    utr TEXT NOT NULL DEFAULT '',
    reference TEXT NOT NULL DEFAULT '',
    payer_name TEXT NOT NULL DEFAULT '',
    amount_paise INTEGER NOT NULL,
    matched_payment_id INTEGER REFERENCES payments(id),
    match_status TEXT NOT NULL CHECK (match_status IN ('matched', 'unmatched_statement', 'duplicate')),
    match_reason TEXT NOT NULL DEFAULT '',
    imported_at TEXT NOT NULL,
    by_user_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS udhaar_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    household_id INTEGER NOT NULL REFERENCES households(id),
    bill_id INTEGER REFERENCES bills(id),
    payment_id INTEGER REFERENCES payments(id),
    return_id INTEGER DEFAULT NULL,
    debit_paise INTEGER NOT NULL DEFAULT 0,
    credit_paise INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS returns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    credit_note_no TEXT NOT NULL UNIQUE,
    original_bill_id INTEGER NOT NULL REFERENCES bills(id),
    household_id INTEGER REFERENCES households(id),
    refund_mode TEXT NOT NULL CHECK (refund_mode IN ('cash', 'upi', 'udhaar_credit')),
    subtotal_paise INTEGER NOT NULL,
    tax_paise INTEGER NOT NULL DEFAULT 0,
    total_paise INTEGER NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    by_user_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS return_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    return_id INTEGER NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
    bill_line_id INTEGER NOT NULL REFERENCES bill_lines(id),
    product_id INTEGER NOT NULL REFERENCES products(id),
    batch_id INTEGER REFERENCES batches(id),
    qty_bu INTEGER NOT NULL,
    tax_paise INTEGER NOT NULL DEFAULT 0,
    line_total_paise INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS predictions (
    household_id INTEGER NOT NULL REFERENCES households(id),
    staple_group_id TEXT NOT NULL REFERENCES staple_groups(id),
    method TEXT NOT NULL CHECK (method IN ('baseline', 'ration', 'manual')),
    predicted_date TEXT,
    cycle_days REAL,
    last_purchase_date TEXT,
    last_qty_bu INTEGER DEFAULT 0,
    valid_intervals INTEGER NOT NULL DEFAULT 0,
    long_gaps_filtered INTEGER NOT NULL DEFAULT 0,
    cv REAL DEFAULT NULL,
    confidence TEXT NOT NULL CHECK (confidence IN ('none', 'draft', 'low', 'medium', 'high')),
    status TEXT NOT NULL CHECK (status IN ('ok', 'due', 'possible_leakage', 'paused')),
    history_json TEXT NOT NULL DEFAULT '[]',
    computed_at TEXT NOT NULL,
    PRIMARY KEY (household_id, staple_group_id)
);

CREATE TABLE IF NOT EXISTS household_prediction_overrides (
    household_id INTEGER NOT NULL REFERENCES households(id),
    staple_group_id TEXT NOT NULL DEFAULT '*',
    paused INTEGER NOT NULL DEFAULT 0,
    manual_cycle_days INTEGER DEFAULT NULL,
    snoozed_until TEXT DEFAULT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (household_id, staple_group_id)
);

CREATE TABLE IF NOT EXISTS due_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    household_id INTEGER NOT NULL REFERENCES households(id),
    due_cycle_id TEXT NOT NULL,
    groups_json TEXT NOT NULL,
    basket_json TEXT NOT NULL DEFAULT '[]',
    predicted_date TEXT NOT NULL,
    estimated_value_paise INTEGER NOT NULL DEFAULT 0,
    confidence TEXT NOT NULL DEFAULT 'medium',
    arm TEXT NOT NULL CHECK (arm IN ('treatment', 'holdout')),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'sent', 'skipped', 'snoozed', 'resolved')),
    outcome TEXT DEFAULT NULL CHECK (outcome IN (NULL, 'bought', 'missed')),
    outcome_bill_id INTEGER REFERENCES bills(id),
    created_at TEXT NOT NULL,
    resolved_at TEXT DEFAULT NULL,
    UNIQUE(household_id, due_cycle_id)
);

CREATE TABLE IF NOT EXISTS nudges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    due_event_id INTEGER REFERENCES due_events(id),
    household_id INTEGER NOT NULL REFERENCES households(id),
    kind TEXT NOT NULL DEFAULT 'replenishment' CHECK (kind IN ('replenishment', 'winback', 'udhaar')),
    template_id TEXT NOT NULL DEFAULT 'replenishment_delivery_hi',
    message_text TEXT NOT NULL,
    channel TEXT NOT NULL DEFAULT 'wa_deeplink',
    ai_crafted INTEGER NOT NULL DEFAULT 0,
    sent_at TEXT NOT NULL,
    by_user_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nudge_id INTEGER REFERENCES nudges(id),
    household_id INTEGER NOT NULL REFERENCES households(id),
    items_json TEXT NOT NULL,
    delivery_slot TEXT NOT NULL DEFAULT 'Morning 9-11 AM',
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'packed', 'delivered', 'billed', 'cancelled')),
    bill_id INTEGER REFERENCES bills(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS model_governance_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    run_at TEXT NOT NULL,
    window_days INTEGER NOT NULL DEFAULT 90,
    sample_size INTEGER NOT NULL,
    model_hit_rate_pct REAL NOT NULL,
    baseline_hit_rate_pct REAL NOT NULL,
    model_mae_days REAL NOT NULL,
    baseline_mae_days REAL NOT NULL,
    active_mode TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS breach_incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    incident_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    affected_count INTEGER NOT NULL DEFAULT 0,
    checklist_json TEXT NOT NULL DEFAULT '[]',
    board_notice_draft TEXT NOT NULL DEFAULT '',
    customer_notice_draft TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    by_user_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    action TEXT NOT NULL,
    before_json TEXT DEFAULT NULL,
    after_json TEXT DEFAULT NULL,
    at TEXT NOT NULL,
    by_user_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL DEFAULT 'snapshot' CHECK (kind IN ('snapshot', 'encrypted_backup')),
    path TEXT NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    checksum TEXT NOT NULL,
    at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS licence (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    key_id TEXT NOT NULL,
    edition TEXT NOT NULL DEFAULT 'Standard Perpetual',
    fingerprint TEXT NOT NULL,
    issued_to TEXT NOT NULL,
    transfers_used INTEGER NOT NULL DEFAULT 0,
    transfers_max INTEGER NOT NULL DEFAULT 2,
    updates_until TEXT NOT NULL,
    statutory_updates TEXT NOT NULL DEFAULT 'Lifetime Free',
    signature_hex TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tally_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    company_name TEXT NOT NULL DEFAULT '',
    voucher_mode TEXT NOT NULL DEFAULT 'day_end_consolidated' CHECK (voucher_mode IN ('day_end_consolidated', 'bill_by_bill')),
    cash_ledger TEXT NOT NULL DEFAULT 'Cash',
    upi_bank_ledger TEXT NOT NULL DEFAULT 'UPI Bank Account',
    sundry_debtors_group TEXT NOT NULL DEFAULT 'Sundry Debtors',
    sales_0_ledger TEXT NOT NULL DEFAULT 'Sales - Exempt 0%',
    sales_5_ledger TEXT NOT NULL DEFAULT 'Sales - GST 5%',
    sales_18_ledger TEXT NOT NULL DEFAULT 'Sales - GST 18%',
    sales_40_ledger TEXT NOT NULL DEFAULT 'Sales - GST 40%',
    sales_composition_ledger TEXT NOT NULL DEFAULT 'Composition Sales',
    output_cgst_ledger TEXT NOT NULL DEFAULT 'Output CGST',
    output_sgst_ledger TEXT NOT NULL DEFAULT 'Output SGST',
    discount_ledger TEXT NOT NULL DEFAULT 'Discount Allowed',
    roundoff_ledger TEXT NOT NULL DEFAULT 'Round Off',
    purchase_ledger TEXT NOT NULL DEFAULT 'Local Purchases',
    input_cgst_ledger TEXT NOT NULL DEFAULT 'Input CGST',
    input_sgst_ledger TEXT NOT NULL DEFAULT 'Input SGST',
    sales_return_ledger TEXT NOT NULL DEFAULT 'Sales Returns',
    include_receipts INTEGER NOT NULL DEFAULT 1,
    include_purchases INTEGER NOT NULL DEFAULT 1,
    include_returns INTEGER NOT NULL DEFAULT 1,
    party_ledger_map_json TEXT NOT NULL DEFAULT '{}',
    supplier_ledger_map_json TEXT NOT NULL DEFAULT '{}',
    tally_http_url TEXT NOT NULL DEFAULT 'http://127.0.0.1:9000',
    updated_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS voxpayment_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    mode TEXT NOT NULL DEFAULT 'direct_upi' CHECK (mode IN ('direct_upi', 'voxpayment_sandbox', 'voxpayment_uat', 'voxpayment_live')),
    merchant_id TEXT NOT NULL DEFAULT '',
    salt_key TEXT NOT NULL DEFAULT '',
    salt_index INTEGER NOT NULL DEFAULT 1,
    provider_id TEXT NOT NULL DEFAULT '',
    store_id TEXT NOT NULL DEFAULT '',
    terminal_id TEXT NOT NULL DEFAULT '',
    edc_terminal_id TEXT NOT NULL DEFAULT '',
    static_qr_id TEXT NOT NULL DEFAULT '',
    callback_url TEXT NOT NULL DEFAULT '',
    enable_dqr INTEGER NOT NULL DEFAULT 1,
    enable_dqr_device INTEGER NOT NULL DEFAULT 1,
    enable_edc INTEGER NOT NULL DEFAULT 1,
    enable_paylink INTEGER NOT NULL DEFAULT 1,
    enable_static_qr INTEGER NOT NULL DEFAULT 1,
    qr_expiry_seconds INTEGER NOT NULL DEFAULT 300,
    updated_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS voxpayment_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id TEXT NOT NULL UNIQUE,
    merchant_order_id TEXT NOT NULL DEFAULT '',
    bill_id INTEGER REFERENCES bills(id),
    household_id INTEGER REFERENCES households(id),
    solution_type TEXT NOT NULL CHECK (solution_type IN ('DQR', 'DQR_DEVICE', 'EDC', 'PAYLINK', 'STATIC_QR')),
    amount_paise INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'PAYMENT_PENDING' CHECK (status IN ('PAYMENT_PENDING', 'PAYMENT_SUCCESS', 'PAYMENT_FAILED', 'REQUEST_EXPIRED', 'CANCELLED', 'REFUNDED')),
    provider_reference_id TEXT NOT NULL DEFAULT '',
    utr TEXT NOT NULL DEFAULT '',
    payment_instrument TEXT NOT NULL DEFAULT '',
    qr_intent TEXT NOT NULL DEFAULT '',
    pay_link TEXT NOT NULL DEFAULT '',
    mobile_number TEXT NOT NULL DEFAULT '',
    terminal_id TEXT NOT NULL DEFAULT '',
    store_id TEXT NOT NULL DEFAULT '',
    expires_at TEXT NOT NULL DEFAULT '',
    environment TEXT NOT NULL DEFAULT 'sandbox',
    raw_response_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    by_user_id INTEGER REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_bills_created_at ON bills(created_at);
CREATE INDEX IF NOT EXISTS idx_voxpayment_txn_status ON voxpayment_transactions(status, created_at);
CREATE INDEX IF NOT EXISTS idx_bills_household ON bills(household_id);
CREATE INDEX IF NOT EXISTS idx_bill_lines_bill ON bill_lines(bill_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_product ON stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_udhaar_household ON udhaar_ledger(household_id);
CREATE INDEX IF NOT EXISTS idx_household_phones_hh ON household_phones(household_id);
CREATE INDEX IF NOT EXISTS idx_due_events_hh_status ON due_events(household_id, status);
CREATE INDEX IF NOT EXISTS idx_nudges_hh_sent ON nudges(household_id, sent_at);
CREATE INDEX IF NOT EXISTS idx_payments_at_mode ON payments(at, mode);
CREATE INDEX IF NOT EXISTS idx_upi_stmt_date ON upi_statement_entries(reconcile_date);

CREATE VIEW IF NOT EXISTS v_product_stock AS
SELECT
    p.id AS product_id,
    COALESCE(SUM(sm.qty_bu), 0) AS stock_bu
FROM products p
LEFT JOIN stock_movements sm ON sm.product_id = p.id
GROUP BY p.id;

CREATE VIEW IF NOT EXISTS v_household_udhaar AS
SELECT
    h.id AS household_id,
    COALESCE(SUM(ul.debit_paise - ul.credit_paise), 0) AS balance_paise
FROM households h
LEFT JOIN udhaar_ledger ul ON ul.household_id = h.id
GROUP BY h.id;
"""

# Effective-dated GST 2.0 kirana tax rates (effective 2025-09-22, Notif 9/2025 & 10/2025-CT(Rate))
# Slabs: 0%, 5%, 18%, 40%. Suffixes -L (loose unbranded), -B (bread), -P (pre-packaged) distinguish
# same-chapter HSNs internally and are stripped to numeric HSN codes in GSTR-1 exports.
GST_2_TAX_RATES: list[tuple[str, int, int, str, str | None, str]] = [
    ("1006-L", 0, 0, "2025-09-22", None, "Loose unbranded rice (0%)"),
    ("1006", 500, 0, "2025-09-22", None, "Pre-packaged labelled rice <=25kg (5%)"),
    ("1101-L", 0, 0, "2025-09-22", None, "Loose unbranded wheat atta (0%)"),
    ("1101", 500, 0, "2025-09-22", None, "Pre-packaged labelled atta <=25kg (5%)"),
    ("1701-L", 0, 0, "2025-09-22", None, "Loose unbranded sugar (0%)"),
    ("1701", 500, 0, "2025-09-22", None, "Packaged branded sugar (5%)"),
    ("0713-L", 0, 0, "2025-09-22", None, "Loose unbranded pulses/dal (0%)"),
    ("0713", 500, 0, "2025-09-22", None, "Pre-packaged labelled pulses <=25kg (5%)"),
    ("1106-L", 0, 0, "2025-09-22", None, "Loose unbranded besan (0%)"),
    ("1106", 500, 0, "2025-09-22", None, "Pre-packaged labelled besan <=25kg (5%)"),
    ("1104-L", 0, 0, "2025-09-22", None, "Loose unbranded poha (0%)"),
    ("1104", 500, 0, "2025-09-22", None, "Pre-packaged labelled poha <=25kg (5%)"),
    ("1103-L", 0, 0, "2025-09-22", None, "Loose unbranded suji/rava (0%)"),
    ("1103", 500, 0, "2025-09-22", None, "Pre-packaged labelled suji/rava <=25kg (5%)"),
    ("1514", 500, 0, "2025-09-22", None, "Mustard edible oil (5%)"),
    ("1512", 500, 0, "2025-09-22", None, "Refined sunflower/soyabean oil (5%)"),
    ("2501", 0, 0, "2025-09-22", None, "Common/iodized salt (0%)"),
    ("0902", 500, 0, "2025-09-22", None, "Tea (5%)"),
    ("2101", 500, 0, "2025-09-22", None, "Coffee (5% GST 2.0)"),
    ("0405", 500, 0, "2025-09-22", None, "Desi ghee & butter (5% GST 2.0)"),
    ("0401", 0, 0, "2025-09-22", None, "Fresh & UHT milk (0%)"),
    ("0406", 0, 0, "2025-09-22", None, "Fresh unpackaged paneer (0%)"),
    ("0406-P", 500, 0, "2025-09-22", None, "Cheese & pre-packaged paneer (5% GST 2.0)"),
    ("1905-B", 0, 0, "2025-09-22", None, "Plain & Indian breads (0%)"),
    ("1905", 500, 0, "2025-09-22", None, "Biscuits & namkeen (5% GST 2.0)"),
    ("1902", 500, 0, "2025-09-22", None, "Instant noodles (5% GST 2.0)"),
    ("3401", 500, 0, "2025-09-22", None, "Toilet/bath soap (5% GST 2.0)"),
    ("3306", 500, 0, "2025-09-22", None, "Toothpaste (5% GST 2.0)"),
    ("3305", 500, 0, "2025-09-22", None, "Shampoo & hair oil (5% GST 2.0)"),
    ("0910", 500, 0, "2025-09-22", None, "Spices/masala (5%)"),
    ("3402", 1800, 0, "2025-09-22", None, "Detergent powder/bar & cleaners (18%)"),
    ("2202", 4000, 0, "2025-09-22", None, "Sweetened / aerated drinks (40% GST 2.0)"),
    ("2106", 500, 0, "2025-09-22", None, "General packaged food preparations (5%)"),
]


def _apply_migrations(conn: sqlite3.Connection) -> None:
    """Idempotently upgrade existing SQLite databases with newer columns & GST 2.0 tax rates."""
    pay_cols = {r["name"] for r in conn.execute("PRAGMA table_info(payments)").fetchall()}
    add_pay_cols = [
        ("upi_ref", "TEXT NOT NULL DEFAULT ''"),
        ("utr", "TEXT NOT NULL DEFAULT ''"),
        ("reconciled", "INTEGER NOT NULL DEFAULT 0"),
        ("reconciled_at", "TEXT DEFAULT NULL"),
        ("reconciled_note", "TEXT NOT NULL DEFAULT ''"),
    ]
    for col, col_def in add_pay_cols:
        if col not in pay_cols:
            conn.execute(f"ALTER TABLE payments ADD COLUMN {col} {col_def}")

    bl_cols = {r["name"] for r in conn.execute("PRAGMA table_info(bill_lines)").fetchall()}
    if "mrp_paise_snapshot" not in bl_cols:
        conn.execute("ALTER TABLE bill_lines ADD COLUMN mrp_paise_snapshot INTEGER NOT NULL DEFAULT 0")

    # Ensure GST 2.0 rates exist in tax_rates if store is already initialized
    has_store = conn.execute("SELECT COUNT(*) FROM store").fetchone()[0] > 0
    if has_store:
        existing_hsns = {
            r["hsn"]
            for r in conn.execute("SELECT hsn FROM tax_rates WHERE effective_to IS NULL").fetchall()
        }
        missing = [r for r in GST_2_TAX_RATES if r[0] not in existing_hsns]
        if missing:
            conn.executemany(
                "INSERT INTO tax_rates (hsn, rate_bp, cess_bp, effective_from, effective_to, description) VALUES (?, ?, ?, ?, ?, ?)",
                missing,
            )

    conn.execute("INSERT OR IGNORE INTO tally_config (id) VALUES (1)")
    conn.execute("INSERT OR IGNORE INTO voxpayment_config (id) VALUES (1)")

    # Privacy scrub: replace any legacy live-range demo phones on existing demo DBs with non-live 00000XXXXX numbers
    is_demo_store = conn.execute(
        "SELECT 1 FROM store WHERE id = 1 AND name = 'Sharma Kirana & General Store'"
    ).fetchone()
    if is_demo_store:
        conn.execute(
            "UPDATE store SET phone = '0000000100', grievance_contact = 'Ramesh Sharma (Demo: 00000-00100)' "
            "WHERE id = 1 AND phone NOT LIKE '00000%'"
        )
        demo_supplier_phones = [
            ("0000000201", "08AAACM2211D1Z2"),
            ("0000000202", "08AABCR8844K1Z9"),
            ("0000000203", "08AAACJ3321L1Z4"),
            ("0000000204", "08AABCB4455M1Z1"),
            ("0000000205", "08AAACS9912P1Z8"),
        ]
        for new_p, gstin in demo_supplier_phones:
            conn.execute(
                "UPDATE suppliers SET phone = ? WHERE gstin = ? AND phone NOT LIKE '00000%'",
                (new_p, gstin),
            )
        legacy_hh_phones = conn.execute(
            "SELECT phone FROM household_phones WHERE phone LIKE '98291000__' OR phone LIKE '98291009__'"
        ).fetchall()
        for row in legacy_hh_phones:
            old_p = str(row["phone"])
            new_p = "000000" + old_p[-4:]
            conn.execute("UPDATE OR IGNORE household_phones SET phone = ? WHERE phone = ?", (new_p, old_p))


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    ensure_directories()
    target = db_path or DB_PATH
    conn = sqlite3.connect(str(target), check_same_thread=False, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=FULL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    conn.execute("PRAGMA busy_timeout=5000;")
    return conn


def init_db(db_path: Path | None = None) -> None:
    conn = get_connection(db_path)
    try:
        conn.executescript(SCHEMA_SQL)
        _apply_migrations(conn)
        conn.commit()
    finally:
        conn.close()


def validate_store_id(store_id: str) -> str:
    cleaned = (store_id or "").strip().lower()
    if not _STORE_ID_RE.match(cleaned):
        raise ValueError("Invalid store ID format. Use 4-48 lowercase letters, digits, or hyphens.")
    return cleaned


def get_tenant_db_path(owner_uid: str, store_id: str) -> Path:
    ensure_directories()
    clean_store_id = validate_store_id(store_id)
    uid_clean = (owner_uid or "").strip()
    if not uid_clean:
        raise ValueError("Missing authenticated owner UID.")
    owner_ns = hashlib.sha256(uid_clean.encode("utf-8")).hexdigest()[:16]
    return STORES_DIR / f"{owner_ns}_{clean_store_id}.db"


@contextmanager
def db_session(db_path: Path | None = None) -> Iterator[sqlite3.Connection]:
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
