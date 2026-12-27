import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileCode2, FileJson, Settings2, X } from 'lucide-react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import { MotionModal } from '@/components/motion/MotionPrimitives';
import { apiFetch, downloadApiFile } from '@/lib/api';
import { formatINR } from '@/lib/format';

interface TallyExportPanelProps {
  period: string;
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
}

export const TallyExportPanel: React.FC<TallyExportPanelProps> = ({ period, onNotify }) => {
  const [configData, setConfigData] = useState<any | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [mode, setMode] = useState<'day_end_consolidated' | 'bill_by_bill'>('day_end_consolidated');
  const [includeMasters, setIncludeMasters] = useState(true);
  const [mappingOpen, setMappingOpen] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [form, setForm] = useState<any>({});
  const [partyMap, setPartyMap] = useState<Record<string, string>>({});
  const [supplierMap, setSupplierMap] = useState<Record<string, string>>({});

  async function loadConfig() {
    try {
      const res = await apiFetch('/api/v1/reports/tally/config');
      setConfigData(res);
      const cfg = res.config || {};
      setMode(cfg.voucher_mode === 'bill_by_bill' ? 'bill_by_bill' : 'day_end_consolidated');
      setForm({
        company_name: cfg.company_name || '',
        voucher_mode: cfg.voucher_mode || 'day_end_consolidated',
        cash_ledger: cfg.cash_ledger || 'Cash',
        upi_bank_ledger: cfg.upi_bank_ledger || 'UPI Bank Account',
        sundry_debtors_group: cfg.sundry_debtors_group || 'Sundry Debtors',
        sales_0_ledger: cfg.sales_0_ledger || 'Sales - Exempt 0%',
        sales_5_ledger: cfg.sales_5_ledger || 'Sales - GST 5%',
        sales_18_ledger: cfg.sales_18_ledger || 'Sales - GST 18%',
        sales_40_ledger: cfg.sales_40_ledger || 'Sales - GST 40%',
        sales_composition_ledger: cfg.sales_composition_ledger || 'Composition Sales',
        output_cgst_ledger: cfg.output_cgst_ledger || 'Output CGST',
        output_sgst_ledger: cfg.output_sgst_ledger || 'Output SGST',
        discount_ledger: cfg.discount_ledger || 'Discount Allowed',
        roundoff_ledger: cfg.roundoff_ledger || 'Round Off',
        purchase_ledger: cfg.purchase_ledger || 'Local Purchases',
        input_cgst_ledger: cfg.input_cgst_ledger || 'Input CGST',
        input_sgst_ledger: cfg.input_sgst_ledger || 'Input SGST',
        sales_return_ledger: cfg.sales_return_ledger || 'Sales Returns',
        include_receipts: Boolean(cfg.include_receipts),
        include_purchases: Boolean(cfg.include_purchases),
        include_returns: Boolean(cfg.include_returns),
        tally_http_url: cfg.tally_http_url || 'http://127.0.0.1:9000',
      });
      setPartyMap(cfg.party_ledger_map || {});
      setSupplierMap(cfg.supplier_ledger_map || {});
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  async function loadPreview(p: string, m: 'day_end_consolidated' | 'bill_by_bill') {
    try {
      const res = await apiFetch(
        `/api/v1/reports/tally/preview?period=${encodeURIComponent(p)}&mode=${encodeURIComponent(m)}`,
      );
      setPreview(res);
    } catch (e: any) {
      onNotify(e.message, 'error');
    }
  }

  useEffect(() => {
    void loadConfig();
  }, []);

  useEffect(() => {
    void loadPreview(period, mode);
  }, [period, mode]);

  async function saveMapping(e: React.FormEvent) {
    e.preventDefault();
    setSavingCfg(true);
    try {
      const res = await apiFetch('/api/v1/reports/tally/config', {
        method: 'PATCH',
        body: JSON.stringify({
          ...form,
          party_ledger_map: partyMap,
          supplier_ledger_map: supplierMap,
        }),
      });
      setConfigData(res);
      setMode(res.config.voucher_mode);
      setMappingOpen(false);
      onNotify('Tally ledger mapping saved', 'success');
      await loadPreview(period, res.config.voucher_mode);
    } catch (err: any) {
      onNotify(err.message || 'Could not save Tally mapping', 'error');
    } finally {
      setSavingCfg(false);
    }
  }

  const sum = preview?.summary || {};
  const counts = sum.counts || {};
  const vouchers = preview?.vouchers || [];

  return (
    <div className="surface surface-pad mb-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="row-flex flex-wrap gap-2">
            <FileCode2 size={18} className="text-[#039855]" />
            <h3>TallyPrime Export &amp; Ledger Mapping</h3>
            {sum.all_balanced && sum.total_vouchers > 0 && (
              <span className="badge badge-green">
                <CheckCircle2 size={12} /> 100% Double-Entry Balanced
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500">
            Day-end consolidated B2C sales (per GST 2.0 slab &amp; tender) + bill-by-bill B2B + udhaar receipts, purchases &amp; credit notes · Tally XML &amp; TallyPrime 7.x JSON
          </div>
        </div>

        <div className="row-flex flex-wrap gap-2">
          <GlassTabs<'day_end_consolidated' | 'bill_by_bill'>
            aria-label="Tally Voucher Mode"
            size="sm"
            value={mode}
            onValueChange={setMode}
            options={[
              { value: 'day_end_consolidated', label: 'Day-End Consolidated (CA)' },
              { value: 'bill_by_bill', label: 'Bill-by-Bill' },
            ]}
          />
          <GlassButton
            size="sm"
            material="clear"
            icon={<Settings2 />}
            iconPosition="start"
            onClick={() => setMappingOpen(true)}
          >
            Ledger Mapping
          </GlassButton>
          <GlassButton
            size="sm"
            material="tinted"
            className="bg-[#12B76A] text-white"
            icon={<Download />}
            iconPosition="start"
            onClick={() =>
              void downloadApiFile(
                `/api/v1/reports/tally.xml?period=${encodeURIComponent(period)}&mode=${encodeURIComponent(mode)}&include_masters=${includeMasters}`,
                `KiranaPulse-Tally-${period}.xml`,
              ).catch((e: any) => onNotify(e.message, 'error'))
            }
          >
            Tally XML
          </GlassButton>
          <GlassButton
            size="sm"
            material="tinted"
            className="bg-[#175CD3] text-white"
            icon={<FileJson />}
            iconPosition="start"
            onClick={() =>
              void downloadApiFile(
                `/api/v1/reports/tally.json?period=${encodeURIComponent(period)}&mode=${encodeURIComponent(mode)}`,
                `KiranaPulse-TallyPrime7-${period}.json`,
              ).catch((e: any) => onNotify(e.message, 'error'))
            }
          >
            Tally 7.x JSON
          </GlassButton>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid-4 mb-3 gap-2.5">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="stat-label">Sales Vouchers</div>
          <div className="mono mt-1 text-lg font-bold text-slate-900">
            {(counts.sales_consolidated || 0) + (counts.sales_b2b || 0) + (counts.sales_bill_by_bill || 0)}
          </div>
          <div className="text-xs text-slate-500">
            {mode === 'day_end_consolidated'
              ? `${counts.sales_consolidated || 0} day-end + ${counts.sales_b2b || 0} B2B`
              : `${counts.sales_bill_by_bill || 0} B2C + ${counts.sales_b2b || 0} B2B`}
          </div>
        </div>
        <div className="rounded-xl border border-[#A6F4C5] bg-[#ECFDF3] p-3">
          <div className="stat-label text-[#039855]">Udhaar Receipts</div>
          <div className="mono mt-1 text-lg font-bold text-[#039855]">{counts.receipts || 0}</div>
          <div className="text-xs text-[#039855]">Cash / UPI collections</div>
        </div>
        <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-3">
          <div className="stat-label text-[#175CD3]">Purchases &amp; Returns</div>
          <div className="mono mt-1 text-lg font-bold text-[#175CD3]">
            {(counts.purchases || 0) + (counts.credit_notes || 0)}
          </div>
          <div className="text-xs text-[#175CD3]">
            {counts.purchases || 0} purchase · {counts.credit_notes || 0} credit notes
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <div className="stat-label">Voucher Value (Dr = Cr)</div>
          <div className="mono mt-1 text-lg font-bold text-slate-900">
            {formatINR(sum.total_debit_paise || 0, true)}
          </div>
          <div className="text-xs text-slate-500">{sum.ledger_master_count || 0} Tally ledgers mapped</div>
        </div>
      </div>

      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <label className="row-flex cursor-pointer gap-1.5">
          <input
            type="checkbox"
            checked={includeMasters}
            onChange={(e) => setIncludeMasters(e.target.checked)}
          />
          <span>Include Ledger Masters (&lt;LEDGER&gt;) in XML export so missing ledgers auto-create in Tally</span>
        </label>
        <span>
          Company: <strong className="text-slate-800">{preview?.company_name || 'Store'}</strong>
        </span>
      </div>

      {/* Voucher Preview Table */}
      <div className="table-wrap max-h-[240px] overflow-y-auto">
        <table className="table text-xs">
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Voucher No</th>
              <th>Party / Primary Ledger</th>
              <th>Ledger Split (Dr / Cr)</th>
              <th style={{ textAlign: 'right' }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {vouchers.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-5 text-center text-slate-500">
                  No vouchers in {period}. Choose another month or record a bill.
                </td>
              </tr>
            ) : (
              vouchers.slice(0, 40).map((v: any) => (
                <tr key={`${v.voucher_type}-${v.voucher_no}`}>
                  <td className="mono">{v.date}</td>
                  <td>
                    <span
                      className={`badge ${
                        v.voucher_type === 'Sales'
                          ? 'badge-blue'
                          : v.voucher_type === 'Receipt'
                            ? 'badge-green'
                            : v.voucher_type === 'Credit Note'
                              ? 'badge-amber'
                              : ''
                      }`}
                    >
                      {v.voucher_type}
                    </span>
                  </td>
                  <td className="mono font-bold text-[#175CD3]">{v.voucher_no}</td>
                  <td>
                    <div className="font-semibold">{v.party_ledger}</div>
                    <div className="text-[11px] text-slate-500">{v.narration}</div>
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {(v.ledger_entries || []).slice(0, 5).map((le: any, idx: number) => (
                        <span key={`${le.ledger}-${le.side}-${idx}`} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                          <strong>{le.side.toUpperCase()}</strong> {le.ledger}: ₹{le.amount.toFixed(0)}
                        </span>
                      ))}
                      {(v.ledger_entries || []).length > 5 && (
                        <span className="text-[10px] text-slate-500">+{v.ledger_entries.length - 5} more</span>
                      )}
                    </div>
                  </td>
                  <td className="mono font-bold" style={{ textAlign: 'right' }}>
                    {formatINR(v.total_debit_paise, true)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Ledger Mapping Modal */}
      <MotionModal
        open={mappingOpen}
        onClose={savingCfg ? undefined : () => setMappingOpen(false)}
        ariaLabel="Tally Ledger Mapping"
        maxWidth={780}
        cardClassName="wide"
      >
        <div className="modal-header">
          <div>
            <h3>TallyPrime Ledger &amp; Voucher Mapping</h3>
            <div className="text-xs text-slate-500">
              Match KiranaPulse ledgers to your CA&apos;s exact TallyPrime ledger names (saved once per store)
            </div>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMappingOpen(false)} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={saveMapping} className="space-y-3 text-xs">
          <div className="grid-2 gap-3">
            <div>
              <label className="field-label">Tally Company Name (leave blank = shop name)</label>
              <input
                className="input"
                placeholder={configData?.config?.effective_company_name || 'Your Tally Company Name'}
                value={form.company_name || ''}
                onChange={(e) => setForm({ ...form, company_name: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Default Export Mode</label>
              <select
                className="select"
                value={form.voucher_mode || 'day_end_consolidated'}
                onChange={(e) => setForm({ ...form, voucher_mode: e.target.value })}
              >
                <option value="day_end_consolidated">Day-End Consolidated B2C + Bill-by-Bill B2B (Recommended)</option>
                <option value="bill_by_bill">Bill-by-Bill (every POS bill separate)</option>
              </select>
            </div>
          </div>

          <div className="grid-3 gap-2.5">
            <div>
              <label className="field-label">Cash Ledger</label>
              <input className="input" required value={form.cash_ledger || ''} onChange={(e) => setForm({ ...form, cash_ledger: e.target.value })} />
            </div>
            <div>
              <label className="field-label">UPI Bank Ledger</label>
              <input className="input" required value={form.upi_bank_ledger || ''} onChange={(e) => setForm({ ...form, upi_bank_ledger: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Debtors Parent Group</label>
              <input className="input" required value={form.sundry_debtors_group || ''} onChange={(e) => setForm({ ...form, sundry_debtors_group: e.target.value })} />
            </div>
          </div>

          <div className="grid-4 gap-2.5">
            <div>
              <label className="field-label">Sales 0% (Exempt)</label>
              <input className="input" required value={form.sales_0_ledger || ''} onChange={(e) => setForm({ ...form, sales_0_ledger: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Sales 5% GST</label>
              <input className="input" required value={form.sales_5_ledger || ''} onChange={(e) => setForm({ ...form, sales_5_ledger: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Sales 18% GST</label>
              <input className="input" required value={form.sales_18_ledger || ''} onChange={(e) => setForm({ ...form, sales_18_ledger: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Sales 40% GST</label>
              <input className="input" required value={form.sales_40_ledger || ''} onChange={(e) => setForm({ ...form, sales_40_ledger: e.target.value })} />
            </div>
          </div>

          <div className="grid-4 gap-2.5">
            <div>
              <label className="field-label">Output CGST</label>
              <input className="input" required value={form.output_cgst_ledger || ''} onChange={(e) => setForm({ ...form, output_cgst_ledger: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Output SGST</label>
              <input className="input" required value={form.output_sgst_ledger || ''} onChange={(e) => setForm({ ...form, output_sgst_ledger: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Discount Allowed</label>
              <input className="input" required value={form.discount_ledger || ''} onChange={(e) => setForm({ ...form, discount_ledger: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Round Off</label>
              <input className="input" required value={form.roundoff_ledger || ''} onChange={(e) => setForm({ ...form, roundoff_ledger: e.target.value })} />
            </div>
          </div>

          <div className="grid-4 gap-2.5">
            <div>
              <label className="field-label">Purchase Ledger</label>
              <input className="input" required value={form.purchase_ledger || ''} onChange={(e) => setForm({ ...form, purchase_ledger: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Input CGST</label>
              <input className="input" required value={form.input_cgst_ledger || ''} onChange={(e) => setForm({ ...form, input_cgst_ledger: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Input SGST</label>
              <input className="input" required value={form.input_sgst_ledger || ''} onChange={(e) => setForm({ ...form, input_sgst_ledger: e.target.value })} />
            </div>
            <div>
              <label className="field-label">Sales Returns</label>
              <input className="input" required value={form.sales_return_ledger || ''} onChange={(e) => setForm({ ...form, sales_return_ledger: e.target.value })} />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="row-flex cursor-pointer gap-1.5">
              <input type="checkbox" checked={Boolean(form.include_receipts)} onChange={(e) => setForm({ ...form, include_receipts: e.target.checked })} />
              <span>Export Udhaar Receipt vouchers</span>
            </label>
            <label className="row-flex cursor-pointer gap-1.5">
              <input type="checkbox" checked={Boolean(form.include_purchases)} onChange={(e) => setForm({ ...form, include_purchases: e.target.checked })} />
              <span>Export Supplier Purchase vouchers</span>
            </label>
            <label className="row-flex cursor-pointer gap-1.5">
              <input type="checkbox" checked={Boolean(form.include_returns)} onChange={(e) => setForm({ ...form, include_returns: e.target.checked })} />
              <span>Export Credit Note vouchers</span>
            </label>
          </div>

          {(configData?.mappable_parties?.length > 0 || configData?.mappable_suppliers?.length > 0) && (
            <div className="surface-subtle max-h-[150px] overflow-y-auto p-3">
              <div className="field-label mb-1.5">Optional Party / Supplier Name Overrides (blank = use KiranaPulse name)</div>
              <div className="grid-2 gap-2">
                {(configData?.mappable_parties || []).slice(0, 6).map((p: any) => (
                  <div key={`p-${p.id}`} className="flex items-center gap-2">
                    <span className="w-36 truncate font-semibold" title={p.name}>{p.name}</span>
                    <input
                      className="input input-sm flex-1"
                      placeholder={p.name}
                      value={partyMap[p.name] || ''}
                      onChange={(e) => setPartyMap((prev) => ({ ...prev, [p.name]: e.target.value }))}
                    />
                  </div>
                ))}
                {(configData?.mappable_suppliers || []).slice(0, 4).map((s: any) => (
                  <div key={`s-${s.id}`} className="flex items-center gap-2">
                    <span className="w-36 truncate font-semibold text-slate-600" title={s.name}>{s.name} (Supp.)</span>
                    <input
                      className="input input-sm flex-1"
                      placeholder={s.name}
                      value={supplierMap[s.name] || ''}
                      onChange={(e) => setSupplierMap((prev) => ({ ...prev, [s.name]: e.target.value }))}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="row-flex justify-end gap-2 pt-2">
            <GlassButton size="md" material="clear" onClick={() => setMappingOpen(false)} disabled={savingCfg}>
              Cancel
            </GlassButton>
            <GlassButton type="submit" size="md" material="tinted" className="bg-[#175CD3] text-white" disabled={savingCfg}>
              {savingCfg ? 'Saving…' : 'Save Tally Mapping'}
            </GlassButton>
          </div>
        </form>
      </MotionModal>
    </div>
  );
};
