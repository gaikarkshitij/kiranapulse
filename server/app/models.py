from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


class PinAuthRequest(BaseModel):
    pin: str = Field(..., min_length=4, max_length=8)


class StoreUpdateRequest(BaseModel):
    name: str | None = None
    owner_name: str | None = None
    address: str | None = None
    phone: str | None = None
    state_code: str | None = None
    gstin: str | None = None
    tax_mode: Literal["unregistered", "composition", "regular"] | None = None
    upi_vpa: str | None = None
    lang: str | None = None
    grievance_contact: str | None = None
    delivery_enabled: bool | None = None
    lookahead_days: int | None = Field(default=None, ge=5, le=10)
    holdout_pct: int | None = Field(default=None, ge=5, le=50)
    quiet_start_hour: int | None = Field(default=None, ge=0, le=23)
    quiet_end_hour: int | None = Field(default=None, ge=0, le=23)
    quiet_override_for_demo: bool | None = None
    max_nudges_per_month: int | None = Field(default=None, ge=1, le=5)
    min_days_between_nudges: int | None = Field(default=None, ge=7, le=30)
    onboarding_completed: bool | None = None


class TenantSyncRequest(BaseModel):
    store_id: str = Field(..., min_length=4, max_length=48, pattern=r"^[a-z0-9][a-z0-9-]{3,47}$")
    name: str = Field(..., min_length=2, max_length=100)
    owner_name: str = Field(..., min_length=2, max_length=80)
    phone: str = Field(..., min_length=10, max_length=15, pattern=r"^[0-9+ -]{10,15}$")
    address: str = Field(..., min_length=3, max_length=250)
    state_code: str = Field(default="08", min_length=2, max_length=2, pattern=r"^[0-9]{2}$")
    gstin: str = Field(default="", max_length=15, pattern=r"^([0-9A-Z]{15})?$")
    tax_mode: Literal["unregistered", "composition", "regular"] = "regular"
    upi_vpa: str = Field(default="", max_length=80)
    lang: Literal["hinglish", "hindi", "english"] = "hinglish"
    delivery_enabled: bool = True
    seed_sample_catalog: bool = True
    owner_pin: str = Field(default="1234", min_length=4, max_length=8)
    helper_pin: str = Field(default="0000", min_length=4, max_length=8)


class RecoveryVerifyRequest(BaseModel):
    recovery_key: str
    passphrase_hint: str | None = None


class BillLineInput(BaseModel):
    product_id: int
    batch_id: int | None = None
    qty_bu: int | None = Field(default=None, gt=0)
    amount_paise: int | None = Field(default=None, gt=0)
    unit_price_paise_override: int | None = Field(default=None, gt=0)


class CreateBillRequest(BaseModel):
    household_id: int | None = None
    lines: list[BillLineInput] = Field(..., min_length=1)
    discount_paise: int = Field(default=0, ge=0)
    cash_paise: int = Field(default=0, ge=0)
    upi_paise: int = Field(default=0, ge=0)
    udhaar_paise: int = Field(default=0, ge=0)
    upi_ref: str | None = Field(default=None, max_length=40)
    upi_utr: str | None = Field(default=None, max_length=40)
    owner_override_pin: str | None = None
    source_nudge_id: int | None = None
    parked_bill_id: int | None = None


class UpiPaymentUpdateRequest(BaseModel):
    utr: str = Field(default="", max_length=40)
    upi_ref: str | None = Field(default=None, max_length=40)
    reconciled: bool | None = None
    note: str = Field(default="", max_length=200)


class UpiManualMatchRequest(BaseModel):
    payment_id: int
    utr: str = Field(default="", max_length=40)
    reconciled: bool = True
    note: str = Field(default="", max_length=200)


class ParkBillRequest(BaseModel):
    label: str = Field(..., min_length=1, max_length=60)
    household_id: int | None = None
    payload: dict[str, Any]


class ReturnLineInput(BaseModel):
    bill_line_id: int
    qty_bu: int = Field(..., gt=0)


class CreateReturnRequest(BaseModel):
    original_bill_id: int
    lines: list[ReturnLineInput] = Field(..., min_length=1)
    refund_mode: Literal["cash", "upi", "udhaar_credit"]
    reason: str = ""


class ProductCreateRequest(BaseModel):
    name: str = Field(..., min_length=1)
    hindi_name: str = ""
    aliases: str = ""
    barcode: str | None = None
    staple_group_id: str | None = None
    base_qty_bu: int = Field(default=1000, gt=0)
    sell_unit: str = "kg"
    purchase_unit: str = "bag"
    purchase_factor_bu: int = Field(default=10000, gt=0)
    is_loose: bool = False
    hsn: str = "1701"
    reorder_level_bu: int = Field(default=5000, ge=0)
    mrp_paise: int = Field(..., gt=0)
    sell_price_paise: int = Field(..., gt=0)
    cost_price_paise: int = Field(default=0, ge=0)
    opening_stock_bu: int = Field(default=0, ge=0)
    expiry_date: str | None = None


class StockAdjustRequest(BaseModel):
    product_id: int
    batch_id: int | None = None
    qty_bu_delta: int
    reason: Literal["adjust", "convert"] = "adjust"
    note: str = Field(..., min_length=2)


class PurchaseLineInput(BaseModel):
    product_id: int
    batch_id: int | None = None
    qty_bu: int = Field(..., gt=0)
    unit_cost_paise: int = Field(..., gt=0)
    tax_rate_bp: int = Field(default=0, ge=0)


class CreatePurchaseRequest(BaseModel):
    supplier_id: int
    invoice_no: str = Field(..., min_length=1)
    invoice_date: str
    lines: list[PurchaseLineInput] = Field(..., min_length=1)


class HouseholdCreateRequest(BaseModel):
    name: str = Field(..., min_length=1)
    primary_phone: str = Field(..., min_length=10, max_length=15)
    alt_phones: list[str] = Field(default_factory=list)
    family_size: int | None = Field(default=None, ge=1, le=20)
    lang: str = "hindi"
    address_note: str = ""
    credit_limit_paise: int = Field(default=500000, ge=0)
    tags: list[str] = Field(default_factory=list)
    delivery_ok: bool = True
    buyer_gstin: str | None = None
    manual_ration_day: int | None = Field(default=None, ge=1, le=28)
    notes: str = ""
    billing_notice_ack: bool = True
    wa_reminders_opt_in: bool = True


class HouseholdPhoneAddRequest(BaseModel):
    phone: str = Field(..., min_length=10, max_length=15)
    label: str = "family"


class HouseholdMergeRequest(BaseModel):
    source_household_id: int
    target_household_id: int


class UdhaarSettleRequest(BaseModel):
    amount_paise: int = Field(..., gt=0)
    mode: Literal["cash", "upi"] = "cash"
    reference: str = ""


class ConsentUpdateRequest(BaseModel):
    purpose: Literal["billing_notice", "wa_reminders"]
    action: Literal["grant", "withdraw"]


class SendNudgeRequest(BaseModel):
    due_event_id: int | None = None
    household_id: int
    kind: Literal["replenishment", "winback", "udhaar"] = "replenishment"
    message_text: str = Field(..., min_length=5)
    template_id: str = "custom"
    ai_crafted: bool = False


class DueEventActionRequest(BaseModel):
    action: Literal["skip", "snooze"]
    snooze_days: int = Field(default=3, ge=1, le=14)


class PredictionOverrideRequest(BaseModel):
    household_id: int
    staple_group_id: str = "*"
    paused: bool = False
    manual_cycle_days: int | None = Field(default=None, ge=3, le=180)


class CreateOrderFromNudgeRequest(BaseModel):
    nudge_id: int | None = None
    household_id: int
    items: list[dict[str, Any]]
    delivery_slot: str = "Morning 9-11 AM"
    note: str = ""


class UpdateOrderStatusRequest(BaseModel):
    status: Literal["new", "packed", "delivered", "billed", "cancelled"]
    bill_id: int | None = None


class BreachCreateRequest(BaseModel):
    incident_type: str = Field(..., min_length=2)
    summary: str = Field(..., min_length=5)
    affected_count: int = Field(default=0, ge=0)


class BackupCreateRequest(BaseModel):
    passphrase: str = Field(..., min_length=6)
    recovery_key: str = Field(..., min_length=6)


class BackupRestoreRequest(BaseModel):
    filename: str
    passphrase: str
    recovery_key: str


class AiConfigUpdateRequest(BaseModel):
    preferred_model: str | None = None
    preferred_runtime: Literal[
        "auto",
        "cloud_gemma_api",
        "litert_lm_python",
        "litert_lm_server",
        "hf_transformers",
        "browser_webgpu",
        "local_deterministic",
    ] | None = None
    litert_server_url: str | None = None
    enable_thinking: bool | None = None


class AiDownloadRequest(BaseModel):
    model_id: str = "litert-community/gemma-4-E2B-it-litert-lm"
    variant: Literal["desktop", "web"] = "desktop"


class AiParseOrderRequest(BaseModel):
    text: str = Field(..., min_length=1)
    prefer_llm: bool = True


class AiCraftNudgeRequest(BaseModel):
    household_id: int
    basket_items: list[dict[str, Any]]
    language: Literal["hindi", "hinglish", "english", "marathi", "telugu"] = "hindi"
    kind: Literal["replenishment", "winback"] = "replenishment"
    prefer_llm: bool = True


class AiChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class AiMunimChatRequest(BaseModel):
    message: str = Field(..., min_length=1)
    history: list[AiChatMessage] = Field(default_factory=list)
    prefer_llm: bool = True


class AiClassifySkuRequest(BaseModel):
    name: str = Field(..., min_length=1)
    is_loose: bool = False
    prefer_llm: bool = True
