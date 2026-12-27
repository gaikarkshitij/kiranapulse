import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import { MotionModal } from '@/components/motion/MotionPrimitives';
import { apiFetch, downloadApiFile } from '@/lib/api';
import { formatINR } from '@/lib/format';

interface BulkImportModalProps {
  open: boolean;
  mode: 'products' | 'udhaar';
  onClose: () => void;
  onImported: () => void;
  onNotify: (msg: string, kind?: 'info' | 'success' | 'error') => void;
}

export const BulkImportModal: React.FC<BulkImportModalProps> = ({
  open,
  mode,
  onClose,
  onImported,
  onNotify,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [onDuplicate, setOnDuplicate] = useState<'skip' | 'update'>('skip');
  const [preview, setPreview] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);

  const isProducts = mode === 'products';
  const endpoint = isProducts ? '/api/v1/import/products' : '/api/v1/import/udhaar';
  const templatePath = isProducts ? '/api/v1/import/templates/products.csv' : '/api/v1/import/templates/udhaar.csv';
  const templateFilename = isProducts ? 'kiranapulse-products-template.csv' : 'kiranapulse-udhaar-template.csv';

  function resetAndClose() {
    setFile(null);
    setPreview(null);
    setBusy(false);
    onClose();
  }

  async function runPreview(selectedFile: File, dupPolicy: 'skip' | 'update') {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      fd.append('dry_run', 'true');
      fd.append('on_duplicate', dupPolicy);
      const res = await apiFetch(endpoint, { method: 'POST', body: fd });
      setPreview(res);
    } catch (e: any) {
      setPreview(null);
      onNotify(e.message || 'Could not read file', 'error');
    } finally {
      setBusy(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] || null;
    setFile(f);
    if (f) {
      void runPreview(f, onDuplicate);
    } else {
      setPreview(null);
    }
  }

  function handleDupChange(next: 'skip' | 'update') {
    setOnDuplicate(next);
    if (file) {
      void runPreview(file, next);
    }
  }

  async function commitImport() {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('dry_run', 'false');
      fd.append('on_duplicate', onDuplicate);
      const res = await apiFetch(endpoint, { method: 'POST', body: fd });
      const s = res.summary || {};
      const label = isProducts ? 'products' : 'customers';
      onNotify(
        `Imported ${s.to_create || 0} new ${label}` +
          (s.to_update ? `, updated ${s.to_update}` : '') +
          (s.skipped ? `, skipped ${s.skipped}` : ''),
        'success',
      );
      onImported();
      resetAndClose();
    } catch (e: any) {
      onNotify(e.message || 'Import failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  const actionableCount = (preview?.summary?.to_create || 0) + (preview?.summary?.to_update || 0);

  return (
    <MotionModal
      open={open}
      onClose={busy ? undefined : resetAndClose}
      ariaLabel={isProducts ? 'Import Products from Excel or CSV' : 'Import Customers and Udhaar from Excel or CSV'}
      maxWidth={820}
      cardClassName="wide"
    >
      <div className="modal-header">
        <div className="row-flex">
          <FileSpreadsheet size={18} className="text-[#175CD3]" />
          <div>
            <h3>{isProducts ? 'Import Items from Excel / CSV' : 'Import Customers & Opening Udhaar'}</h3>
            <div className="text-xs text-slate-500">
              Supports <span className="mono">.xlsx</span> (Excel) and <span className="mono">.csv</span> files · Preview every row before saving
            </div>
          </div>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={resetAndClose} aria-label="Close import modal">
          <X size={16} />
        </button>
      </div>

      {/* Step 1: Template & File Upload */}
      <div className="surface-subtle mb-3 flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="text-xs text-slate-600">
          {isProducts ? (
            <>
              Columns: <span className="mono">name, hindi_name, is_loose, hsn, gst_pct, sell_unit, mrp, sell_price, cost_price, opening_stock, barcode</span>
            </>
          ) : (
            <>
              Columns: <span className="mono">name, phone, opening_udhaar, credit_limit, address, lang, buyer_gstin, wa_opt_in</span>
            </>
          )}
        </div>
        <GlassButton
          size="sm"
          material="clear"
          icon={<Download />}
          iconPosition="start"
          onClick={() => void downloadApiFile(templatePath, templateFilename).catch((e: any) => onNotify(e.message, 'error'))}
        >
          Sample CSV (Excel)
        </GlassButton>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:border-[#175CD3] hover:bg-blue-50/50">
          <Upload size={16} className="text-[#175CD3]" />
          <span>{file ? file.name : 'Choose Excel (.xlsx) or CSV file…'}</span>
          <input
            type="file"
            accept=".xlsx,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>

        <div className="row-flex gap-2">
          <span className="text-xs font-semibold text-slate-500">If already exists:</span>
          <GlassTabs<'skip' | 'update'>
            aria-label="Duplicate handling"
            size="sm"
            value={onDuplicate}
            onValueChange={handleDupChange}
            options={[
              { value: 'skip', label: 'Skip' },
              { value: 'update', label: isProducts ? 'Update Price/Stock' : 'Add Opening Udhaar' },
            ]}
          />
        </div>
      </div>

      {busy && !preview && (
        <div className="surface-subtle p-6 text-center text-sm text-slate-500">Reading file &amp; checking rows…</div>
      )}

      {/* Step 2: Preview Summary + Table */}
      {preview && (
        <>
          <div className="grid-4 mb-3 gap-2">
            <div className="rounded-xl border border-[#A6F4C5] bg-[#ECFDF3] p-2.5">
              <div className="stat-label text-[#039855]">New to Add</div>
              <div className="mono text-lg font-bold text-[#039855]">{preview.summary.to_create}</div>
            </div>
            <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] p-2.5">
              <div className="stat-label text-[#175CD3]">Will Update</div>
              <div className="mono text-lg font-bold text-[#175CD3]">{preview.summary.to_update}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <div className="stat-label">Skipped</div>
              <div className="mono text-lg font-bold text-slate-700">{preview.summary.skipped}</div>
            </div>
            <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-2.5">
              <div className="stat-label text-[#D92D20]">Errors</div>
              <div className="mono text-lg font-bold text-[#D92D20]">{preview.summary.errors}</div>
            </div>
          </div>

          {!isProducts && preview.summary.total_opening_udhaar_paise > 0 && (
            <div className="banner mb-3">
              <span>
                Total opening udhaar to post into ledger: <strong>{formatINR(preview.summary.total_opening_udhaar_paise, true)}</strong> · Customers without <span className="mono">wa_opt_in=yes</span> stay opted out of WhatsApp reminders (DPDP safe).
              </span>
            </div>
          )}

          <div className="table-wrap mb-4 max-h-[280px] overflow-y-auto">
            <table className="table text-xs">
              <thead>
                <tr>
                  <th>Row</th>
                  <th>Action</th>
                  <th>Name</th>
                  {isProducts ? (
                    <>
                      <th>Type &amp; GST</th>
                      <th>Sell Price</th>
                      <th>Stock</th>
                    </>
                  ) : (
                    <>
                      <th>Phone</th>
                      <th>Opening Udhaar</th>
                      <th>WA Consent</th>
                    </>
                  )}
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {(preview.rows || []).map((r: any) => (
                  <tr key={r.row_no}>
                    <td className="mono">{r.row_no}</td>
                    <td>
                      <span
                        className={`badge ${
                          r.action === 'create'
                            ? 'badge-green'
                            : r.action === 'update'
                              ? 'badge-blue'
                              : r.action === 'error'
                                ? 'badge-red'
                                : ''
                        }`}
                      >
                        {r.action}
                      </span>
                    </td>
                    <td className="font-semibold">{r.name || '—'}</td>
                    {isProducts ? (
                      <>
                        <td>
                          <span className={`badge ${r.is_loose ? 'badge-green' : ''}`}>
                            {r.is_loose ? 'Loose' : 'Packed'} · {r.gst_pct}%
                          </span>{' '}
                          <span className="mono text-[11px] text-slate-500">{r.hsn}</span>
                        </td>
                        <td className="mono">₹{Number(r.sell_price_rupees || 0).toFixed(2)}</td>
                        <td className="mono">
                          {r.opening_stock} {r.sell_unit}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="mono">{r.phone || '—'}</td>
                        <td className="mono font-bold text-[#039855]">₹{Number(r.opening_udhaar_rupees || 0).toFixed(2)}</td>
                        <td>
                          <span className={`badge ${r.wa_opt_in ? 'badge-green' : ''}`}>
                            {r.wa_opt_in ? 'Opted in' : 'Opted out'}
                          </span>
                        </td>
                      </>
                    )}
                    <td>
                      {r.errors?.length > 0 && (
                        <div className="flex items-center gap-1 text-[#D92D20]">
                          <AlertTriangle size={12} /> {r.errors.join('; ')}
                        </div>
                      )}
                      {r.warnings?.length > 0 && (
                        <div className="text-[#B45309]">{r.warnings.join('; ')}</div>
                      )}
                      {!r.errors?.length && !r.warnings?.length && <span className="text-slate-400">Ready</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <div className="row-flex justify-end gap-2">
        <GlassButton size="md" material="clear" onClick={resetAndClose} disabled={busy}>
          Cancel
        </GlassButton>
        <GlassButton
          size="md"
          material="tinted"
          className="bg-[#12B76A] text-white"
          icon={<CheckCircle2 />}
          iconPosition="start"
          onClick={commitImport}
          disabled={busy || !preview || actionableCount === 0}
        >
          {busy ? 'Importing…' : `Import ${actionableCount} Row${actionableCount === 1 ? '' : 's'}`}
        </GlassButton>
      </div>
    </MotionModal>
  );
};
