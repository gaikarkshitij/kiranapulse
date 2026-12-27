import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownLeft,
  Banknote,
  BookOpen,
  ExternalLink,
  FileText,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingCart,
  User,
} from 'lucide-react';
import {
  GlassButton,
  GlassCard,
  GlassSlideToConfirm,
  GlassTabs,
} from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { NumberTicker } from '@/components/magicui/number-ticker';
import { OPERATE_EASE } from '@/components/motion/MotionPrimitives';
import { ReceiptModal } from '@/components/ReceiptModal';
import { apiFetch } from '@/lib/api';
import { getAvatarTone, getInitials } from '@/lib/avatar';
import { formatBaseQty, formatINR, formatShortDate } from '@/lib/format';

interface BillsReceiptsPageProps {
  activeRole: 'owner' | 'helper';
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
  onRepeatBillInPos: (billDetail: any) => void;
  onGoToPos: () => void;
}

type BillFilterMode = 'all' | 'cash' | 'upi' | 'udhaar' | 'split' | 'returned';
type RegisterTab = 'bills' | 'returns';

function paymentBadges(b: any): { label: string; cls: string }[] {
  const tags: { label: string; cls: string }[] = [];
  if (b.cash_paise > 0) tags.push({ label: 'CASH', cls: 'badge-green' });
  if (b.upi_paise > 0) tags.push({ label: 'UPI', cls: 'badge-blue' });
  if (b.udhaar_paise > 0) tags.push({ label: 'UDHAAR', cls: 'badge-red' });
  return tags;
}

export const BillsReceiptsPage: React.FC<BillsReceiptsPageProps> = ({
  activeRole,
  onNotify,
  onRepeatBillInPos,
  onGoToPos,
}) => {
  const [registerTab, setRegisterTab] = useState<RegisterTab>('bills');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<BillFilterMode>('all');
  const [bills, setBills] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({});
  const [returnsList, setReturnsList] = useState<any[]>([]);
  const [selectedBillId, setSelectedBillId] = useState<number | null>(null);
  const [detail, setDetail] = useState<any | null>(null);
  const [receiptModalBill, setReceiptModalBill] = useState<any | null>(null);

  // Inline Return / Credit Note workbench state
  const [returnOpen, setReturnOpen] = useState(false);
  const [returnQtys, setReturnQtys] = useState<Record<number, number>>({});
  const [refundMode, setRefundMode] = useState<'cash' | 'upi' | 'udhaar_credit'>('cash');
  const [returnReason, setReturnReason] = useState('Customer in-store return / exchange');
  const [utrInput, setUtrInput] = useState('');
  const [savingUtr, setSavingUtr] = useState(false);

  async function loadBills() {
    try {
      const [bRes, rRes] = await Promise.all([
        apiFetch(`/api/v1/bills?q=${encodeURIComponent(query)}&mode=${encodeURIComponent(mode)}&limit=100`),
        apiFetch('/api/v1/returns?limit=100'),
      ]);
      const list = bRes.bills || [];
      setBills(list);
      setSummary(bRes.summary || {});
      setReturnsList(rRes.returns || []);
      if (!selectedBillId && list.length > 0) {
        setSelectedBillId(list[0].id);
      }
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  async function loadBillDetail(id: number) {
    try {
      const res = await apiFetch(`/api/v1/bills/${id}`);
      setDetail(res);
      setUtrInput(res.upi_utr || '');
      setReturnOpen(false);
      // Pre-populate remaining returnable quantities
      const initQ: Record<number, number> = {};
      for (const ln of res.lines || []) {
        const rem = Math.max(0, Number(ln.qty_bu) - Number(ln.returned_qty_bu || 0));
        if (rem > 0) initQ[ln.id] = 0;
      }
      setReturnQtys(initQ);
      setRefundMode(res.udhaar_paise > 0 && res.household_id ? 'udhaar_credit' : 'cash');
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      loadBills();
    }, 100);
    return () => clearTimeout(timer);
  }, [query, mode]);

  useEffect(() => {
    if (selectedBillId) loadBillDetail(selectedBillId);
  }, [selectedBillId]);

  function openReturnWorkbench(targetBill?: any) {
    const b = targetBill || detail;
    if (!b) return;
    if (activeRole !== 'owner') {
      onNotify('Owner PIN (1234) required to issue Returns & GST Credit Notes', 'error');
      return;
    }
    const initQ: Record<number, number> = {};
    for (const ln of b.lines || []) {
      const rem = Math.max(0, Number(ln.qty_bu) - Number(ln.returned_qty_bu || 0));
      initQ[ln.id] = rem;
    }
    setReturnQtys(initQ);
    setRefundMode(b.udhaar_paise > 0 && b.household_id ? 'udhaar_credit' : 'cash');
    setReturnOpen(true);
  }

  async function submitReturnCreditNote() {
    if (!detail) return;
    const selectedLines = Object.entries(returnQtys)
      .filter(([, q]) => Number(q) > 0)
      .map(([billLineId, qtyBu]) => ({
        bill_line_id: Number(billLineId),
        qty_bu: Number(qtyBu),
      }));
    if (selectedLines.length === 0) {
      onNotify('Select at least one item quantity to return', 'error');
      throw new Error('No return lines selected');
    }
    const res = await apiFetch('/api/v1/returns', {
      method: 'POST',
      body: JSON.stringify({
        original_bill_id: detail.id,
        lines: selectedLines,
        refund_mode: refundMode,
        reason: returnReason.trim() || 'In-store customer return',
      }),
    });
    onNotify(
      `Credit Note ${res.credit_note_no} issued (${formatINR(res.total_paise, true)} · stock restored)`,
      'success',
    );
    setReturnOpen(false);
    await Promise.all([loadBillDetail(detail.id), loadBills()]);
  }

  function shareReceiptWhatsApp() {
    if (!detail) return;
    const phone = String(detail.buyer_phone || '').replace(/\D/g, '').slice(-10);
    const text = encodeURIComponent(detail.whatsapp_text || `Bill ${detail.bill_no}: ${formatINR(detail.total_paise, true)}`);
    const url = phone.length === 10 ? `https://wa.me/91${phone}?text=${text}` : `https://wa.me/?text=${text}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    onNotify('Receipt opened in WhatsApp', 'success');
  }

  const returnPreviewPaise = detail
    ? (detail.lines || []).reduce((acc: number, ln: any) => {
        const rq = Number(returnQtys[ln.id] || 0);
        if (rq <= 0 || !ln.qty_bu) return acc;
        return acc + Math.round((ln.line_total_paise * rq) / ln.qty_bu);
      }, 0)
    : 0;

  const totalBillCount = query.trim() || mode !== 'all' ? bills.length : (summary.total_bills ?? bills.length);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Bills, Receipts &amp; Sales Returns</h1>
          <div className="page-subtitle">
            In-store bill book · Reprint 58/80mm &amp; A4 GST invoices, share WhatsApp bills, repeat purchases, and issue GST Credit Notes
          </div>
        </div>
        <div className="row-flex gap-2">
          <GlassButton size="md" material="clear" icon={<RefreshCw />} iconPosition="start" onClick={loadBills}>
            Refresh
          </GlassButton>
          <GlassButton
            size="md"
            material="tinted"
            className="bg-[#175CD3] text-white"
            icon={<ShoppingCart />}
            iconPosition="start"
            onClick={onGoToPos}
          >
            New In-Store Bill
          </GlassButton>
        </div>
      </div>

      {/* Unboxed Liquid Glass KPI Strip */}
      <div className="glass-hero-band">
        <div className="grid-4">
          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="flex items-center justify-between">
              <span className="stat-label text-[#175CD3]">Total Billed Sales</span>
              <span className="inline-flex size-8 items-center justify-center rounded-full bg-[#EFF6FF] text-[#175CD3]">
                <Receipt size={16} />
              </span>
            </div>
            <div className="stat-value text-[#175CD3]">
              <NumberTicker value={Math.round((summary.gross_sales_paise || 0) / 100)} prefix="₹" />
            </div>
            <div className="stat-sub">{summary.total_bills || 0} saved in-store receipts</div>
          </GlassCard>

          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="flex items-center justify-between">
              <span className="stat-label text-[#039855]">Cash + UPI Collected</span>
              <span className="inline-flex size-8 items-center justify-center rounded-full bg-[#ECFDF3] text-[#039855]">
                <Banknote size={16} />
              </span>
            </div>
            <div className="stat-value text-[#039855]">
              <NumberTicker
                value={Math.round(((summary.cash_paise || 0) + (summary.upi_paise || 0)) / 100)}
                prefix="₹"
              />
            </div>
            <div className="stat-sub">
              Cash {formatINR(summary.cash_paise || 0)} · UPI {formatINR(summary.upi_paise || 0)}
            </div>
          </GlassCard>

          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="flex items-center justify-between">
              <span className="stat-label text-[#D92D20]">Billed on Udhaar</span>
              <span className="inline-flex size-8 items-center justify-center rounded-full bg-[#FEF2F2] text-[#D92D20]">
                <BookOpen size={16} />
              </span>
            </div>
            <div className="stat-value text-[#D92D20]">
              <NumberTicker value={Math.round((summary.udhaar_paise || 0) / 100)} prefix="₹" />
            </div>
            <div className="stat-sub">Auto-posted to customer khata</div>
          </GlassCard>

          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="flex items-center justify-between">
              <span className="stat-label text-[#B45309]">Credit Notes / Returns</span>
              <span className="inline-flex size-8 items-center justify-center rounded-full bg-[#FFFBEB] text-[#B45309]">
                <RotateCcw size={16} />
              </span>
            </div>
            <div className="stat-value text-[#B45309]">
              <NumberTicker value={Math.round((summary.returned_paise || 0) / 100)} prefix="₹" />
            </div>
            <div className="stat-sub">{summary.return_count || 0} returns with stock reversal</div>
          </GlassCard>
        </div>
      </div>

      {/* Register View Switcher */}
      <div className="row-flex mb-4 justify-between">
        <GlassTabs<RegisterTab>
          aria-label="Receipt Register Section"
          size="md"
          value={registerTab}
          onValueChange={setRegisterTab}
          options={[
            { value: 'bills', label: `Sales Receipts (${totalBillCount})` },
            { value: 'returns', label: `Credit Notes & Returns (${returnsList.length})` },
          ]}
        />
        {registerTab === 'bills' && !query.trim() && mode === 'all' && (summary.total_bills || 0) > bills.length && (
          <span className="text-xs text-slate-500">
            Showing latest {bills.length} of {summary.total_bills} receipts
          </span>
        )}
      </div>

      {registerTab === 'bills' ? (
        <div className="hh-split">
          {/* Left: Searchable Receipts List */}
          <div className="surface surface-pad">
            <div className="mb-3">
              <GlassInput
                id="bills-search-input"
                size="md"
                start={<Search />}
                placeholder="Search Bill No (KP2627…), customer name or phone…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full"
              />
            </div>

            <div className="mb-3 py-1">
              <GlassTabs<BillFilterMode>
                aria-label="Filter Receipts by Mode"
                size="sm"
                value={mode}
                onValueChange={setMode}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'cash', label: 'Cash' },
                  { value: 'upi', label: 'UPI' },
                  { value: 'udhaar', label: 'Udhaar' },
                  { value: 'split', label: 'Split' },
                  { value: 'returned', label: 'Returned' },
                ]}
              />
            </div>

            <div className="flex max-h-[580px] flex-col gap-2 overflow-y-auto pr-0.5">
              {bills.length === 0 ? (
                <div className="surface-subtle p-6 text-center text-sm text-slate-500">
                  No bills match this filter.
                </div>
              ) : (
                bills.map((b) => {
                  const custName = b.buyer_name_snapshot || b.household_name || 'Walk-in Cash';
                  const tone = getAvatarTone(custName);
                  const modes = paymentBadges(b);
                  return (
                    <div
                      key={b.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedBillId(b.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedBillId(b.id);
                        }
                      }}
                      className={`party-row ${selectedBillId === b.id ? 'selected' : ''}`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className="party-avatar"
                          style={{ backgroundColor: tone.bg, color: tone.fg }}
                        >
                          {b.household_id ? getInitials(custName) : <User size={16} />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="mono text-xs font-extrabold text-[#175CD3]">{b.bill_no}</span>
                            {b.status === 'returned' && <span className="badge badge-red">RETURNED</span>}
                            {b.status === 'partial_return' && <span className="badge badge-amber">PARTIAL RET</span>}
                          </div>
                          <div className="truncate font-bold text-[#0F172A]">{custName}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                            <span>{formatShortDate(b.created_at)}</span>
                            <span>· {b.line_count} item{b.line_count === 1 ? '' : 's'}</span>
                            {modes.map((m) => (
                              <span key={m.label} className={`badge ${m.cls}`} style={{ padding: '1px 7px', fontSize: '0.64rem' }}>
                                {m.label}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="party-amount-col">
                        <div className="mono text-sm font-extrabold text-[#0F172A]">
                          {formatINR(b.total_paise, true)}
                        </div>
                        {b.returned_total_paise > 0 ? (
                          <div className="party-micro-label text-[#D92D20]">
                            RET −{formatINR(b.returned_total_paise)}
                          </div>
                        ) : (
                          <div className="party-micro-label text-[#039855]">
                            {b.document_title || (b.tax_mode === 'regular' ? 'TAX INVOICE' : 'BILL OF SUPPLY')}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Full Receipt Inspector, Reprint & Return Workbench */}
          {detail ? (
            <motion.div
              key={detail.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={OPERATE_EASE}
              className="surface surface-pad flex flex-col gap-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="row-flex flex-wrap gap-2">
                    <h2 className="mono text-[#175CD3]">{detail.bill_no}</h2>
                    <span className="badge badge-blue">
                      {detail.document_title || 'TAX INVOICE'}
                    </span>
                    <span
                      className={`badge ${
                        detail.status === 'returned'
                          ? 'badge-red'
                          : detail.status === 'partial_return'
                            ? 'badge-amber'
                            : 'badge-green'
                      }`}
                    >
                      {String(detail.status || 'completed').replace('_', ' ').toUpperCase()}
                    </span>
                    <span className="badge">{String(detail.tax_mode || 'regular').toUpperCase()} GST</span>
                  </div>
                  <div className="mt-1.5 text-xs text-slate-500">
                    Customer: <strong className="text-slate-800">{detail.buyer_name_snapshot || detail.household_name || 'Walk-in Cash'}</strong>
                    {detail.buyer_phone ? ` (${detail.buyer_phone})` : ''}
                    {detail.buyer_gstin_snapshot ? ` · GSTIN ${detail.buyer_gstin_snapshot}` : ''}
                    {' · '}
                    {String(detail.created_at || '').slice(0, 16).replace('T', ' ')}
                    {detail.cashier_name ? ` · Cashier: ${detail.cashier_name}` : ''}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="stat-label">Bill Total</div>
                  <div className="mono text-2xl font-extrabold text-[#0F172A]">
                    {formatINR(detail.total_paise, true)}
                  </div>
                </div>
              </div>

              {/* Liquid Glass Receipt Actions Toolbar (clear primary → secondary → quiet danger hierarchy) */}
              <div className="row-flex gap-2">
                <GlassButton
                  id="btn-reprint-receipt"
                  size="md"
                  material="tinted"
                  className="bg-[#175CD3] text-white"
                  icon={<Printer />}
                  iconPosition="start"
                  onClick={() => setReceiptModalBill(detail)}
                >
                  Thermal / A4 Receipt
                </GlassButton>
                <GlassButton
                  size="md"
                  material="tinted"
                  className="bg-[#12B76A] text-white"
                  icon={<ExternalLink />}
                  iconPosition="start"
                  onClick={shareReceiptWhatsApp}
                >
                  WhatsApp Bill
                </GlassButton>
                <GlassButton
                  size="md"
                  material="clear"
                  icon={<ShoppingCart />}
                  iconPosition="start"
                  onClick={() => onRepeatBillInPos(detail)}
                >
                  Buy Again (POS)
                </GlassButton>
                {activeRole === 'owner' && detail.status !== 'returned' && (
                  <GlassButton
                    id="btn-open-return"
                    size="md"
                    material={returnOpen ? 'tinted' : 'clear'}
                    className={returnOpen ? 'bg-[#D92D20] text-white' : 'text-[#D92D20]'}
                    icon={<RotateCcw />}
                    iconPosition="start"
                    aria-label={returnOpen ? 'Cancel Return' : 'Return / Credit Note'}
                    onClick={() => (returnOpen ? setReturnOpen(false) : openReturnWorkbench(detail))}
                  >
                    {returnOpen ? 'Cancel Return' : 'Return / Credit Note'}
                  </GlassButton>
                )}
              </div>

              {/* Inline Return & Credit Note Workbench */}
              <AnimatePresence initial={false}>
                {returnOpen && (
                  <motion.div
                    key="return-workbench"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={OPERATE_EASE}
                    className="overflow-hidden"
                  >
                    <div className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-4">
                      <div className="row-flex mb-2 justify-between">
                        <strong className="text-sm text-[#991B1B]">
                          Issue Sales Return &amp; GST Credit Note · Restores Shelf Stock Automatically
                        </strong>
                        <span className="mono text-sm font-extrabold text-[#D92D20]">
                          Refund: {formatINR(returnPreviewPaise, true)}
                        </span>
                      </div>

                      <div className="mb-3 space-y-2">
                        {(detail.lines || []).map((ln: any) => {
                          const rem = Math.max(0, Number(ln.qty_bu) - Number(ln.returned_qty_bu || 0));
                          if (rem <= 0) return null;
                          return (
                            <div
                              key={ln.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs"
                            >
                              <div>
                                <div className="font-bold text-slate-900">{ln.product_name_snapshot}</div>
                                <div className="mono text-slate-500">
                                  Sold: {formatBaseQty(ln.qty_bu, ln.base_unit)} · Returnable: {formatBaseQty(rem, ln.base_unit)}
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-slate-500">Return qty ({ln.base_unit || 'pcs'}):</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={rem}
                                  className="input input-sm mono"
                                  style={{ width: 96 }}
                                  value={returnQtys[ln.id] ?? 0}
                                  onChange={(e) => {
                                    const val = Math.max(0, Math.min(rem, Number(e.target.value) || 0));
                                    setReturnQtys((prev) => ({ ...prev, [ln.id]: val }));
                                  }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="mb-3 flex flex-wrap items-center gap-3">
                        <GlassTabs<'cash' | 'upi' | 'udhaar_credit'>
                          aria-label="Refund Mode"
                          size="sm"
                          value={refundMode}
                          onValueChange={setRefundMode}
                          options={[
                            { value: 'cash', label: 'Cash Refund' },
                            { value: 'upi', label: 'UPI Refund' },
                            ...(detail.household_id ? [{ value: 'udhaar_credit' as const, label: 'Credit Udhaar' }] : []),
                          ]}
                        />
                        <input
                          className="input input-sm flex-1"
                          style={{ minWidth: 200 }}
                          placeholder="Return reason (damaged / customer exchange)…"
                          value={returnReason}
                          onChange={(e) => setReturnReason(e.target.value)}
                        />
                      </div>

                      <div className="max-w-md">
                        <GlassSlideToConfirm
                          key={`ret-${detail.id}-${returnPreviewPaise}`}
                          size="sm"
                          fillClassName="bg-[#D92D20] text-white"
                          icon={<RotateCcw size={15} />}
                          pendingLabel="Issuing Credit Note…"
                          successLabel="Credit Note Issued"
                          errorLabel="Select item qty first"
                          resetAfter={2200}
                          disabled={returnPreviewPaise <= 0}
                          onConfirm={submitReturnCreditNote}
                        >
                          {`Slide to refund ${formatINR(returnPreviewPaise, true)} & restock`}
                        </GlassSlideToConfirm>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Itemized Line Items */}
              <div>
                <div className="field-label">Purchased Items ({detail.lines?.length || 0} lines)</div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th>HSN</th>
                        <th>Qty</th>
                        <th>Rate</th>
                        <th>GST</th>
                        <th style={{ textAlign: 'right' }}>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail.lines || []).map((ln: any) => (
                        <tr key={ln.id}>
                          <td>
                            <strong>{ln.product_name_snapshot}</strong>
                            {ln.hindi_name && <div className="text-xs text-slate-500">{ln.hindi_name}</div>}
                            {Number(ln.returned_qty_bu || 0) > 0 && (
                              <span className="badge badge-red mt-1">
                                Returned: {formatBaseQty(ln.returned_qty_bu, ln.base_unit)}
                              </span>
                            )}
                          </td>
                          <td className="mono text-xs">{ln.hsn_snapshot}</td>
                          <td className="mono">{formatBaseQty(ln.qty_bu, ln.base_unit)}</td>
                          <td className="mono">{formatINR(ln.unit_price_paise)}/{ln.sell_unit}</td>
                          <td className="mono">{(Number(ln.tax_rate_bp || 0) / 100).toFixed(0)}%</td>
                          <td className="mono font-bold" style={{ textAlign: 'right' }}>
                            {formatINR(ln.line_total_paise, true)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Payment Split & Tax Summary */}
              <div className="grid-2">
                <div className="surface-subtle p-3.5 text-xs">
                  <div className="stat-label mb-2">Payment Tendered Breakdown</div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span>Cash Collected</span>
                      <span className="mono font-bold text-[#039855]">{formatINR(detail.cash_paise, true)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>UPI Received</span>
                      <span className="mono font-bold text-[#175CD3]">{formatINR(detail.upi_paise, true)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Posted to Udhaar Khata</span>
                      <span className="mono font-bold text-[#D92D20]">{formatINR(detail.udhaar_paise, true)}</span>
                    </div>
                  </div>
                  {Number(detail.upi_paise || 0) > 0 && (
                    <div className="mt-3 border-t border-slate-200 pt-2.5">
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                        <span className="mono text-[11px] text-slate-600">
                          QR Ref: <strong>{detail.upi_ref || detail.bill_no}</strong>
                        </span>
                        <span className={`badge ${detail.upi_reconciled ? 'badge-green' : 'badge-amber'}`}>
                          {detail.upi_reconciled ? 'Matched' : 'Pending Match'}
                        </span>
                      </div>
                      <form
                        className="flex flex-wrap gap-1.5"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setSavingUtr(true);
                          try {
                            const updated = await apiFetch(`/api/v1/bills/${detail.id}/upi-ref`, {
                              method: 'PATCH',
                              body: JSON.stringify({
                                utr: utrInput.trim(),
                                reconciled: Boolean(utrInput.trim()),
                                note: 'Updated from Bills & Receipts',
                              }),
                            });
                            setDetail(updated);
                            onNotify('UPI UTR saved on bill', 'success');
                            loadBills();
                          } catch (err: any) {
                            onNotify(err.message, 'error');
                          } finally {
                            setSavingUtr(false);
                          }
                        }}
                      >
                        <input
                          className="input input-sm mono min-w-[130px] flex-1"
                          placeholder="UTR / Ref No."
                          value={utrInput}
                          onChange={(e) => setUtrInput(e.target.value)}
                          maxLength={40}
                        />
                        <button type="submit" className="btn btn-sm btn-primary shrink-0" disabled={savingUtr}>
                          {savingUtr ? '…' : 'Save UTR'}
                        </button>
                      </form>
                    </div>
                  )}
                </div>

                <div className="surface-subtle p-3.5 text-xs">
                  <div className="stat-label mb-2">Bill Summary (Incl. of All Taxes)</div>
                  <div className="space-y-1.5">
                    {Number(detail.mrp_total_paise || 0) > 0 && Number(detail.total_savings_paise || 0) > 0 && (
                      <div className="flex justify-between">
                        <span>MRP Total</span>
                        <span className="mono">{formatINR(detail.mrp_total_paise, true)}</span>
                      </div>
                    )}
                    {Number(detail.item_discount_paise || 0) > 0 && (
                      <div className="flex justify-between text-[#039855]">
                        <span>MRP Discount</span>
                        <span className="mono">−{formatINR(detail.item_discount_paise, true)}</span>
                      </div>
                    )}
                    {detail.discount_paise > 0 && (
                      <div className="flex justify-between text-[#039855]">
                        <span>Extra Discount</span>
                        <span className="mono">−{formatINR(detail.discount_paise, true)}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-slate-300 pt-1 text-sm font-extrabold">
                      <span>Total Payable</span>
                      <span className="mono text-[#175CD3]">{formatINR(detail.total_paise, true)}</span>
                    </div>
                    {detail.tax_mode === 'regular' && Number(detail.tax_paise || 0) > 0 && (
                      <div className="mono pt-1 text-[11px] text-slate-500">
                        Included GST (in MRP, not added extra): CGST {formatINR(detail.cgst_paise, true)} + SGST{' '}
                        {formatINR(detail.sgst_paise, true)}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Linked Credit Notes */}
              {detail.returns?.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <div className="field-label text-[#B45309]">Linked Credit Notes / Sales Returns</div>
                  <div className="space-y-2">
                    {detail.returns.map((ret: any) => (
                      <div key={ret.id} className="rounded-lg border border-amber-200 bg-white p-2.5 text-xs">
                        <div className="row-flex justify-between">
                          <div>
                            <span className="mono font-bold text-[#D92D20]">{ret.credit_note_no}</span>
                            <span className="ml-2 badge badge-amber">{ret.refund_mode}</span>
                          </div>
                          <span className="mono font-extrabold text-[#D92D20]">
                            −{formatINR(ret.total_paise, true)}
                          </span>
                        </div>
                        <div className="mt-1 text-slate-500">
                          {ret.reason} · {String(ret.created_at || '').slice(0, 16).replace('T', ' ')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          ) : (
            <div className="surface surface-pad text-center text-slate-500">
              Select a receipt on the left to view itemized GST lines, reprint thermal/A4 invoices, or issue a Credit Note.
            </div>
          )}
        </div>
      ) : (
        /* Credit Notes & Returns Register Table */
        <div className="surface surface-pad">
          <div className="row-flex mb-3">
            <FileText size={18} color="var(--brand-red)" />
            <h3>Sales Returns &amp; GST Credit Notes Register</h3>
          </div>
          {returnsList.length === 0 ? (
            <div className="surface-subtle p-6 text-center text-sm text-slate-500">
              No sales returns or credit notes issued yet. Open any bill under Sales Receipts and click <strong>Return / Credit Note</strong>.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Credit Note No</th>
                    <th>Original Bill</th>
                    <th>Customer</th>
                    <th>Refund Mode</th>
                    <th>Reason</th>
                    <th>Date</th>
                    <th style={{ textAlign: 'right' }}>Refund Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {returnsList.map((r) => (
                    <tr key={r.id}>
                      <td className="mono font-bold text-[#D92D20]">{r.credit_note_no}</td>
                      <td>
                        <button
                          type="button"
                          className="chip-btn mono"
                          onClick={() => {
                            setRegisterTab('bills');
                            setSelectedBillId(r.original_bill_id);
                          }}
                        >
                          <ArrowDownLeft size={12} />
                          <span>{r.original_bill_no}</span>
                        </button>
                      </td>
                      <td><strong>{r.customer_name}</strong></td>
                      <td><span className="badge badge-amber">{r.refund_mode}</span></td>
                      <td className="text-xs text-slate-600">{r.reason}</td>
                      <td className="mono text-xs">{formatShortDate(r.created_at)}</td>
                      <td className="mono font-extrabold text-[#D92D20]" style={{ textAlign: 'right' }}>
                        −{formatINR(r.total_paise, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <ReceiptModal
        bill={receiptModalBill}
        onClose={() => setReceiptModalBill(null)}
        onNotify={onNotify}
        onRequestReturn={
          activeRole === 'owner'
            ? (b) => {
                setSelectedBillId(b.id);
                setTimeout(() => openReturnWorkbench(b), 120);
              }
            : undefined
        }
      />
    </div>
  );
};
