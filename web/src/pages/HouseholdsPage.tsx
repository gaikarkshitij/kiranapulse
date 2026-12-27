import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Download,
  ExternalLink,
  GitMerge,
  IndianRupee,
  Printer,
  Search,
  ShieldAlert,
  ShoppingCart,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { BulkImportModal } from '@/components/BulkImportModal';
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

interface HouseholdsPageProps {
  activeRole: 'owner' | 'helper';
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
  onRepeatBillInPos?: (billDetail: any) => void;
}

type HhFilter = 'all' | 'udhaar' | 'ration' | 'leaking' | 'b2b' | 'opted_out';

export const HouseholdsPage: React.FC<HouseholdsPageProps> = ({
  activeRole,
  onNotify,
  onRepeatBillInPos,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<HhFilter>('all');
  const [list, setList] = useState<any[]>([]);
  const [allHouseholds, setAllHouseholds] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<any | null>(null);
  const [receiptModalBill, setReceiptModalBill] = useState<any | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({
    name: '',
    primary_phone: '',
    family_size: '4',
    lang: 'hindi',
    address_note: '',
    credit_limit_rupees: '5000',
    buyer_gstin: '',
    billing_notice_ack: true,
    wa_reminders_opt_in: true,
  });

  const [settleAmount, setSettleAmount] = useState('');
  const [settleMode, setSettleMode] = useState<'cash' | 'upi'>('upi');
  const [extraPhone, setExtraPhone] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');

  async function loadSummary() {
    try {
      const res = await apiFetch('/api/v1/households?q=&filter=all');
      setAllHouseholds(res.households || []);
    } catch {
      // ignore
    }
  }

  async function loadList() {
    try {
      const res = await apiFetch(
        `/api/v1/households?q=${encodeURIComponent(query)}&filter=${encodeURIComponent(filter)}`,
      );
      const items = res.households || [];
      setList(items);
      if (filter === 'all' && !query.trim()) {
        setAllHouseholds(items);
      }
      if (!selectedId && items.length > 0) {
        setSelectedId(items[0].id);
      }
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  async function loadDetail(id: number) {
    try {
      const res = await apiFetch(`/api/v1/households/${id}`);
      setDetail(res);
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  useEffect(() => {
    loadSummary();
  }, []);

  useEffect(() => {
    loadList();
  }, [query, filter]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId]);

  const khataSummary = useMemo(() => {
    const src = allHouseholds.length > 0 ? allHouseholds : list;
    let totalGetPaise = 0;
    let pendingCount = 0;
    let rationCount = 0;
    let b2bCount = 0;
    for (const h of src) {
      if (h.udhaar_paise > 0) {
        totalGetPaise += h.udhaar_paise;
        pendingCount += 1;
      }
      if (h.ration_count > 0) rationCount += 1;
      if (h.buyer_gstin) b2bCount += 1;
    }
    return {
      totalCustomers: src.length,
      totalGetPaise,
      pendingCount,
      rationCount,
      b2bCount,
    };
  }, [allHouseholds, list]);

  async function createHousehold(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/v1/households', {
        method: 'POST',
        body: JSON.stringify({
          name: addForm.name,
          primary_phone: addForm.primary_phone,
          family_size: Number(addForm.family_size) || null,
          lang: addForm.lang,
          address_note: addForm.address_note,
          credit_limit_paise: Math.round(Number(addForm.credit_limit_rupees || 0) * 100),
          buyer_gstin: addForm.buyer_gstin || null,
          billing_notice_ack: addForm.billing_notice_ack,
          wa_reminders_opt_in: addForm.wa_reminders_opt_in,
        }),
      });
      setAddOpen(false);
      setSelectedId(res.household.id);
      loadList();
      loadSummary();
      onNotify('Household created with DPDP consent log', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }

  async function settleUdhaar() {
    if (!detail) return;
    const paise = Math.round(Number(settleAmount || 0) * 100);
    if (paise <= 0) return;
    try {
      await apiFetch(`/api/v1/households/${detail.household.id}/udhaar-settle`, {
        method: 'POST',
        body: JSON.stringify({ amount_paise: paise, mode: settleMode }),
      });
      setSettleAmount('');
      loadDetail(detail.household.id);
      loadList();
      loadSummary();
      onNotify(`Settled ${formatINR(paise)} udhaar`, 'success');
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  async function sendUdhaarReminder(targetId?: number) {
    const id = targetId ?? detail?.household?.id;
    if (!id) return;
    try {
      const res = await apiFetch(`/api/v1/households/${id}/udhaar-reminder`, {
        method: 'POST',
      });
      if (res.links?.wa_me_url) {
        window.open(res.links.wa_me_url, '_blank', 'noopener,noreferrer');
      }
      onNotify('Udhaar UPI payment link opened in WhatsApp', 'success');
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  async function toggleConsent(purpose: 'billing_notice' | 'wa_reminders', action: 'grant' | 'withdraw') {
    if (!detail) return;
    await apiFetch(`/api/v1/households/${detail.household.id}/consents`, {
      method: 'POST',
      body: JSON.stringify({ purpose, action }),
    });
    loadDetail(detail.household.id);
    loadList();
    onNotify(`Consent ${action}ed for ${purpose}`, 'info');
  }

  async function eraseHousehold() {
    if (!detail) return;
    try {
      const res = await apiFetch(`/api/v1/households/${detail.household.id}/erase`, { method: 'POST' });
      onNotify(
        `Erased PII. B2B retained (72mo): ${res.b2b_invoices_retained_72mo}, B2C anonymized: ${res.b2c_invoices_anonymized}`,
        'success',
      );
      loadDetail(detail.household.id);
      loadList();
      loadSummary();
    } catch (e: any) {
      onNotify(e.message, 'error');
      throw e;
    }
  }

  async function addPhone() {
    if (!detail || !extraPhone.trim()) return;
    try {
      await apiFetch(`/api/v1/households/${detail.household.id}/phones`, {
        method: 'POST',
        body: JSON.stringify({ phone: extraPhone, label: 'family' }),
      });
      setExtraPhone('');
      loadDetail(detail.household.id);
      loadList();
      onNotify('Family phone merged under household', 'success');
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  async function mergeWithTarget() {
    if (!detail || !mergeTargetId) return;
    try {
      const res = await apiFetch('/api/v1/households/merge', {
        method: 'POST',
        body: JSON.stringify({
          source_household_id: detail.household.id,
          target_household_id: Number(mergeTargetId),
        }),
      });
      setMergeTargetId('');
      setSelectedId(res.household.id);
      loadList();
      loadSummary();
      onNotify('Duplicate household merged cleanly', 'success');
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  async function exportData() {
    if (!detail) return;
    const data = await apiFetch(`/api/v1/households/${detail.household.id}/export`);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `household-${detail.household.id}-dpdp-export.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const detailAvatar = detail ? getAvatarTone(detail.household.name) : { bg: '#DBEAFE', fg: '#1D4ED8' };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Grahak Khata, Udhaar &amp; DPDP Consents</h1>
          <div className="page-subtitle">
            Digital Bahi-Khata · Multi-phone household ledger, instant WhatsApp UPI reminders &amp; lawful DPDP erasure
          </div>
        </div>
        <div className="row-flex">
          {activeRole === 'owner' && (
            <GlassButton
              size="md"
              material="clear"
              icon={<Upload />}
              iconPosition="start"
              onClick={() => setImportOpen(true)}
            >
              Import Excel / CSV
            </GlassButton>
          )}
          <GlassButton
            id="btn-add-household"
            size="md"
            material="tinted"
            className="bg-[#175CD3] text-white"
            icon={<UserPlus />}
            iconPosition="start"
            onClick={() => setAddOpen(true)}
          >
            Add Customer
          </GlassButton>
        </div>
      </div>

      {/* Unboxed Liquid Glass KPI Strip */}
      <div className="glass-hero-band">
        <div className="grid-3">
          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="flex items-center justify-between">
              <span className="stat-label text-[#039855]">You&apos;ll Get · Total Udhaar</span>
              <span className="inline-flex size-8 items-center justify-center rounded-full bg-[#ECFDF3] text-[#039855]">
                <ArrowDownLeft size={16} />
              </span>
            </div>
            <div className="stat-value text-[#039855]">
              <NumberTicker value={Math.round(khataSummary.totalGetPaise / 100)} prefix="₹" />
            </div>
            <div className="stat-sub">
              Across <strong>{khataSummary.pendingCount}</strong> households with open khata
            </div>
          </GlassCard>

          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="flex items-center justify-between">
              <span className="stat-label text-[#B45309]">Pending Reminders</span>
              <span className="inline-flex size-8 items-center justify-center rounded-full bg-[#FFFBEB] text-[#B45309]">
                <ArrowUpRight size={16} />
              </span>
            </div>
            <div className="stat-value text-[#B45309]">
              <NumberTicker value={khataSummary.pendingCount} suffix=" Parties" />
            </div>
            <div className="stat-sub">
              One-click WhatsApp UPI deep links with zero API cost
            </div>
          </GlassCard>

          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="flex items-center justify-between">
              <span className="stat-label text-[#175CD3]">Regular Khata Directory</span>
              <span className="inline-flex size-8 items-center justify-center rounded-full bg-[#EFF6FF] text-[#175CD3]">
                <Users size={16} />
              </span>
            </div>
            <div className="stat-value text-[#0F172A]">
              <NumberTicker value={khataSummary.totalCustomers} suffix=" Families" />
            </div>
            <div className="stat-sub">
              {khataSummary.rationCount} Monthly Ration · {khataSummary.b2bCount} B2B GSTIN
            </div>
          </GlassCard>
        </div>
      </div>

      <div className="hh-split">
        {/* Left: Khatabook-Style Party Directory */}
        <div className="surface surface-pad">
          <div className="mb-3">
            <GlassInput
              size="md"
              start={<Search />}
              placeholder="Search customer name or last 4 digits…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full"
            />
          </div>

          <div className="mb-3 py-1">
            <GlassTabs<HhFilter>
              aria-label="Filter Households"
              size="sm"
              value={filter}
              onValueChange={setFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'udhaar', label: `Udhaar (${khataSummary.pendingCount})` },
                { value: 'ration', label: 'Ration' },
                { value: 'leaking', label: 'Leaking' },
                { value: 'b2b', label: 'B2B' },
                { value: 'opted_out', label: 'Opt-Out' },
              ]}
            />
          </div>

          <div className="flex max-h-[560px] flex-col gap-2 overflow-y-auto pr-0.5">
            {list.map((h) => {
              const tone = getAvatarTone(h.name);
              const hasDue = h.udhaar_paise > 0;
              return (
                <div
                  key={h.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedId(h.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(h.id);
                    }
                  }}
                  className={`party-row ${selectedId === h.id ? 'selected' : ''}`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className="party-avatar"
                      style={{ backgroundColor: tone.bg, color: tone.fg }}
                    >
                      {getInitials(h.name)}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate font-bold text-[#0F172A]">{h.name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        <span className="mono">{h.primary_phone || 'Erased'}</span>
                        <span>· {h.bill_count} bills</span>
                        {h.ration_count > 0 && <span className="badge badge-blue">Ration</span>}
                        {h.buyer_gstin && <span className="badge">B2B</span>}
                        {h.status !== 'active' && <span className="badge badge-red">{h.status}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="party-amount-col">
                    {hasDue ? (
                      <>
                        <div className="mono text-sm font-extrabold text-[#039855]">
                          {formatINR(h.udhaar_paise)}
                        </div>
                        <div className="party-micro-label text-[#039855]">YOU&apos;LL GET</div>
                        <button
                          type="button"
                          className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-bold text-[#175CD3] hover:underline"
                          onClick={(e) => {
                            e.stopPropagation();
                            sendUdhaarReminder(h.id);
                          }}
                        >
                          <span>Remind</span>
                          <ChevronRight size={12} />
                        </button>
                      </>
                    ) : (
                      <>
                        <div className="mono text-xs font-semibold text-slate-400">₹0</div>
                        <div className="party-micro-label text-slate-400">SETTLED</div>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Household Detail Panel (Plain crisp panel with Liquid Glass controls) */}
        {detail && (
          <motion.div
            key={detail.household.id}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={OPERATE_EASE}
            className="surface surface-pad flex flex-col gap-4"
          >
            <div className="row-flex justify-between">
              <div className="flex items-center gap-3">
                <div
                  className="party-avatar"
                  style={{ width: 46, height: 46, fontSize: '0.95rem', backgroundColor: detailAvatar.bg, color: detailAvatar.fg }}
                >
                  {getInitials(detail.household.name)}
                </div>
                <div>
                  <h2>{detail.household.name}</h2>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {detail.household.address_note || 'No address note'}
                    {detail.household.buyer_gstin && ` · GSTIN: ${detail.household.buyer_gstin}`}
                  </div>
                </div>
              </div>
              <div className="row-flex">
                <span className={`badge ${detail.household.status === 'active' ? 'badge-green' : 'badge-red'}`}>
                  {detail.household.status.toUpperCase()}
                </span>
                <GlassButton
                  size="sm"
                  material="clear"
                  icon={<Download />}
                  iconPosition="start"
                  onClick={exportData}
                >
                  DPDP Export
                </GlassButton>
              </div>
            </div>

            {/* Khatabook-Inspired Running Udhaar Ledger Strip */}
            <div
              className="rounded-2xl border p-4"
              style={{
                background:
                  detail.udhaar_balance_paise > 0
                    ? 'linear-gradient(135deg, #ECFDF3 0%, #FFFFFF 75%)'
                    : 'var(--bg-subtle)',
                borderColor: detail.udhaar_balance_paise > 0 ? '#A6F4C5' : 'var(--border)',
              }}
            >
              <div className="row-flex justify-between">
                <div>
                  <div className="stat-label">
                    {detail.udhaar_balance_paise > 0 ? "You'll Get · Running Udhaar Balance" : 'Running Udhaar Balance'}
                  </div>
                  <div
                    className="stat-value"
                    style={{
                      fontSize: '1.6rem',
                      color: detail.udhaar_balance_paise > 0 ? 'var(--green)' : 'var(--text-secondary)',
                    }}
                  >
                    <NumberTicker
                      value={detail.udhaar_balance_paise / 100}
                      prefix="₹"
                      decimalPlaces={2}
                    />
                  </div>
                </div>
                {detail.udhaar_balance_paise > 0 && (
                  <GlassButton
                    size="md"
                    material="tinted"
                    className="bg-[#12B76A] text-white"
                    icon={<ExternalLink />}
                    iconPosition="start"
                    onClick={() => sendUdhaarReminder()}
                  >
                    WhatsApp UPI Link
                  </GlassButton>
                )}
              </div>

              {detail.udhaar_balance_paise > 0 && activeRole === 'owner' && (
                <div className="mt-3 flex flex-wrap items-center gap-2.5 border-t border-slate-200/80 pt-3">
                  <input
                    type="number"
                    className="input input-sm mono"
                    style={{ width: 140 }}
                    placeholder="Settle ₹"
                    value={settleAmount}
                    onChange={(e) => setSettleAmount(e.target.value)}
                  />
                  <GlassTabs<'upi' | 'cash'>
                    aria-label="Settlement Mode"
                    size="sm"
                    value={settleMode}
                    onValueChange={setSettleMode}
                    options={[
                      { value: 'upi', label: 'UPI' },
                      { value: 'cash', label: 'Cash' },
                    ]}
                  />
                  <GlassButton
                    size="sm"
                    material="tinted"
                    className="bg-[#175CD3] text-white"
                    icon={<IndianRupee />}
                    iconPosition="start"
                    disabled={!Number(settleAmount)}
                    onClick={settleUdhaar}
                  >
                    Record Payment
                  </GlassButton>
                </div>
              )}
            </div>

            {/* Linked Family Phones + Merge (clean 2-column grid, zero input truncation or orphaned buttons) */}
            <div>
              <div className="field-label">Family Phone Numbers (any number links to this household)</div>
              <div className="row-flex mb-2.5">
                {detail.phones.map((p: any) => (
                  <span key={p.phone} className="badge mono">
                    {p.phone} ({p.label})
                  </span>
                ))}
              </div>
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center gap-2">
                  <input
                    className="input input-sm mono min-w-0 flex-1"
                    placeholder="Add spouse/son mobile"
                    value={extraPhone}
                    onChange={(e) => setExtraPhone(e.target.value)}
                  />
                  <GlassButton size="sm" material="clear" onClick={addPhone}>
                    Add Phone
                  </GlassButton>
                </div>
                {activeRole === 'owner' && (
                  <div className="flex items-center gap-2">
                    <select
                      className="select select-sm min-w-0 flex-1"
                      value={mergeTargetId}
                      onChange={(e) => setMergeTargetId(e.target.value)}
                    >
                      <option value="">Merge duplicate into…</option>
                      {list
                        .filter((x) => x.id !== detail.household.id && x.status !== 'anonymized')
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            #{x.id} {x.name}
                          </option>
                        ))}
                    </select>
                    <GlassButton
                      size="sm"
                      material="clear"
                      icon={<GitMerge />}
                      iconPosition="start"
                      disabled={!mergeTargetId}
                      onClick={mergeWithTarget}
                    >
                      Merge
                    </GlassButton>
                  </div>
                )}
              </div>
            </div>

            {/* Staple Predictions Timeline */}
            <div>
              <div className="field-label">Tracked Household Staples &amp; Predictions</div>
              <div className="table-wrap">
                <table className="table table-compact">
                  <thead>
                    <tr>
                      <th>Staple</th>
                      <th>Method</th>
                      <th>Cycle</th>
                      <th>Next Due</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.predictions.map((p: any) => (
                      <tr key={p.staple_group_id}>
                        <td>
                          <strong>{p.canonical_name}</strong>
                          <div className="text-xs text-slate-500">
                            Last: {formatShortDate(p.last_purchase_date)} ({formatBaseQty(p.last_qty_bu, p.base_unit)})
                          </div>
                        </td>
                        <td><span className="badge">{p.method}</span></td>
                        <td className="mono">{p.cycle_days ? `${p.cycle_days}d` : '—'}</td>
                        <td className="mono whitespace-nowrap">{formatShortDate(p.predicted_date)}</td>
                        <td>
                          <span
                            className={`badge ${
                              p.status === 'due'
                                ? 'badge-blue'
                                : p.status === 'possible_leakage'
                                  ? 'badge-red'
                                  : 'badge-green'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Customer In-Store Purchase History & Receipts (compact columns: zero horizontal overflow at 1280px) */}
            <div>
              <div className="field-label">
                In-Store Purchase History &amp; Receipts ({detail.bills?.length || 0} recent bills)
              </div>
              {detail.bills?.length > 0 ? (
                <div className="table-wrap max-h-[240px] overflow-y-auto">
                  <table className="table table-compact">
                    <thead>
                      <tr>
                        <th>Bill No</th>
                        <th>Date</th>
                        <th>Mode</th>
                        <th style={{ textAlign: 'right' }}>Total</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.bills.slice(0, 12).map((b: any) => (
                        <tr key={b.id}>
                          <td className="whitespace-nowrap">
                            <span className="mono font-bold text-[#175CD3]">{b.bill_no}</span>
                            {b.status !== 'completed' && (
                              <span className="badge badge-amber ml-1">{b.status}</span>
                            )}
                          </td>
                          <td className="mono whitespace-nowrap text-xs">{formatShortDate(b.created_at)}</td>
                          <td className="text-xs">
                            <div className="flex flex-wrap gap-1">
                              {b.cash_paise > 0 && <span className="badge badge-green">Cash</span>}
                              {b.upi_paise > 0 && <span className="badge badge-blue">UPI</span>}
                              {b.udhaar_paise > 0 && <span className="badge badge-red">Udhaar</span>}
                            </div>
                          </td>
                          <td className="mono whitespace-nowrap font-bold" style={{ textAlign: 'right' }}>
                            {formatINR(b.total_paise, true)}
                          </td>
                          <td className="whitespace-nowrap" style={{ textAlign: 'right' }}>
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{ padding: '0 9px', minHeight: 30 }}
                                onClick={async () => {
                                  const full = await apiFetch(`/api/v1/bills/${b.id}`);
                                  setReceiptModalBill(full);
                                }}
                              >
                                <Printer size={12} />
                                <span>Receipt</span>
                              </button>
                              {onRepeatBillInPos && (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  style={{ padding: '0 8px', minHeight: 30 }}
                                  title="Load items into Counter POS"
                                  aria-label={`Repeat bill ${b.bill_no} in POS`}
                                  onClick={async () => {
                                    const full = await apiFetch(`/api/v1/bills/${b.id}`);
                                    onRepeatBillInPos(full);
                                  }}
                                >
                                  <ShoppingCart size={12} />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="surface-subtle p-3 text-xs text-slate-500">
                  No in-store bills recorded yet for this household.
                </div>
              )}
            </div>

            {/* Khatabook-Style Udhaar Passbook Entries */}
            {detail.udhaar_ledger?.length > 0 && (
              <div>
                <div className="field-label">Khata Passbook Entries (You Gave / You Got)</div>
                <div className="table-wrap max-h-[190px] overflow-y-auto">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Note</th>
                        <th style={{ textAlign: 'right' }}>You Gave (Udhaar)</th>
                        <th style={{ textAlign: 'right' }}>You Got (Paid)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.udhaar_ledger.slice(0, 12).map((entry: any) => (
                        <tr key={entry.id}>
                          <td className="mono whitespace-nowrap text-xs">{formatShortDate(entry.at)}</td>
                          <td className="text-xs">{entry.note}</td>
                          <td className="mono whitespace-nowrap font-bold text-[#D92D20]" style={{ textAlign: 'right' }}>
                            {entry.debit_paise > 0 ? formatINR(entry.debit_paise, true) : '—'}
                          </td>
                          <td className="mono whitespace-nowrap font-bold text-[#039855]" style={{ textAlign: 'right' }}>
                            {entry.credit_paise > 0 ? formatINR(entry.credit_paise, true) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* DPDP Consent Log & Lawful Erasure (guarded with GlassSlideToConfirm) */}
            <div className="surface-subtle p-4">
              <div className="row-flex mb-2 justify-between">
                <strong>DPDP Consent Log &amp; Right to Erasure</strong>
                <GlassButton
                  size="sm"
                  material="clear"
                  onClick={() =>
                    toggleConsent(
                      'wa_reminders',
                      detail.household.status === 'active' ? 'withdraw' : 'grant',
                    )
                  }
                >
                  {detail.household.status === 'active' ? 'Withdraw WA Opt-In' : 'Re-Grant WA Opt-In'}
                </GlassButton>
              </div>
              <div className="mb-3 text-xs text-slate-600">
                <ShieldAlert size={13} className="mr-1 inline align-middle text-[#D92D20]" />
                Erasure blocks if udhaar &gt; ₹0 (legitimate debt retention), keeps B2B GSTIN invoices for 72 months (CGST s.36), and anonymizes B2C cash bills.
              </div>

              {activeRole === 'owner' && detail.household.status !== 'anonymized' && (
                <div className="mb-3 max-w-md">
                  <GlassSlideToConfirm
                    key={detail.household.id}
                    size="sm"
                    fillClassName="bg-[#D92D20] text-white"
                    icon={<Trash2 size={15} />}
                    pendingLabel="Erasing PII…"
                    successLabel="Household PII Erased"
                    errorLabel="Blocked (Open Udhaar)"
                    resetAfter={2200}
                    onConfirm={eraseHousehold}
                  >
                    Slide to erase PII (DPDP)
                  </GlassSlideToConfirm>
                </div>
              )}

              {detail.consents.slice(0, 4).map((c: any) => (
                <div key={c.id} className="mono text-[11px] text-slate-500">
                  {c.at} · {c.purpose} → <strong>{c.action}</strong> ({c.notice_version})
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </div>

      {/* Add Household Modal */}
      {addOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="modal-header">
              <h3>New Regular Customer (DPDP Consent Capture)</h3>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAddOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={createHousehold} className="flex flex-col gap-3">
              <div className="grid-2">
                <div>
                  <label className="field-label">Household / Party Name</label>
                  <input className="input" required value={addForm.name} onChange={(e) => setAddForm({ ...addForm, name: e.target.value })} />
                </div>
                <div>
                  <label className="field-label">Primary 10-Digit Phone</label>
                  <input className="input mono" required value={addForm.primary_phone} onChange={(e) => setAddForm({ ...addForm, primary_phone: e.target.value })} />
                </div>
              </div>
              <div className="grid-3">
                <div>
                  <label className="field-label">Family Size</label>
                  <input type="number" className="input" value={addForm.family_size} onChange={(e) => setAddForm({ ...addForm, family_size: e.target.value })} />
                </div>
                <div>
                  <label className="field-label">Preferred Language</label>
                  <select className="select" value={addForm.lang} onChange={(e) => setAddForm({ ...addForm, lang: e.target.value })}>
                    <option value="hindi">Hindi</option>
                    <option value="hinglish">Hinglish</option>
                    <option value="english">English</option>
                    <option value="marathi">Marathi</option>
                    <option value="telugu">Telugu</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Udhaar Limit (₹)</label>
                  <input type="number" className="input mono" value={addForm.credit_limit_rupees} onChange={(e) => setAddForm({ ...addForm, credit_limit_rupees: e.target.value })} />
                </div>
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Delivery Address Note</label>
                  <input className="input" value={addForm.address_note} onChange={(e) => setAddForm({ ...addForm, address_note: e.target.value })} />
                </div>
                <div>
                  <label className="field-label">Buyer GSTIN (B2B only, optional)</label>
                  <input className="input mono" value={addForm.buyer_gstin} onChange={(e) => setAddForm({ ...addForm, buyer_gstin: e.target.value })} />
                </div>
              </div>

              <label className="row-flex cursor-pointer text-sm">
                <input type="checkbox" checked={addForm.billing_notice_ack} onChange={(e) => setAddForm({ ...addForm, billing_notice_ack: e.target.checked })} />
                <span>Customer shown local billing &amp; udhaar privacy notice</span>
              </label>
              <label className="row-flex cursor-pointer text-sm">
                <input type="checkbox" checked={addForm.wa_reminders_opt_in} onChange={(e) => setAddForm({ ...addForm, wa_reminders_opt_in: e.target.checked })} />
                <span>Separate opt-in for WhatsApp staple reminders (can withdraw anytime)</span>
              </label>

              <div className="row-flex mt-2 justify-end">
                <GlassButton type="submit" size="md" material="tinted" className="bg-[#175CD3] text-white">
                  Save Customer
                </GlassButton>
              </div>
            </form>
          </div>
        </div>
      )}
      <ReceiptModal
        bill={receiptModalBill}
        onClose={() => setReceiptModalBill(null)}
        onNotify={onNotify}
      />
      <BulkImportModal
        open={importOpen}
        mode="udhaar"
        onClose={() => setImportOpen(false)}
        onImported={() => {
          loadList();
          loadSummary();
        }}
        onNotify={onNotify}
      />
    </div>
  );
};
