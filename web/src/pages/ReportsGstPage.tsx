import React, { useEffect, useState } from 'react';
import { Download, FileCode2, RefreshCw } from 'lucide-react';
import {
  GlassButton,
  GlassCard,
} from '@/components/liquid-glass';
import { NumberTicker } from '@/components/magicui/number-ticker';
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

  async function load() {
    try {
      const [ov, au] = await Promise.all([
        apiFetch(`/api/v1/reports/overview?period=${encodeURIComponent(period)}`),
        apiFetch('/api/v1/reports/audit-log?limit=25'),
      ]);
      setData(ov);
      setAudit(au.entries || []);
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  useEffect(() => {
    load();
  }, [period]);

  if (!data) return <div className="surface surface-pad">Loading GST &amp; Financial Reports…</div>;

  const { daily_close: dc, udhaar_aging: ag, pnl_and_valuation: pnl, gst } = data;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>GST Returns, Tally XML &amp; Financial Reports</h1>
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
