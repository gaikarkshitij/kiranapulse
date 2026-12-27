import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileCode2, QrCode, RefreshCw, Upload } from 'lucide-react';
import {
  GlassButton,
  GlassCard,
} from '@/components/liquid-glass';
import { NumberTicker } from '@/components/magicui/number-ticker';
import { TallyExportPanel } from '@/components/TallyExportPanel';
import { apiFetch, downloadApiFile } from '@/lib/api';
import { getAvatarTone, getInitials } from '@/lib/avatar';
import { formatINR } from '@/lib/format';

interface ReportsGstPageProps {
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
}

export const ReportsGstPage: React.FC<ReportsGstPageProps> = ({ onNotify }) => {
  const [data, setData] = useState<any | null>(null);
  const [audit, setAudit] = useState<any[]>([]);
  const [period, setPeriod] = useState(new Date().toISOString().slice(0, 7));

  // Day-end UPI reconciliation state
  const [upiDate, setUpiDate] = useState(new Date().toISOString().slice(0, 10));
  const [upiRep, setUpiRep] = useState<any | null>(null);
  const [stmtFile, setStmtFile] = useState<File | null>(null);
  const [stmtPreview, setStmtPreview] = useState<any | null>(null);
  const [stmtBusy, setStmtBusy] = useState(false);
  const [utrDrafts, setUtrDrafts] = useState<Record<number, string>>({});

  async function load() {
    try {
      const [ov, au, urep] = await Promise.all([
        apiFetch(`/api/v1/reports/overview?period=${encodeURIComponent(period)}`),
        apiFetch('/api/v1/reports/audit-log?limit=25'),
        apiFetch(`/api/v1/reports/upi-reconciliation?date=${encodeURIComponent(upiDate)}`),
      ]);
      setData(ov);
      setAudit(au.entries || []);
      setUpiRep(urep);
      const drafts: Record<number, string> = {};
      for (const p of urep.payments || []) {
        drafts[p.id] = p.utr || '';
      }
      setUtrDrafts(drafts);
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  async function loadUpiOnly(dateStr: string) {
    try {
      const urep = await apiFetch(`/api/v1/reports/upi-reconciliation?date=${encodeURIComponent(dateStr)}`);
      setUpiRep(urep);
      setStmtPreview(null);
      setStmtFile(null);
      const drafts: Record<number, string> = {};
      for (const p of urep.payments || []) {
        drafts[p.id] = p.utr || '';
      }
      setUtrDrafts(drafts);
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  useEffect(() => {
    load();
  }, [period]);

  useEffect(() => {
    if (data) {
      void loadUpiOnly(upiDate);
    }
  }, [upiDate]);

  async function handleStatementFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] || null;
    e.target.value = '';
    if (!f) return;
    setStmtFile(f);
    setStmtBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', f);
      fd.append('date', upiDate);
      fd.append('dry_run', 'true');
      const res = await apiFetch('/api/v1/reports/upi-reconciliation/import', { method: 'POST', body: fd });
      setStmtPreview(res);
    } catch (err: any) {
      setStmtPreview(null);
      onNotify(err.message || 'Could not parse statement file', 'error');
    } finally {
      setStmtBusy(false);
    }
  }

  async function applyStatementMatches() {
    if (!stmtFile) return;
    setStmtBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', stmtFile);
      fd.append('date', upiDate);
      fd.append('dry_run', 'false');
      const res = await apiFetch('/api/v1/reports/upi-reconciliation/import', { method: 'POST', body: fd });
      onNotify(
        `Matched ${res.summary.matched_count} UPI payment${res.summary.matched_count === 1 ? '' : 's'}` +
          (res.summary.unmatched_statement_count
            ? ` · ${res.summary.unmatched_statement_count} unmatched bank credit(s) flagged`
            : ''),
        'success',
      );
      setStmtPreview(null);
      setStmtFile(null);
      await loadUpiOnly(upiDate);
    } catch (err: any) {
      onNotify(err.message || 'Reconciliation failed', 'error');
    } finally {
      setStmtBusy(false);
    }
  }

  async function manualTogglePayment(paymentId: number, nextReconciled: boolean) {
    try {
      const updated = await apiFetch('/api/v1/reports/upi-reconciliation/manual-match', {
        method: 'POST',
        body: JSON.stringify({
          payment_id: paymentId,
          utr: (utrDrafts[paymentId] || '').trim(),
          reconciled: nextReconciled,
          note: nextReconciled ? 'Verified at day-end' : 'Reset to pending',
        }),
      });
      setUpiRep(updated);
      onNotify(nextReconciled ? 'UPI payment marked matched' : 'UPI payment reset to pending', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  }

  if (!data) return <div className="surface surface-pad">Loading GST &amp; Financial Reports…</div>;

  const { daily_close: dc, udhaar_aging: ag, pnl_and_valuation: pnl, gst } = data;
  const upiSum = upiRep?.summary || {};
  const upiMonth = upiRep?.monthly_tracker || {};
  const monthPct = Math.min(100, Number(upiMonth.pct_of_limit || 0));

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>GST Returns, Day-End UPI Match &amp; Financial Reports</h1>
          <div className="page-subtitle">
            Owner-restricted · Statutory packs &amp; schema updates stay free for the life of the licence
          </div>
        </div>
        <div className="row-flex">
          <input
            type="month"
            className="input input-sm mono"
            style={{ width: 165, height: 40 }}
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          />
          <GlassButton size="md" material="clear" icon={<RefreshCw />} iconPosition="start" onClick={load}>
            Refresh
          </GlassButton>
          <GlassButton
            size="md"
            material="tinted"
            className="bg-[#175CD3] text-white"
            icon={<Download />}
            iconPosition="start"
            onClick={() =>
              void downloadApiFile(
                `/api/v1/reports/gstr1.json?period=${encodeURIComponent(period)}`,
                `gstr1-${period}.json`,
              ).catch((e: any) => onNotify(e.message, 'error'))
            }
          >
            GSTR-1 JSON
          </GlassButton>
          <GlassButton
            size="md"
            material="tinted"
            className="bg-[#12B76A] text-white"
            icon={<FileCode2 />}
            iconPosition="start"
            onClick={() =>
              void downloadApiFile(
                `/api/v1/reports/tally.xml?period=${encodeURIComponent(period)}`,
                `tally-${period}.xml`,
              ).catch((e: any) => onNotify(e.message, 'error'))
            }
          >
            Tally XML
          </GlassButton>
        </div>
      </div>

      {/* Unboxed Daily Close & Simple P&L Liquid Glass KPI Strip */}
      <div className="glass-hero-band">
        <div className="grid-4">
          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="stat-label">Today&apos;s Counter Close ({dc.date})</div>
            <div className="stat-value text-[#175CD3]">
              <NumberTicker value={Math.round((dc.gross_sales_paise || 0) / 100)} prefix="₹" />
            </div>
            <div className="stat-sub">
              {dc.bill_count} bills · Cash {formatINR(dc.expected_cash_drawer_paise)} · UPI {formatINR(dc.expected_upi_bank_paise)}
            </div>
          </GlassCard>
          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="stat-label">30-Day Net Sales</div>
            <div className="stat-value">
              <NumberTicker value={Math.round((pnl.net_sales_paise || 0) / 100)} prefix="₹" />
            </div>
            <div className="stat-sub">Output GST {formatINR(pnl.output_tax_paise)} across {pnl.bill_count} bills</div>
          </GlassCard>
          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="stat-label text-[#039855]">Est. Gross Profit (30d)</div>
            <div className="stat-value text-[#039855]">
              <NumberTicker value={Math.round((pnl.estimated_gross_profit_paise || 0) / 100)} prefix="₹" />
            </div>
            <div className="stat-sub">Margin {pnl.gross_margin_pct}%</div>
          </GlassCard>
          <GlassCard className="rounded-2xl border border-slate-200/80 p-4" tint={0.84}>
            <div className="stat-label">Closing Stock Valuation</div>
            <div className="stat-value">
              <NumberTicker value={Math.round((pnl.stock_cost_valuation_paise || 0) / 100)} prefix="₹" />
            </div>
            <div className="stat-sub">Retail value: {formatINR(pnl.stock_retail_valuation_paise)}</div>
          </GlassCard>
        </div>
      </div>

      {/* Day-End UPI Reconciliation & Monthly ₹1 Lakh Tracker */}
      <div className="surface surface-pad mb-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="row-flex gap-2">
              <QrCode size={18} className="text-[#175CD3]" />
              <h3>Day-End UPI Reconciliation</h3>
            </div>
            <div className="text-xs text-slate-500">
              Upload your VoxPayment / GPay / Paytm / Bank statement (.csv or .xlsx) to auto-match UPI bills by UTR, QR Bill Ref (<span className="mono">tr</span>), and amount
            </div>
          </div>
          <div className="row-flex flex-wrap gap-2">
            <input
              type="date"
              className="input input-sm mono"
              style={{ width: 155, height: 36 }}
              value={upiDate}
              onChange={(e) => setUpiDate(e.target.value)}
            />
            <GlassButton
              size="sm"
              material="clear"
              icon={<Download />}
              iconPosition="start"
              onClick={() =>
                void downloadApiFile(
                  `/api/v1/import/templates/upi-statement.csv?date=${encodeURIComponent(upiDate)}`,
                  `upi-statement-sample-${upiDate}.csv`,
                ).catch((e: any) => onNotify(e.message, 'error'))
              }
            >
              Sample Statement CSV
            </GlassButton>
            <label className="btn btn-sm btn-primary cursor-pointer">
              <Upload size={14} />
              <span>{stmtBusy ? 'Matching…' : 'Upload UPI Statement'}</span>
              <input
                type="file"
                accept=".csv,.xlsx,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={handleStatementFile}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {/* Summary KPI Strip + ₹1 Lakh Monthly Tracker */}
        <div className="grid-4 mb-3 gap-2.5">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="stat-label">UPI Bills ({upiDate})</div>
            <div className="mono mt-1 text-lg font-bold text-slate-900">
              {formatINR(upiSum.expected_paise || 0, true)}
            </div>
            <div className="text-xs text-slate-500">{upiSum.expected_count || 0} payment(s)</div>
          </div>
          <div className="rounded-xl border border-[#A6F4C5] bg-[#ECFDF3] p-3">
            <div className="stat-label text-[#039855]">Matched in Bank</div>
            <div className="mono mt-1 text-lg font-bold text-[#039855]">
              {formatINR(upiSum.reconciled_paise || 0, true)}
            </div>
            <div className="text-xs text-[#039855]">{upiSum.reconciled_count || 0} verified</div>
          </div>
          <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3">
            <div className="stat-label text-[#B45309]">Pending / Missing</div>
            <div className="mono mt-1 text-lg font-bold text-[#B45309]">
              {formatINR(upiSum.pending_paise || 0, true)}
            </div>
            <div className="text-xs text-[#B45309]">{upiSum.pending_count || 0} not matched yet</div>
          </div>
          <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3">
            <div className="stat-label text-[#D92D20]">Extra in Statement</div>
            <div className="mono mt-1 text-lg font-bold text-[#D92D20]">
              {formatINR(upiSum.unmatched_statement_paise || 0, true)}
            </div>
            <div className="text-xs text-[#D92D20]">
              {upiSum.unmatched_statement_count || 0} credit(s) without a bill
            </div>
          </div>
        </div>

        {/* Monthly Small-Merchant ₹1 Lakh UPI Tracker */}
        <div className="surface-subtle mb-3 p-3">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700">
              UPI Received in {upiMonth.month || upiDate.slice(0, 7)} ({upiMonth.txn_count || 0} txns):{' '}
              <strong className="mono text-[#175CD3]">{formatINR(upiMonth.received_paise || 0, true)}</strong>
            </span>
            <span className="text-slate-500">
              {upiMonth.pct_of_limit || 0}% of ₹1,00,000 small-merchant zero-MDR threshold (NPCI MDR currently deferred)
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${monthPct}%`,
                backgroundColor: monthPct >= 90 ? '#D92D20' : monthPct >= 70 ? '#F79009' : '#12B76A',
              }}
            />
          </div>
        </div>

        {/* Statement Upload Dry-Run Preview Banner */}
        {stmtPreview && (
          <div className="mb-3 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-3.5 text-xs">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-[#175CD3]">
                Preview: {stmtPreview.filename} ({stmtPreview.summary.statement_rows} credit row(s))
              </div>
              <div className="row-flex gap-2">
                <GlassButton size="sm" material="clear" onClick={() => { setStmtPreview(null); setStmtFile(null); }}>
                  Discard
                </GlassButton>
                <GlassButton
                  size="sm"
                  material="tinted"
                  className="bg-[#12B76A] text-white"
                  icon={<CheckCircle2 />}
                  iconPosition="start"
                  onClick={applyStatementMatches}
                  disabled={stmtBusy}
                >
                  Apply {stmtPreview.summary.matched_count} Match{stmtPreview.summary.matched_count === 1 ? '' : 'es'}
                </GlassButton>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 text-slate-700">
              <span>
                <strong className="text-[#039855]">{stmtPreview.summary.matched_count} matched</strong> ({formatINR(stmtPreview.summary.matched_paise, true)})
              </span>
              <span>
                <strong className="text-[#D92D20]">{stmtPreview.summary.unmatched_statement_count} unmatched in bank</strong> ({formatINR(stmtPreview.summary.unmatched_statement_paise, true)})
              </span>
              <span>
                <strong className="text-[#B45309]">{stmtPreview.summary.still_pending_bills_count} bill(s) still pending</strong>
              </span>
            </div>
            {stmtPreview.matched?.length > 0 && (
              <div className="mt-2 space-y-1">
                {stmtPreview.matched.map((m: any) => (
                  <div key={m.row_no} className="flex flex-wrap items-center justify-between rounded bg-white px-2.5 py-1.5">
                    <span>
                      <strong className="mono text-[#175CD3]">{m.matched_bill_no}</strong> ({m.matched_customer}) ← UTR{' '}
                      <span className="mono">{m.utr || '—'}</span>
                    </span>
                    <span className="row-flex gap-2">
                      <span className="badge badge-green">{m.match_reason}</span>
                      <span className="mono font-bold">{formatINR(m.amount_paise, true)}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Day's UPI Payments Table */}
        <div className="table-wrap max-h-[260px] overflow-y-auto">
          <table className="table text-xs">
            <thead>
              <tr>
                <th>Bill / Ref</th>
                <th>Customer</th>
                <th>Amount</th>
                <th>QR Ref (tr)</th>
                <th>UTR</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {(upiRep?.payments || []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-5 text-center text-slate-500">
                    No UPI bills or UPI udhaar settlements recorded on {upiDate}.
                  </td>
                </tr>
              ) : (
                (upiRep?.payments || []).map((p: any) => (
                  <tr key={p.id}>
                    <td>
                      <div className="mono font-bold text-[#175CD3]">{p.source_label}</div>
                      <div className="mono text-[11px] text-slate-500">{String(p.at || '').slice(11, 16)}</div>
                    </td>
                    <td>{p.customer_name}</td>
                    <td className="mono font-bold">{formatINR(p.amount_paise, true)}</td>
                    <td className="mono text-[11px]">{p.upi_ref || '—'}</td>
                    <td>
                      <input
                        className="input input-sm mono"
                        style={{ minWidth: 140 }}
                        placeholder="UTR…"
                        value={utrDrafts[p.id] ?? p.utr ?? ''}
                        onChange={(e) => setUtrDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                      />
                    </td>
                    <td>
                      <span className={`badge ${p.reconciled ? 'badge-green' : 'badge-amber'}`}>
                        {p.reconciled ? 'Matched' : 'Pending'}
                      </span>
                      {p.reconciled_note && <div className="text-[10px] text-slate-500">{p.reconciled_note}</div>}
                    </td>
                    <td>
                      {p.reconciled ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => manualTogglePayment(p.id, false)}
                        >
                          Undo
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => manualTogglePayment(p.id, true)}
                        >
                          Confirm
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Unmatched Statement Credits Alert */}
        {(upiRep?.unmatched_statement_entries || []).length > 0 && (
          <div className="mt-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs">
            <div className="mb-1.5 flex items-center gap-1.5 font-bold text-[#B42318]">
              <AlertTriangle size={14} />
              <span>Bank / PSP Credits With No Matching Bill ({upiRep.unmatched_statement_entries.length})</span>
            </div>
            <div className="space-y-1">
              {upiRep.unmatched_statement_entries.map((u: any) => (
                <div key={u.id} className="flex flex-wrap items-center justify-between rounded bg-white px-2.5 py-1.5">
                  <span>
                    <span className="mono font-semibold">{u.utr || 'No UTR'}</span> · {u.payer_name || 'Unknown payer'} ·{' '}
                    <span className="text-slate-500">{u.reference || u.txn_at}</span>
                  </span>
                  <span className="mono font-bold text-[#B42318]">{formatINR(u.amount_paise, true)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* TallyPrime Day-End Consolidated Vouchers, Ledger Mapping & 7.x JSON */}
      <TallyExportPanel period={period} onNotify={onNotify} />

      {/* GST Summary + Khatabook-Style Udhaar Aging */}
      <div className="grid-2 mb-5">
        <div className="surface surface-pad">
          <h3 className="mb-2.5">
            GST Return Summary · {gst.period} ({gst.tax_mode.toUpperCase()} MODE)
          </h3>
          <div className="grid-2 mb-3 gap-2.5">
            <div className="surface-subtle p-3">
              <div className="stat-label">GSTR-3B Outward Tax</div>
              <div className="mono mt-1 text-lg font-bold text-[#0F172A]">
                {formatINR(gst.gstr3b.output_total_tax_paise, true)}
              </div>
              <div className="text-xs text-slate-500">
                CGST {formatINR(gst.gstr3b.output_cgst_paise, true)} + SGST {formatINR(gst.gstr3b.output_sgst_paise, true)}
              </div>
            </div>
            <div className="surface-subtle p-3">
              <div className="stat-label">Composition CMP-08 / GSTR-4</div>
              <div className="mono mt-1 text-lg font-bold text-[#0F172A]">
                {formatINR(gst.cmp08.total_payable_paise, true)}
              </div>
              <div className="text-xs text-slate-500">
                1% on turnover {formatINR(gst.cmp08.taxable_turnover_paise)}
              </div>
            </div>
          </div>

          <div className="field-label">GSTR-1 HSN Summary</div>
          <div className="table-wrap max-h-[220px] overflow-y-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>HSN</th>
                  <th>Rate</th>
                  <th>Taxable</th>
                  <th>Total Tax</th>
                </tr>
              </thead>
              <tbody>
                {gst.gstr1.hsn.data.map((row: any) => (
                  <tr key={`${row.hsn_sc}-${row.rt}`}>
                    <td className="mono">{row.hsn_sc}</td>
                    <td className="mono">{row.rt}%</td>
                    <td className="mono">₹{row.txval}</td>
                    <td className="mono">₹{(row.camt + row.samt).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Udhaar Aging */}
        <div className="surface surface-pad">
          <h3 className="mb-2.5">Udhaar Aging Buckets · Total {formatINR(ag.total_receivable_paise)}</h3>
          <div className="grid-3 mb-3">
            <div className="rounded-xl border border-[#A6F4C5] bg-[#ECFDF3] p-3">
              <div className="stat-label text-[#039855]">0–15 Days</div>
              <div className="mono mt-1 font-bold text-[#039855]">{formatINR(ag.buckets_paise['0_15'])}</div>
            </div>
            <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3">
              <div className="stat-label text-[#B45309]">16–30 Days</div>
              <div className="mono mt-1 font-bold text-[#B45309]">{formatINR(ag.buckets_paise['16_30'])}</div>
            </div>
            <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3">
              <div className="stat-label text-[#D92D20]">30+ Days</div>
              <div className="mono mt-1 font-bold text-[#D92D20]">{formatINR(ag.buckets_paise['30_plus'])}</div>
            </div>
          </div>

          <div className="table-wrap max-h-[220px] overflow-y-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Household</th>
                  <th>Age</th>
                  <th>You&apos;ll Get</th>
                </tr>
              </thead>
              <tbody>
                {ag.households.map((h: any) => {
                  const tone = getAvatarTone(h.name);
                  return (
                    <tr key={h.household_id}>
                      <td>
                        <div className="flex items-center gap-2">
                          <span
                            className="party-avatar"
                            style={{ width: 28, height: 28, fontSize: '0.68rem', backgroundColor: tone.bg, color: tone.fg }}
                          >
                            {getInitials(h.name)}
                          </span>
                          <span className="font-semibold">{h.name}</span>
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${h.age_days > 30 ? 'badge-red' : h.age_days > 15 ? 'badge-amber' : 'badge-green'}`}>
                          {h.bucket}
                        </span>
                      </td>
                      <td className="mono font-bold text-[#039855]">{formatINR(h.balance_paise)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Audit Log */}
      <div className="surface surface-pad">
        <h3 className="mb-2.5">Security &amp; Compliance Audit Log</h3>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Time (UTC)</th>
                <th>User</th>
                <th>Entity</th>
                <th>Action</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {audit.map((a) => (
                <tr key={a.id}>
                  <td className="mono text-xs">{a.at}</td>
                  <td>{a.user_name || 'Owner'}</td>
                  <td><span className="badge">{a.entity} #{a.entity_id}</span></td>
                  <td><strong>{a.action}</strong></td>
                  <td className="mono text-[11px] text-slate-500">{a.after_json}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
