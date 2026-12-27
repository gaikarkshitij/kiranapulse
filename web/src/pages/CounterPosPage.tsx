import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Banknote,
  BookOpen,
  PauseCircle,
  Printer,
  QrCode,
  Receipt,
  Scale,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { AiOrderImportModal } from '@/components/AiOrderImportModal';
import {
  GlassButton,
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassTabs,
} from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { NumberTicker } from '@/components/magicui/number-ticker';
import { MotionModal, OPERATE_EASE } from '@/components/motion/MotionPrimitives';
import { ReceiptModal } from '@/components/ReceiptModal';
import { UpiQrModal } from '@/components/UpiQrModal';
import { t, type UiLang } from '@/i18n/translations';
import { apiFetch } from '@/lib/api';
import { getAvatarTone, getInitials } from '@/lib/avatar';
import { formatBaseQty, formatINR } from '@/lib/format';

export interface CartItem {
  key: string;
  product_id: number;
  batch_id: number;
  name: string;
  hindi_name?: string;
  base_qty_bu: number;
  base_unit: string;
  sell_unit: string;
  unit_price_paise: number;
  mrp_paise: number;
  gst_rate_bp: number;
  is_loose: boolean;
  qty_bu: number;
  amount_paise_mode?: number | null;
}

type PosCategory = 'all' | 'grains' | 'sugar_oil' | 'dal_masala' | 'tea_dairy' | 'home_care' | 'snacks';

function matchesCategory(prod: any, cat: PosCategory): boolean {
  if (cat === 'all') return true;
  const sg = String(prod.staple_group_id || '');
  const txt = `${prod.name || ''} ${prod.aliases || ''}`.toLowerCase();
  if (cat === 'grains') {
    return sg === 'STAPLE_ATTA' || sg === 'STAPLE_RICE' || sg === 'STAPLE_POHA' || sg === 'STAPLE_SUJI';
  }
  if (cat === 'sugar_oil') {
    return sg === 'STAPLE_SUGAR' || sg === 'STAPLE_OIL_MUSTARD' || sg === 'STAPLE_OIL_REFINED' || sg === 'STAPLE_GHEE' || sg === 'STAPLE_SALT';
  }
  if (cat === 'dal_masala') {
    return sg.startsWith('STAPLE_DAL') || sg === 'STAPLE_BESAN' || txt.includes('haldi') || txt.includes('mirch') || txt.includes('jeera') || txt.includes('chana');
  }
  if (cat === 'tea_dairy') {
    return sg === 'STAPLE_TEA' || sg === 'STAPLE_COFFEE' || sg === 'STAPLE_MILK' || sg === 'STAPLE_PANEER' || txt.includes('butter') || txt.includes('bread');
  }
  if (cat === 'home_care') {
    return sg === 'STAPLE_DETERGENT' || sg === 'STAPLE_SOAP' || sg === 'STAPLE_TOOTHPASTE' || txt.includes('vim') || txt.includes('harpic');
  }
  if (cat === 'snacks') {
    return sg === 'STAPLE_BISCUIT' || sg === 'STAPLE_NOODLES' || txt.includes('bhujia');
  }
  return true;
}

interface CounterPosPageProps {
  store: any;
  uiLang: UiLang;
  pendingOrderToLoad: { order: any; household: any } | null;
  onClearPendingOrderLoad: () => void;
  repeatBillToLoad?: any | null;
  onClearRepeatBillLoad?: () => void;
  onOpenBillsRegister?: () => void;
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
  onBillCompleted: () => void;
}

export const CounterPosPage: React.FC<CounterPosPageProps> = ({
  store,
  uiLang,
  pendingOrderToLoad,
  onClearPendingOrderLoad,
  repeatBillToLoad,
  onClearRepeatBillLoad,
  onOpenBillsRegister,
  onNotify,
  onBillCompleted,
}) => {
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<PosCategory>('all');
  const [products, setProducts] = useState<any[]>([]);
  const [regulars, setRegulars] = useState<any[]>([]);
  const [parkedBills, setParkedBills] = useState<any[]>([]);
  const [lastBill, setLastBill] = useState<any | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [linkedHh, setLinkedHh] = useState<any | null>(null);
  const [hhQuery, setHhQuery] = useState('');
  const [hhMatches, setHhMatches] = useState<any[]>([]);
  const [discountRupees, setDiscountRupees] = useState('0');
  const [scaleGrams, setScaleGrams] = useState(1250);
  const [serialConnected, setSerialConnected] = useState(false);
  const [showScale, setShowScale] = useState(false);

  // Modals & Popovers
  const [batchPickerProd, setBatchPickerProd] = useState<any | null>(null);
  const [amountModalProd, setAmountModalProd] = useState<any | null>(null);
  const [amountRupeesInput, setAmountRupeesInput] = useState('50');
  const [cashTenderOpen, setCashTenderOpen] = useState(false);
  const [cashTenderRupees, setCashTenderRupees] = useState('');
  const [aiImportOpen, setAiImportOpen] = useState(false);
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitCash, setSplitCash] = useState('0');
  const [splitUpi, setSplitUpi] = useState('0');
  const [splitUdhaar, setSplitUdhaar] = useState('0');
  const [overridePin, setOverridePin] = useState('');
  const [showOverridePrompt, setShowOverridePrompt] = useState(false);
  const [upiModalAmount, setUpiModalAmount] = useState<number | null>(null);
  const [pendingSplitPayload, setPendingSplitPayload] = useState<any | null>(null);
  const [receiptBill, setReceiptBill] = useState<any | null>(null);
  const [activeOrderId, setActiveOrderId] = useState<number | null>(null);
  const [activeNudgeId, setActiveNudgeId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [newHhName, setNewHhName] = useState('');
  const [newHhPhone, setNewHhPhone] = useState('');

  // Load initial catalog, top regulars, parked bills, and latest receipt
  useEffect(() => {
    refreshBase();
  }, []);

  async function refreshBase() {
    try {
      const [pRes, rRes, pkRes, bRes] = await Promise.all([
        apiFetch('/api/v1/products?limit=60'),
        apiFetch('/api/v1/households/top-regulars?limit=12'),
        apiFetch('/api/v1/parked-bills'),
        apiFetch('/api/v1/bills?limit=1'),
      ]);
      setProducts(pRes.products || []);
      setRegulars(rRes.regulars || []);
      setParkedBills(pkRes.parked_bills || []);
      if (bRes.bills?.[0]) {
        setLastBill(bRes.bills[0]);
      }
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  // Search products live
  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/v1/products?q=${encodeURIComponent(query)}&limit=60`);
        setProducts(res.products || []);
      } catch {
        // ignore transient errors
      }
    }, 100);
    return () => clearTimeout(timer);
  }, [query]);

  // Last-4-digit / name lookup for households
  useEffect(() => {
    if (!hhQuery.trim()) {
      setHhMatches([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        if (/^\d{2,10}$/.test(hhQuery.trim())) {
          const res = await apiFetch(`/api/v1/households/lookup-last4?digits=${encodeURIComponent(hhQuery.trim())}`);
          setHhMatches(res.matches || []);
        } else {
          const res = await apiFetch(`/api/v1/households?q=${encodeURIComponent(hhQuery.trim())}&limit=8`);
          setHhMatches(res.households || []);
        }
      } catch {
        // ignore
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [hhQuery]);

  // Preload pending order when triggered from Morning Queue
  useEffect(() => {
    if (!pendingOrderToLoad) return;
    (async () => {
      const { order, household } = pendingOrderToLoad;
      const loadedLines: CartItem[] = [];
      for (const it of order.items || []) {
        try {
          const pRes = await apiFetch(`/api/v1/products?q=${encodeURIComponent(it.product_name || '')}&limit=5`);
          const prod = (pRes.products || []).find((p: any) => p.id === it.product_id) || pRes.products?.[0];
          if (prod && prod.batches?.[0]) {
            const b = prod.batches[0];
            loadedLines.push({
              key: `${prod.id}-${b.id}`,
              product_id: prod.id,
              batch_id: b.id,
              name: prod.name,
              hindi_name: prod.hindi_name,
              base_qty_bu: prod.base_qty_bu,
              base_unit: prod.base_unit || 'count',
              sell_unit: prod.sell_unit,
              unit_price_paise: b.sell_price_paise,
              mrp_paise: b.mrp_paise,
              gst_rate_bp: prod.gst_rate_bp || 0,
              is_loose: Boolean(prod.is_loose),
              qty_bu: it.qty_bu || prod.base_qty_bu,
            });
          }
        } catch {
          // skip
        }
      }
      if (loadedLines.length > 0) setCart(loadedLines);
      if (household) setLinkedHh(household);
      setActiveOrderId(order.id);
      setActiveNudgeId(order.nudge_id || null);
      onNotify(`Loaded WhatsApp Order #${order.id} into Counter POS`, 'success');
      onClearPendingOrderLoad();
    })();
  }, [pendingOrderToLoad]);

  // Preload repeated bill ("Buy Again" from Bills & Receipts or Customer Profile)
  useEffect(() => {
    if (!repeatBillToLoad) return;
    const loaded: CartItem[] = (repeatBillToLoad.lines || []).map((ln: any, idx: number) => ({
      key: `${ln.product_id}-${ln.batch_id}-${Date.now()}-${idx}`,
      product_id: ln.product_id,
      batch_id: ln.batch_id,
      name: ln.product_name_snapshot,
      hindi_name: ln.hindi_name,
      base_qty_bu: ln.base_qty_bu || 1,
      base_unit: ln.base_unit || 'count',
      sell_unit: ln.sell_unit || 'pcs',
      unit_price_paise: ln.unit_price_paise,
      mrp_paise: ln.unit_price_paise,
      gst_rate_bp: ln.tax_rate_bp || 0,
      is_loose: false,
      qty_bu: ln.qty_bu,
      amount_paise_mode: null,
    }));
    if (loaded.length > 0) setCart(loaded);
    if (repeatBillToLoad.household_id) {
      setLinkedHh({
        id: repeatBillToLoad.household_id,
        name: repeatBillToLoad.buyer_name_snapshot || repeatBillToLoad.household_name,
        phone: repeatBillToLoad.buyer_phone || '',
        buyer_gstin: repeatBillToLoad.buyer_gstin_snapshot || null,
        udhaar_paise: 0,
      });
    } else {
      setLinkedHh(null);
    }
    onNotify(`Cloned ${loaded.length} items from Bill ${repeatBillToLoad.bill_no} into POS`, 'success');
    onClearRepeatBillLoad?.();
  }, [repeatBillToLoad]);

  const visibleProducts = useMemo(
    () => (query.trim() ? products : products.filter((p) => matchesCategory(p, category))),
    [products, query, category],
  );

  // Totals math (MRP / discount only — GST is always inclusive in MRP, never added extra on customer)
  const totals = useMemo(() => {
    let subtotalPaise = 0;
    let taxPaise = 0;
    let mrpTotalPaise = 0;
    let grossTotalPaise = 0;
    const isRegularGst = store?.tax_mode === 'regular';
    for (const line of cart) {
      const gross = line.amount_paise_mode ?? Math.round((line.qty_bu * line.unit_price_paise) / line.base_qty_bu);
      const effMrp = Math.max(line.mrp_paise || 0, line.unit_price_paise);
      const lineMrp = Math.max(gross, Math.round((line.qty_bu * effMrp) / line.base_qty_bu));
      const rateBp = isRegularGst ? line.gst_rate_bp : 0;
      const tax = rateBp > 0 ? Math.round((gross * rateBp) / (10000 + rateBp)) : 0;
      subtotalPaise += gross - tax;
      taxPaise += tax;
      mrpTotalPaise += lineMrp;
      grossTotalPaise += gross;
    }
    const itemDiscountPaise = Math.max(0, mrpTotalPaise - grossTotalPaise);
    const discPaise = Math.max(0, Math.round(Number(discountRupees || 0) * 100));
    const totalSavingsPaise = itemDiscountPaise + discPaise;
    const raw = Math.max(0, grossTotalPaise - discPaise);
    const totalPaise = Math.round(raw / 100) * 100;
    const roundoffPaise = totalPaise - raw;
    return {
      subtotalPaise,
      taxPaise,
      mrpTotalPaise,
      grossTotalPaise,
      itemDiscountPaise,
      discPaise,
      totalSavingsPaise,
      roundoffPaise,
      totalPaise,
    };
  }, [cart, discountRupees, store?.tax_mode]);

  // Hotkeys: F2 search, F8 capture scale weight into last/selected loose item, F9 park, F10 cash, F11 upi, F12 udhaar
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F8') {
        e.preventDefault();
        applyScaleWeightToLastLoose();
      } else if (e.key === 'F9') {
        e.preventDefault();
        if (cart.length > 0) handleParkBill();
      } else if (e.key === 'F10') {
        e.preventDefault();
        if (cart.length > 0) handleQuickPay('cash');
      } else if (e.key === 'F11') {
        e.preventDefault();
        if (cart.length > 0) handleQuickPay('upi');
      } else if (e.key === 'F12') {
        e.preventDefault();
        if (cart.length > 0) handleQuickPay('udhaar');
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cart, scaleGrams, linkedHh, totals]);

  function addProductWithBatch(prod: any, batch: any, qtyBuOverride?: number, amountPaiseMode?: number | null) {
    const key = `${prod.id}-${batch.id}`;
    const addQty = qtyBuOverride ?? (prod.is_loose ? prod.base_qty_bu : prod.base_qty_bu);
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.key === key && !amountPaiseMode && !i.amount_paise_mode);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], qty_bu: copy[idx].qty_bu + addQty };
        return copy;
      }
      return [
        ...prev,
        {
          key: amountPaiseMode ? `${key}-amt-${Date.now()}` : key,
          product_id: prod.id,
          batch_id: batch.id,
          name: prod.name,
          hindi_name: prod.hindi_name,
          base_qty_bu: prod.base_qty_bu,
          base_unit: prod.base_unit || 'count',
          sell_unit: prod.sell_unit,
          unit_price_paise: batch.sell_price_paise,
          mrp_paise: batch.mrp_paise,
          gst_rate_bp: prod.gst_rate_bp || 0,
          is_loose: Boolean(prod.is_loose),
          qty_bu: addQty,
          amount_paise_mode: amountPaiseMode ?? null,
        },
      ];
    });
  }

  function handleTileClick(prod: any) {
    if (!prod.batches || prod.batches.length === 0) {
      onNotify(`No active price batch for ${prod.name}`, 'error');
      return;
    }
    if (prod.batches.length > 1) {
      setBatchPickerProd(prod);
      return;
    }
    addProductWithBatch(prod, prod.batches[0]);
  }

  function applyScaleWeightToLastLoose() {
    if (cart.length === 0) {
      onNotify('Add a loose item first, then press F8 to pull scale weight', 'info');
      return;
    }
    const idx = [...cart].reverse().findIndex((c) => c.base_unit === 'g' || c.base_unit === 'ml' || c.is_loose);
    if (idx === -1) {
      onNotify('No weighable item in cart', 'info');
      return;
    }
    const realIdx = cart.length - 1 - idx;
    setCart((prev) => {
      const copy = [...prev];
      copy[realIdx] = { ...copy[realIdx], qty_bu: scaleGrams, amount_paise_mode: null };
      return copy;
    });
    onNotify(`Captured ${scaleGrams} g from scale into ${cart[realIdx].name}`, 'success');
  }

  async function connectWebSerialScale() {
    const nav = navigator as any;
    if (!nav.serial) {
      onNotify('Web Serial API requires Chrome/Edge on localhost. Using live Scale Simulator.', 'info');
      return;
    }
    try {
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 9600 });
      setSerialConnected(true);
      onNotify('Counter RS-232/USB weighing scale connected', 'success');
    } catch (e: any) {
      onNotify(e.message || 'Scale connection cancelled', 'info');
    }
  }

  async function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && products.length > 0) {
      e.preventDefault();
      handleTileClick(products[0]);
      // If exact barcode match, clear input immediately for rapid scanner bursts
      if (products[0].barcode && products[0].barcode.toLowerCase() === query.trim().toLowerCase()) {
        setQuery('');
      }
    }
  }

  async function submitBill(
    cashPaise: number,
    upiPaise: number,
    udhaarPaise: number,
    pinOverride?: string,
    upiRef?: string,
    upiUtr?: string,
  ) {
    setSaving(true);
    try {
      const payload = {
        household_id: linkedHh?.id || null,
        lines: cart.map((c) => ({
          product_id: c.product_id,
          batch_id: c.batch_id,
          qty_bu: c.amount_paise_mode ? null : c.qty_bu,
          amount_paise: c.amount_paise_mode ?? null,
        })),
        discount_paise: totals.discPaise,
        cash_paise: cashPaise,
        upi_paise: upiPaise,
        udhaar_paise: udhaarPaise,
        upi_ref: upiRef || null,
        upi_utr: upiUtr || null,
        owner_override_pin: pinOverride || null,
        source_nudge_id: activeNudgeId,
      };
      const bill = await apiFetch('/api/v1/bills', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (activeOrderId) {
        await apiFetch(`/api/v1/orders/${activeOrderId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'billed', bill_id: bill.id }),
        });
      }
      setReceiptBill(bill);
      setLastBill(bill);
      setCart([]);
      setDiscountRupees('0');
      setLinkedHh(null);
      setActiveOrderId(null);
      setActiveNudgeId(null);
      setShowOverridePrompt(false);
      setOverridePin('');
      setCashTenderOpen(false);
      setCashTenderRupees('');
      setUpiModalAmount(null);
      setPendingSplitPayload(null);
      setSplitOpen(false);
      onNotify(`Bill ${bill.bill_no} saved (${formatINR(bill.total_paise)})`, 'success');
      refreshBase();
      onBillCompleted();
    } catch (e: any) {
      if (String(e.message || '').includes('Credit limit')) {
        setShowOverridePrompt(true);
        setPendingSplitPayload({ cashPaise, upiPaise, udhaarPaise });
      }
      onNotify(e.message || 'Bill save failed', 'error');
    } finally {
      setSaving(false);
    }
  }

  function handleQuickPay(mode: 'cash' | 'upi' | 'udhaar') {
    if (cart.length === 0) return;
    if (mode === 'udhaar' && !linkedHh) {
      onNotify('Link a household first to bill on Udhaar (FR-PY-5)', 'error');
      return;
    }
    if (mode === 'cash') {
      setCashTenderRupees(String(totals.totalPaise / 100));
      setCashTenderOpen(true);
    } else if (mode === 'upi') {
      setPendingSplitPayload({ cashPaise: 0, upiPaise: totals.totalPaise, udhaarPaise: 0 });
      setUpiModalAmount(totals.totalPaise);
    } else {
      submitBill(0, 0, totals.totalPaise);
    }
  }

  async function openLastReceipt() {
    if (!lastBill) return;
    try {
      const full = lastBill.lines ? lastBill : await apiFetch(`/api/v1/bills/${lastBill.id}`);
      setReceiptBill(full);
    } catch (e: any) {
      onNotify(e.message || 'Could not load receipt', 'error');
    }
  }

  async function handleParkBill() {
    if (cart.length === 0) return;
    const label = linkedHh?.name || `Counter Walk-in (${cart.length} items)`;
    await apiFetch('/api/v1/parked-bills', {
      method: 'POST',
      body: JSON.stringify({
        label,
        household_id: linkedHh?.id || null,
        payload: { cart, linkedHh, discountRupees },
      }),
    });
    setCart([]);
    setLinkedHh(null);
    setDiscountRupees('0');
    onNotify(`Bill parked: ${label}`, 'info');
    refreshBase();
  }

  async function resumeParked(pk: any) {
    const p = pk.payload || {};
    setCart(p.cart || []);
    setLinkedHh(p.linkedHh || null);
    setDiscountRupees(p.discountRupees || '0');
    await apiFetch(`/api/v1/parked-bills/${pk.id}`, { method: 'DELETE' });
    refreshBase();
  }

  async function handleQuickAddHousehold(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/v1/households', {
        method: 'POST',
        body: JSON.stringify({
          name: newHhName,
          primary_phone: newHhPhone,
          billing_notice_ack: true,
          wa_reminders_opt_in: true,
        }),
      });
      setLinkedHh({ ...res.household, udhaar_paise: 0, phone: newHhPhone });
      setQuickAddOpen(false);
      setNewHhName('');
      setNewHhPhone('');
      onNotify(`Household ${res.household.name} created & linked`, 'success');
      refreshBase();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>{t(uiLang, 'pos_title')}</h1>
          <div className="page-subtitle">{t(uiLang, 'pos_subtitle')}</div>
        </div>
        <div className="row-flex gap-2">
          {lastBill && (
            <GlassButton
              id="btn-last-receipt"
              size="md"
              material="clear"
              icon={<Printer />}
              iconPosition="start"
              onClick={openLastReceipt}
            >
              Last: {lastBill.bill_no}
            </GlassButton>
          )}
          {onOpenBillsRegister && (
            <GlassButton
              id="btn-open-bills-register"
              size="md"
              material="clear"
              icon={<Receipt />}
              iconPosition="start"
              onClick={onOpenBillsRegister}
            >
              All Receipts
            </GlassButton>
          )}
          <GlassButton
            id="btn-toggle-scale"
            size="md"
            material={showScale || serialConnected ? 'tinted' : 'clear'}
            className={showScale || serialConnected ? 'bg-[#0F1A2E] text-white' : ''}
            icon={<Scale />}
            iconPosition="start"
            onClick={() => setShowScale((v) => !v)}
          >
            {serialConnected ? 'Scale Live' : 'Scale'}
          </GlassButton>
          <GlassButton
            id="btn-ai-import-order"
            size="md"
            material="tinted"
            className="bg-[#175CD3] text-white"
            icon={<Sparkles />}
            iconPosition="start"
            aria-label={t(uiLang, 'ai_import_btn')}
            onClick={() => setAiImportOpen(true)}
          >
            {t(uiLang, 'ai_import_btn')}
          </GlassButton>
          {parkedBills.length > 0 && (
            <div className="row-flex gap-2">
              {parkedBills.map((pk) => (
                <GlassButton
                  key={pk.id}
                  size="md"
                  material="clear"
                  icon={<PauseCircle />}
                  iconPosition="start"
                  onClick={() => resumeParked(pk)}
                >
                  Resume: {pk.label}
                </GlassButton>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="pos-grid">
        {/* Left Pane: Search, Categories, Optional Scale, Catalog Tiles */}
        <div className="surface surface-pad">
          <div className="pos-search-bar">
            <GlassInput
              ref={searchInputRef}
              id="pos-search-input"
              size="lg"
              start={<Search />}
              placeholder={t(uiLang, 'search_placeholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              className="w-full"
            />
          </div>

          {/* Fast In-Store Category Quick-Filter Tabs */}
          <div className="mb-3 py-1">
            <GlassTabs<PosCategory>
              aria-label="Product Categories"
              size="sm"
              value={category}
              onValueChange={setCategory}
              options={[
                { value: 'all', label: 'All' },
                { value: 'grains', label: 'Atta & Rice' },
                { value: 'sugar_oil', label: 'Sugar & Oil' },
                { value: 'dal_masala', label: 'Dal & Masala' },
                { value: 'tea_dairy', label: 'Tea & Dairy' },
                { value: 'home_care', label: 'Home Care' },
                { value: 'snacks', label: 'Snacks' },
              ]}
            />
          </div>

          {/* Optional Weighing Scale Strip — tucked behind Scale button until needed */}
          {(showScale || serialConnected) && (
            <div className="scale-strip">
              <div className="row-flex">
                <Scale size={16} color="var(--green)" />
                <span className="text-xs font-bold text-slate-700">
                  {serialConnected ? 'RS-232 Scale Live' : 'Counter Scale (Sim)'}
                </span>
                <span className="scale-lcd">{(scaleGrams / 1000).toFixed(3)} kg</span>
              </div>
              <div className="row-flex gap-2">
                <GlassButtonGroup aria-label="Quick Scale Weights" size="sm" material="clear">
                  {[250, 500, 1000, 1500, 2000].map((g) => (
                    <GlassButtonGroupItem
                      key={g}
                      className={`mono ${scaleGrams === g ? 'text-[#175CD3] font-bold' : ''}`}
                      onClick={() => setScaleGrams(g)}
                    >
                      {g >= 1000 ? `${g / 1000}kg` : `${g}g`}
                    </GlassButtonGroupItem>
                  ))}
                </GlassButtonGroup>
                <GlassButtonGroup aria-label="Scale Controls" size="sm" material="tinted">
                  <GlassButtonGroupItem onClick={applyScaleWeightToLastLoose}>
                    Pull F8
                  </GlassButtonGroupItem>
                  <GlassButtonGroupSeparator />
                  <GlassButtonGroupItem onClick={connectWebSerialScale}>
                    COM Port
                  </GlassButtonGroupItem>
                </GlassButtonGroup>
              </div>
            </div>
          )}

          <div className="row-flex mb-1.5 justify-between">
            <span className="text-xs font-bold text-slate-600">
              ITEMS ({visibleProducts.length}) · TAP TO ADD
            </span>
            <span className="text-xs text-slate-500">
              MRP / Discount only · Tap ₹ on loose items
            </span>
          </div>

          <div className="quick-staples-grid">
            {visibleProducts.map((prod) => {
              const b = prod.batches?.[0];
              const low = prod.stock_bu <= prod.reorder_level_bu;
              const mrpP = b ? Number(b.mrp_paise || 0) : 0;
              const sellP = b ? Number(b.sell_price_paise || 0) : 0;
              const saveP = mrpP > sellP ? mrpP - sellP : 0;
              return (
                <div
                  key={prod.id}
                  className="sku-tile"
                  onClick={() => handleTileClick(prod)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleTileClick(prod);
                    }
                  }}
                >
                  <div>
                    <div className="sku-tile-name">{prod.name}</div>
                    {prod.hindi_name && <div className="sku-tile-hi">{prod.hindi_name}</div>}
                  </div>
                  <div className="sku-tile-foot">
                    <div>
                      <span className="sku-price">
                        {b ? formatINR(sellP) : '—'}
                        <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>/{prod.sell_unit}</span>
                      </span>
                      {saveP > 0 && (
                        <div style={{ fontSize: '0.67rem', marginTop: 1, display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span className="mono" style={{ textDecoration: 'line-through', color: 'var(--text-muted)' }}>
                            MRP {formatINR(mrpP)}
                          </span>
                          <span style={{ color: '#039855', fontWeight: 700 }}>
                            Save {formatINR(saveP)}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="row-flex" style={{ gap: 4 }}>
                      {prod.is_loose ? (
                        <button
                          type="button"
                          className="chip-btn"
                          style={{ padding: '2px 7px', minHeight: 24 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setAmountModalProd(prod);
                            setAmountRupeesInput('50');
                          }}
                          title="Bill by ₹ amount (e.g. ₹50 sugar)"
                        >
                          ₹
                        </button>
                      ) : null}
                      <span className={`badge ${low ? 'badge-red' : ''}`} style={{ padding: '1px 6px', fontSize: '0.68rem' }}>
                        {formatBaseQty(prod.stock_bu, prod.base_unit)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Pane: Household Linker, Cart, Split Payment & Checkout */}
        <div className="cart-pane">
          {/* 3-Second Household Linker */}
          <div className="surface surface-pad">
            <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 700, color: 'var(--text-secondary)' }}>
                {t(uiLang, 'link_hh_title')}
              </span>
              <button type="button" className="btn btn-sm" onClick={() => setQuickAddOpen(true)}>
                <UserPlus size={13} />
                <span>New</span>
              </button>
            </div>

            {linkedHh ? (
              <div className="banner banner-green">
                <div>
                  <div className="row-flex" style={{ gap: 6 }}>
                    <UserCheck size={16} />
                    <strong>{linkedHh.name}</strong>
                    {linkedHh.buyer_gstin && <span className="badge badge-blue">B2B GSTIN</span>}
                  </div>
                  <div style={{ fontSize: 'var(--fs-xs)', marginTop: 2 }}>
                    Udhaar Balance: <strong className="mono">{formatINR(linkedHh.udhaar_paise || 0)}</strong>
                    {linkedHh.credit_limit_paise
                      ? ` / Limit ${formatINR(linkedHh.credit_limit_paise)}`
                      : ''}
                  </div>
                </div>
                <button type="button" className="btn btn-sm" onClick={() => setLinkedHh(null)}>
                  Unlink
                </button>
              </div>
            ) : (
              <div>
                <input
                  id="pos-hh-lookup"
                  type="text"
                  className="input input-sm"
                  placeholder={t(uiLang, 'last4_placeholder')}
                  value={hhQuery}
                  onChange={(e) => setHhQuery(e.target.value)}
                />
                {hhMatches.length > 0 && (
                  <div className="hh-linker-chips">
                    {hhMatches.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className="chip-btn"
                        onClick={() => {
                          setLinkedHh(m);
                          setHhQuery('');
                          setHhMatches([]);
                        }}
                      >
                        {m.name} ({String(m.phone || m.primary_phone || '').slice(-4)}) · Udhaar {formatINR(m.udhaar_paise || 0)}
                      </button>
                    ))}
                  </div>
                )}
                {!hhQuery && regulars.length > 0 && (
                  <div className="hh-linker-chips">
                    {regulars.slice(0, 6).map((r) => {
                      const tone = getAvatarTone(r.name);
                      return (
                        <button
                          key={r.id}
                          type="button"
                          className="chip-btn"
                          onClick={() => setLinkedHh(r)}
                        >
                          <span
                            className="inline-grid size-5 place-items-center rounded-full text-[10px] font-extrabold"
                            style={{ backgroundColor: tone.bg, color: tone.fg }}
                          >
                            {getInitials(r.name)}
                          </span>
                          <span>{r.name}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Cart & Totals */}
          <div className="surface surface-pad">
            <div className="row-flex" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <h3>Bill Cart ({cart.length} lines)</h3>
              {cart.length > 0 && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCart([])}>
                  Clear
                </button>
              )}
            </div>

            {cart.length === 0 ? (
              <div
                className="surface-subtle"
                style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 'var(--fs-sm)' }}
              >
                Click any item on the left, scan a barcode, or paste a WhatsApp order.
              </div>
            ) : (
              <div className="cart-lines">
                <AnimatePresence initial={false}>
                  {cart.map((line) => {
                    const gross =
                      line.amount_paise_mode ??
                      Math.round((line.qty_bu * line.unit_price_paise) / line.base_qty_bu);
                    const step = line.base_unit === 'g' || line.base_unit === 'ml' ? 250 : 1;
                    return (
                      <motion.div
                        key={line.key}
                        layout="position"
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, x: 14 }}
                        transition={OPERATE_EASE}
                        className="cart-line-row"
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 'var(--fs-sm)' }}>{line.name}</div>
                          <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <span>
                              {formatINR(line.unit_price_paise)}/{line.sell_unit}
                            </span>
                            {line.mrp_paise > line.unit_price_paise && (
                              <span className="mono" style={{ textDecoration: 'line-through', color: 'var(--text-muted)' }}>
                                MRP {formatINR(line.mrp_paise)}
                              </span>
                            )}
                            {line.amount_paise_mode ? <span>· ₹ Amount</span> : null}
                          </div>
                        </div>

                        <div className="qty-stepper">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev
                                  .map((c) =>
                                    c.key === line.key
                                      ? { ...c, qty_bu: Math.max(0, c.qty_bu - step), amount_paise_mode: null }
                                      : c,
                                  )
                                  .filter((c) => c.qty_bu > 0),
                              )
                            }
                          >
                            −
                          </button>
                          <span>{formatBaseQty(line.qty_bu, line.base_unit)}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((c) =>
                                  c.key === line.key
                                    ? { ...c, qty_bu: c.qty_bu + step, amount_paise_mode: null }
                                    : c,
                                ),
                              )
                            }
                          >
                            +
                          </button>
                        </div>

                        <div className="mono" style={{ fontWeight: 700, minWidth: 70, textAlign: 'right' }}>
                          {formatINR(gross, true)}
                        </div>

                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          style={{ padding: '0 6px' }}
                          onClick={() => setCart((prev) => prev.filter((c) => c.key !== line.key))}
                          aria-label="Remove item"
                        >
                          <Trash2 size={14} color="var(--red)" />
                        </button>
                      </motion.div>
                    );
                  })}
                </AnimatePresence>
              </div>
            )}

            {/* Totals Breakdown (MRP / Discount Only — GST is always inclusive, never added extra) */}
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 'var(--fs-sm)' }}>
              {totals.itemDiscountPaise > 0 ? (
                <>
                  <div className="row-flex" style={{ justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--text-secondary)' }}>MRP Total</span>
                    <span className="mono">{formatINR(totals.mrpTotalPaise, true)}</span>
                  </div>
                  <div className="row-flex" style={{ justifyContent: 'space-between', color: '#039855' }}>
                    <span>MRP Discount</span>
                    <span className="mono">−{formatINR(totals.itemDiscountPaise, true)}</span>
                  </div>
                </>
              ) : (
                <div className="row-flex" style={{ justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Items Total (MRP)</span>
                  <span className="mono">{formatINR(totals.grossTotalPaise, true)}</span>
                </div>
              )}
              <div className="row-flex" style={{ justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Extra Discount (₹)</span>
                <input
                  type="number"
                  min={0}
                  className="input input-sm mono"
                  style={{ width: 90, textAlign: 'right' }}
                  value={discountRupees}
                  onChange={(e) => setDiscountRupees(e.target.value)}
                />
              </div>
              <div
                className="row-flex"
                style={{
                  justifyContent: 'space-between',
                  paddingTop: 8,
                  borderTop: '1px solid var(--border)',
                  fontSize: 'var(--fs-lg)',
                  fontWeight: 800,
                }}
              >
                <div>
                  <div>Total Payable</div>
                  <div style={{ fontSize: '0.7rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                    Incl. of all taxes
                  </div>
                </div>
                <span id="pos-grand-total" className="mono" style={{ color: 'var(--accent)' }}>
                  <NumberTicker value={Math.round(totals.totalPaise / 100)} prefix="₹" />
                </span>
              </div>
              {totals.totalSavingsPaise > 0 && (
                <div
                  style={{
                    background: '#ECFDF3',
                    color: '#039855',
                    borderRadius: 8,
                    padding: '5px 10px',
                    fontSize: '0.76rem',
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                >
                  Customer saves {formatINR(totals.totalSavingsPaise, true)} on MRP!
                </div>
              )}
              {store?.tax_mode === 'regular' && totals.taxPaise > 0 && (
                <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textAlign: 'right' }}>
                  Includes {formatINR(totals.taxPaise, true)} GST for CA reports (already in MRP — never added extra)
                </div>
              )}
            </div>

            {/* Liquid Glass Checkout Action Bar (Khatabook Emerald / Cobalt / Crimson) */}
            <div className="checkout-bar mt-3.5">
              <GlassButton
                id="btn-pay-cash"
                size="md"
                material="tinted"
                className="w-full bg-[#12B76A] text-white"
                icon={<Banknote />}
                iconPosition="start"
                aria-label={t(uiLang, 'cash_pay')}
                disabled={cart.length === 0 || saving}
                onClick={() => handleQuickPay('cash')}
              >
                {t(uiLang, 'cash_pay')}
              </GlassButton>
              <GlassButton
                id="btn-pay-upi"
                size="md"
                material="tinted"
                className="w-full bg-[#175CD3] text-white"
                icon={<QrCode />}
                iconPosition="start"
                aria-label={t(uiLang, 'upi_pay')}
                disabled={cart.length === 0 || saving}
                onClick={() => handleQuickPay('upi')}
              >
                {t(uiLang, 'upi_pay')}
              </GlassButton>
              <GlassButton
                id="btn-pay-udhaar"
                size="md"
                material="tinted"
                className="w-full bg-[#D92D20] text-white"
                icon={<BookOpen />}
                iconPosition="start"
                aria-label={t(uiLang, 'udhaar_pay')}
                disabled={cart.length === 0 || saving || !linkedHh}
                onClick={() => handleQuickPay('udhaar')}
                title={!linkedHh ? 'Link a household first for Udhaar' : ''}
              >
                {t(uiLang, 'udhaar_pay')}
              </GlassButton>
            </div>

            <div className="row-flex mt-2.5 gap-2">
              <GlassButton
                size="sm"
                material="clear"
                className="flex-1"
                disabled={cart.length === 0}
                onClick={() => {
                  const totalRs = String(totals.totalPaise / 100);
                  setSplitCash(totalRs);
                  setSplitUpi('0');
                  setSplitUdhaar('0');
                  setSplitOpen(true);
                }}
              >
                Split Cash + UPI + Udhaar
              </GlassButton>
              <GlassButton
                size="sm"
                material="clear"
                icon={<PauseCircle />}
                iconPosition="start"
                aria-label={t(uiLang, 'park_bill')}
                disabled={cart.length === 0}
                onClick={handleParkBill}
              >
                {t(uiLang, 'park_bill')}
              </GlassButton>
            </div>
          </div>
        </div>
      </div>

      {/* Multi-MRP Batch Picker Modal */}
      <MotionModal
        open={Boolean(batchPickerProd)}
        onClose={() => setBatchPickerProd(null)}
        ariaLabel="Select MRP Batch"
        maxWidth={420}
      >
        {batchPickerProd && (
          <>
            <div className="modal-header">
              <h3>Select MRP Batch · {batchPickerProd.name}</h3>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setBatchPickerProd(null)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {batchPickerProd.batches.map((b: any) => (
                <button
                  key={b.id}
                  type="button"
                  className="btn"
                  style={{ justifyContent: 'space-between' }}
                  onClick={() => {
                    addProductWithBatch(batchPickerProd, b);
                    setBatchPickerProd(null);
                  }}
                >
                  <span>MRP {formatINR(b.mrp_paise)}</span>
                  <span className="mono" style={{ color: 'var(--accent)', fontWeight: 700 }}>
                    Sell {formatINR(b.sell_price_paise)}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </MotionModal>

      {/* Amount-Based Loose Billing Modal ("₹50 worth of sugar") */}
      <MotionModal
        open={Boolean(amountModalProd)}
        onClose={() => setAmountModalProd(null)}
        ariaLabel="Amount-based loose billing"
        maxWidth={400}
      >
        {amountModalProd && (
          <>
            <div className="modal-header">
              <h3>₹ Amount Loose Billing · {amountModalProd.name}</h3>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAmountModalProd(null)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <p style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-secondary)', marginBottom: 10 }}>
              Rate: {formatINR(amountModalProd.batches[0].sell_price_paise)} / {amountModalProd.sell_unit}
            </p>
            <input
              type="number"
              className="input mono"
              value={amountRupeesInput}
              onChange={(e) => setAmountRupeesInput(e.target.value)}
              autoFocus
            />
            <div className="row-flex" style={{ marginTop: 10 }}>
              {['20', '50', '100', '200'].map((amt) => (
                <button key={amt} type="button" className="chip-btn mono" onClick={() => setAmountRupeesInput(amt)}>
                  ₹{amt}
                </button>
              ))}
              <span className="spacer" />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const amtP = Math.round(Number(amountRupeesInput) * 100);
                  if (amtP > 0) {
                    const b = amountModalProd.batches[0];
                    const calcBu = Math.max(1, Math.round((amtP * amountModalProd.base_qty_bu) / b.sell_price_paise));
                    addProductWithBatch(amountModalProd, b, calcBu, amtP);
                    setAmountModalProd(null);
                  }
                }}
              >
                Add Exact Qty
              </button>
            </div>
          </>
        )}
      </MotionModal>

      {/* Split Payment Modal */}
      <MotionModal
        open={splitOpen}
        onClose={() => setSplitOpen(false)}
        ariaLabel="Split Payment"
        maxWidth={440}
      >
        <div className="modal-header">
          <h3>Split Payment · Total {formatINR(totals.totalPaise)}</h3>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSplitOpen(false)} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="grid-3">
          <div>
            <label className="field-label">Cash (₹)</label>
            <input type="number" className="input mono" value={splitCash} onChange={(e) => setSplitCash(e.target.value)} />
          </div>
          <div>
            <label className="field-label">UPI (₹)</label>
            <input type="number" className="input mono" value={splitUpi} onChange={(e) => setSplitUpi(e.target.value)} />
          </div>
          <div>
            <label className="field-label">Udhaar (₹)</label>
            <input
              type="number"
              className="input mono"
              disabled={!linkedHh}
              value={splitUdhaar}
              onChange={(e) => setSplitUdhaar(e.target.value)}
            />
          </div>
        </div>
        {!linkedHh && (
          <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-secondary)', marginTop: 8 }}>
            Link a household to allocate Udhaar.
          </div>
        )}
        <div className="row-flex" style={{ justifyContent: 'flex-end', marginTop: 14 }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              const cp = Math.round(Number(splitCash || 0) * 100);
              const up = Math.round(Number(splitUpi || 0) * 100);
              const ud = Math.round(Number(splitUdhaar || 0) * 100);
              if (up > 0) {
                setPendingSplitPayload({ cashPaise: cp, upiPaise: up, udhaarPaise: ud });
                setUpiModalAmount(up);
              } else {
                submitBill(cp, up, ud);
              }
            }}
          >
            Complete Bill
          </button>
        </div>
      </MotionModal>

      {/* Owner PIN Override Modal for Credit Limit */}
      <MotionModal
        open={showOverridePrompt}
        onClose={() => setShowOverridePrompt(false)}
        ariaLabel="Credit Limit Override PIN"
        maxWidth={400}
      >
        <div className="modal-header">
          <h3>Credit Limit Exceeded — Owner PIN Required</h3>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShowOverridePrompt(false)} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <label className="field-label">Owner Override PIN (Demo: 1234)</label>
        <input
          type="password"
          className="input mono"
          value={overridePin}
          onChange={(e) => setOverridePin(e.target.value)}
          autoFocus
        />
        <div className="row-flex" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              pendingSplitPayload &&
              submitBill(
                pendingSplitPayload.cashPaise,
                pendingSplitPayload.upiPaise,
                pendingSplitPayload.udhaarPaise,
                overridePin,
              )
            }
          >
            Approve Udhaar
          </button>
        </div>
      </MotionModal>

      {/* Quick Add Household Modal */}
      <MotionModal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        ariaLabel="Quick Add Household"
        maxWidth={420}
      >
        <div className="modal-header">
          <h3>Quick Add Household</h3>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setQuickAddOpen(false)} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <form onSubmit={handleQuickAddHousehold} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <label className="field-label">Household Name</label>
            <input className="input" required value={newHhName} onChange={(e) => setNewHhName(e.target.value)} />
          </div>
          <div>
            <label className="field-label">10-Digit Mobile Number</label>
            <input className="input mono" required value={newHhPhone} onChange={(e) => setNewHhPhone(e.target.value)} />
          </div>
          <div className="row-flex" style={{ justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary">Create &amp; Link</button>
          </div>
        </form>
      </MotionModal>

      <UpiQrModal
        open={upiModalAmount !== null}
        amountPaise={upiModalAmount || 0}
        upiVpa={store?.upi_vpa || 'sharmakirana@okaxis'}
        storeName={store?.name || 'Sharma Kirana'}
        busy={saving}
        onCancel={() => setUpiModalAmount(null)}
        onConfirmReceived={(upiRef, upiUtr) => {
          if (pendingSplitPayload) {
            submitBill(
              pendingSplitPayload.cashPaise,
              pendingSplitPayload.upiPaise,
              pendingSplitPayload.udhaarPaise,
              undefined,
              upiRef,
              upiUtr,
            );
          }
        }}
      />

      {/* Cash Tendered & Change Return Calculator Modal */}
      {(() => {
        const billRupees = totals.totalPaise / 100;
        const tenderedPaise = Math.round(Number(cashTenderRupees || 0) * 100);
        const changePaise = tenderedPaise - totals.totalPaise;
        const canComplete = tenderedPaise >= totals.totalPaise && totals.totalPaise > 0;
        return (
          <MotionModal
            open={cashTenderOpen}
            onClose={saving ? undefined : () => setCashTenderOpen(false)}
            ariaLabel="Cash Checkout Calculator"
            maxWidth={450}
            cardClassName="overflow-visible"
          >
            <div className="modal-header">
              <div className="row-flex">
                <Banknote size={18} color="var(--green)" />
                <h3>Cash Checkout · Change Calculator</h3>
              </div>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCashTenderOpen(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>

            <div className="surface-subtle mb-3 flex items-center justify-between px-3.5 py-3">
              <span className="stat-label">Bill Grand Total</span>
              <span className="mono text-2xl font-extrabold text-[#175CD3]">
                {formatINR(totals.totalPaise)}
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (canComplete) submitBill(totals.totalPaise, 0, 0);
              }}
            >
              <label className="field-label" htmlFor="cash-tendered-input">
                Cash Given by Customer (₹)
              </label>
              <input
                id="cash-tendered-input"
                type="number"
                min={0}
                step="1"
                className="input mono text-lg font-bold"
                value={cashTenderRupees}
                onChange={(e) => setCashTenderRupees(e.target.value)}
                autoFocus
              />

              <div className="row-flex mt-2.5 gap-1.5">
                <button
                  type="button"
                  className="chip-btn mono"
                  onClick={() => setCashTenderRupees(String(billRupees))}
                >
                  Exact (₹{billRupees})
                </button>
                {[50, 100, 200, 500, 1000, 2000].map((note) => (
                  <button
                    key={note}
                    type="button"
                    className="chip-btn mono"
                    onClick={() => setCashTenderRupees(String(note))}
                  >
                    ₹{note}
                  </button>
                ))}
              </div>

              <div
                className={`mt-3 flex items-center justify-between rounded-xl border px-3.5 py-3 ${
                  canComplete
                    ? 'border-[#A6F4C5] bg-[#ECFDF3]'
                    : 'border-[#FECACA] bg-[#FEF2F2]'
                }`}
              >
                <span className="stat-label">
                  {canComplete ? 'Change to Return' : 'Shortfall Remaining'}
                </span>
                <span
                  id="cash-change-return"
                  className={`mono text-2xl font-extrabold ${
                    canComplete ? 'text-[#039855]' : 'text-[#D92D20]'
                  }`}
                >
                  <NumberTicker value={Math.round(Math.abs(changePaise) / 100)} prefix="₹" />
                </span>
              </div>

              <div className="row-flex mt-4 justify-end gap-2">
                <GlassButton size="md" material="clear" onClick={() => setCashTenderOpen(false)}>
                  Cancel
                </GlassButton>
                <GlassButton
                  id="btn-confirm-cash-bill"
                  type="submit"
                  size="md"
                  material="tinted"
                  className="bg-[#12B76A] text-white"
                  icon={<Printer />}
                  iconPosition="start"
                  aria-label="Complete & Print Receipt"
                  disabled={!canComplete || saving}
                >
                  {saving ? 'Saving…' : 'Complete & Print Receipt'}
                </GlassButton>
              </div>
            </form>
          </MotionModal>
        );
      })()}

      <ReceiptModal
        bill={receiptBill}
        onClose={() => setReceiptBill(null)}
        onNotify={onNotify}
      />

      <AiOrderImportModal
        open={aiImportOpen}
        onClose={() => setAiImportOpen(false)}
        onAddItems={(items) => {
          setCart((prev) => [
            ...prev,
            ...items.map((it: any) => ({
              key: `${it.product_id}-${it.batch_id}-${Date.now()}-${Math.random()}`,
              product_id: it.product_id,
              batch_id: it.batch_id,
              name: it.product_name,
              hindi_name: it.hindi_name,
              base_qty_bu: it.base_qty_bu,
              base_unit: it.base_unit || 'count',
              sell_unit: it.sell_unit,
              unit_price_paise: it.unit_price_paise,
              mrp_paise: it.unit_price_paise,
              gst_rate_bp: 0,
              is_loose: false,
              qty_bu: it.qty_bu,
              amount_paise_mode: it.amount_paise ?? null,
            })),
          ]);
          onNotify(`Added ${items.length} AI-parsed items to bill`, 'success');
        }}
      />
    </div>
  );
};
