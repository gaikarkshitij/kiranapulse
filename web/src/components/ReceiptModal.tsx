import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Download,
  ExternalLink,
  ImageDown,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import { GlassButton, GlassTabs } from '@/components/liquid-glass';
import { GlassInput } from '@/components/liquid-glass/glass-input';
import { BorderBeam } from '@/components/magicui/border-beam';
import { MotionModal } from '@/components/motion/MotionPrimitives';
import { downloadApiFile } from '@/lib/api';
import { formatBaseQty, formatINR } from '@/lib/format';
import { drawThermalReceiptCanvas } from '@/lib/thermalPreview';

interface ReceiptModalProps {
  bill: any | null;
  onClose: () => void;
  onNotify?: (msg: string, kind?: 'info' | 'success' | 'error') => void;
  onRequestReturn?: (bill: any) => void;
}

type ReceiptFormat = '58' | '80' | 'a4';

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  bill,
  onClose,
  onNotify,
  onRequestReturn,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [format, setFormat] = useState<ReceiptFormat>('58');
  const [waPhone, setWaPhone] = useState('');

  useEffect(() => {
    if (bill) {
      setWaPhone(bill.buyer_phone || '');
    }
  }, [bill]);

  useEffect(() => {
    if (bill && canvasRef.current && (format === '58' || format === '80')) {
      drawThermalReceiptCanvas(canvasRef.current, bill, format === '58' ? 58 : 80);
    }
  }, [bill, format]);

  const store = bill?.store || {};
  const docTitle =
    bill?.document_title ||
    (bill && bill.tax_mode === 'regular' && Number(bill.tax_paise || 0) > 0 ? 'TAX INVOICE' : 'BILL OF SUPPLY');
  const docSubtitle = bill?.document_subtitle || '';

  function buildReceiptText(): string {
    if (!bill) return '';
    if (bill.whatsapp_text) return bill.whatsapp_text;
    const lines = [
      `*${docTitle}* — *${store.name || 'KiranaPulse Store'}*`,
      `Bill No: ${bill.bill_no}`,
      `Total: ${formatINR(bill.total_paise, true)}`,
    ];
    return lines.join('\n');
  }

  function sendOnWhatsApp() {
    const clean = waPhone.replace(/\D/g, '').slice(-10);
    const text = encodeURIComponent(buildReceiptText());
    const url = clean.length === 10
      ? `https://wa.me/91${clean}?text=${text}`
      : `https://wa.me/?text=${text}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    onNotify?.('Digital receipt opened in WhatsApp', 'success');
  }

  async function copyReceiptText() {
    try {
      await navigator.clipboard.writeText(buildReceiptText());
      onNotify?.('Receipt text copied to clipboard', 'success');
    } catch {
      onNotify?.('Could not copy automatically', 'error');
    }
  }

  function downloadPng() {
    if (!bill || !canvasRef.current) return;
    const url = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${bill.bill_no}-${format}mm.png`;
    a.click();
  }

  return (
    <MotionModal
      open={Boolean(bill)}
      onClose={onClose}
      ariaLabel={bill ? `Receipt ${bill.bill_no}` : 'Receipt'}
      maxWidth={format === 'a4' ? 820 : 600}
      cardClassName={format === 'a4' ? 'wide' : undefined}
    >
      {bill && (
        <>
          <BorderBeam size={80} duration={7} colorFrom="#175CD3" colorTo="#12B76A" borderWidth={1.5} />
          <div className="modal-header no-print">
            <div>
              <h3>
                {docTitle} ·{' '}
                <span className="mono text-[#175CD3]">{bill.bill_no}</span>
              </h3>
              <div className="text-xs text-slate-500">
                {docSubtitle || 'Thermal raster bitmap (Devanagari/Hindi safe) + printable A4 GST invoice + WhatsApp share'}
              </div>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onClose} aria-label="Close receipt modal">
              <X size={16} />
            </button>
          </div>

        {/* Format Switcher & Primary Print/Download Bar */}
        <div className="row-flex no-print mb-3 justify-between gap-2">
          <GlassTabs<ReceiptFormat>
            aria-label="Receipt Format"
            size="sm"
            value={format}
            onValueChange={setFormat}
            options={[
              { value: '58', label: '58 mm Thermal' },
              { value: '80', label: '80 mm Thermal' },
              { value: 'a4', label: 'A4 GST Invoice' },
            ]}
          />

          <div className="row-flex gap-2">
            {(format === '58' || format === '80') && (
              <>
                <GlassButton
                  size="sm"
                  material="clear"
                  icon={<ImageDown />}
                  iconPosition="start"
                  onClick={downloadPng}
                >
                  PNG
                </GlassButton>
                <GlassButton
                  size="sm"
                  material="clear"
                  icon={<Download />}
                  iconPosition="start"
                  onClick={() =>
                    void downloadApiFile(
                      `/api/v1/bills/${bill.id}/escpos.bin?width_mm=${format}`,
                      `${bill.bill_no || `bill-${bill.id}`}-${format}mm.bin`,
                    ).catch((e: any) => onNotify?.(e.message, 'error'))
                  }
                >
                  ESC/POS
                </GlassButton>
              </>
            )}
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-[#175CD3] text-white"
              icon={<Printer />}
              iconPosition="start"
              onClick={() => window.print()}
            >
              Print
            </GlassButton>
          </div>
        </div>

        {/* WhatsApp Digital Receipt Share Strip */}
        <div className="surface-subtle no-print mb-3 flex flex-wrap items-center gap-2 p-2.5">
          <GlassInput
            size="sm"
            placeholder="Customer 10-digit WhatsApp (optional)…"
            value={waPhone}
            onChange={(e) => setWaPhone(e.target.value)}
            className="min-w-[210px] flex-1"
          />
          <GlassButton
            size="sm"
            material="tinted"
            className="bg-[#12B76A] text-white"
            icon={<ExternalLink />}
            iconPosition="start"
            onClick={sendOnWhatsApp}
          >
            WhatsApp Receipt
          </GlassButton>
          <GlassButton
            size="sm"
            material="clear"
            icon={<Copy />}
            iconPosition="start"
            onClick={copyReceiptText}
          >
            Copy
          </GlassButton>
          {onRequestReturn && bill.status !== 'returned' && (
            <GlassButton
              size="sm"
              material="tinted"
              className="bg-[#D92D20] text-white"
              icon={<RotateCcw />}
              iconPosition="start"
              onClick={() => {
                onClose();
                onRequestReturn(bill);
              }}
            >
              Return
            </GlassButton>
          )}
        </div>

        {/* Preview Stage */}
        {format === '58' || format === '80' ? (
          <div className="flex max-h-[440px] justify-center overflow-y-auto rounded-xl border border-slate-200 bg-slate-100 p-4">
            <canvas
              ref={canvasRef}
              className="max-w-full rounded bg-white shadow-md"
            />
          </div>
        ) : (
          <div className="max-h-[480px] overflow-y-auto rounded-xl border border-slate-300 bg-white p-6 text-sm text-slate-900 shadow-sm">
            {/* Standard Indian A4 GST Tax Invoice / Bill of Supply / Invoice-cum-Bill of Supply */}
            <div className="flex items-start justify-between border-b-2 border-slate-900 pb-3">
              <div>
                <div className="text-xs font-extrabold tracking-widest text-[#D92D20] uppercase">
                  {docTitle}
                </div>
                {docSubtitle && (
                  <div className="text-[11px] font-medium text-slate-500">{docSubtitle}</div>
                )}
                <h2 className="mt-0.5 text-xl font-extrabold text-slate-900">{store.name || 'KiranaPulse Store'}</h2>
                <div className="mt-0.5 text-xs text-slate-600">{store.address}</div>
                <div className="mono mt-0.5 text-xs text-slate-700">
                  Phone: {store.phone || '—'}
                  {store.gstin ? ` · GSTIN: ${store.gstin}` : ''}
                  {store.state_code ? ` · State Code: ${store.state_code}` : ''}
                </div>
              </div>
              <div className="text-right">
                <div className="mono text-base font-extrabold text-[#175CD3]">{bill.bill_no}</div>
                <div className="mono mt-1 text-xs text-slate-600">
                  Date: {String(bill.created_at || '').slice(0, 16).replace('T', ' ')}
                </div>
                <div className="mt-1 text-xs text-slate-600">
                  Mode: <strong className="uppercase">{bill.tax_mode}</strong>
                  {bill.cashier_name ? ` · Cashier: ${bill.cashier_name}` : ''}
                </div>
              </div>
            </div>

            <div className="my-3 grid grid-cols-2 gap-4 rounded-lg bg-slate-50 p-3 text-xs">
              <div>
                <div className="font-bold text-slate-500 uppercase">Billed To</div>
                <div className="mt-0.5 text-sm font-bold text-slate-900">
                  {bill.buyer_name_snapshot || bill.household_name || 'Walk-in Cash Customer'}
                </div>
                {bill.buyer_phone && <div className="mono text-slate-600">Mob: {bill.buyer_phone}</div>}
                {bill.buyer_gstin_snapshot && (
                  <div className="mono font-semibold text-[#175CD3]">Buyer GSTIN: {bill.buyer_gstin_snapshot}</div>
                )}
              </div>
              <div className="text-right">
                <div className="font-bold text-slate-500 uppercase">Payment Status</div>
                <div className="mt-0.5 font-semibold text-slate-800">
                  Cash {formatINR(bill.cash_paise)} · UPI {formatINR(bill.upi_paise)} · Udhaar {formatINR(bill.udhaar_paise)}
                </div>
                {Number(bill.upi_paise || 0) > 0 && (
                  <div className="mono mt-0.5 text-[11px] text-[#175CD3]">
                    {bill.upi_utr ? `UTR: ${bill.upi_utr}` : bill.upi_ref ? `UPI Ref: ${bill.upi_ref}` : ''}
                    {bill.upi_reconciled ? ' · Matched' : ' · Pending day-end check'}
                  </div>
                )}
                <div className="mt-0.5 text-[11px] uppercase">
                  Status: <strong>{String(bill.status || 'completed').replace('_', ' ')}</strong>
                </div>
              </div>
            </div>

            <table className="table mt-2 text-xs">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Item Description</th>
                  <th>HSN</th>
                  <th>Qty</th>
                  <th style={{ textAlign: 'right' }}>MRP</th>
                  <th style={{ textAlign: 'right' }}>Rate</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {(bill.lines || []).map((ln: any, idx: number) => {
                  const mrpUnit = Number(ln.mrp_paise || ln.unit_price_paise || 0);
                  const discounted = mrpUnit > Number(ln.unit_price_paise || 0);
                  return (
                    <tr key={ln.id || idx}>
                      <td className="mono">{idx + 1}</td>
                      <td>
                        <div className="font-semibold text-slate-900">{ln.product_name_snapshot}</div>
                        {ln.hindi_name && <div className="text-[11px] text-slate-500">{ln.hindi_name}</div>}
                      </td>
                      <td className="mono">{ln.hsn_snapshot}</td>
                      <td className="mono">{formatBaseQty(ln.qty_bu, ln.base_unit)}</td>
                      <td className="mono text-slate-500" style={{ textAlign: 'right' }}>
                        {discounted ? <span className="line-through">{formatINR(mrpUnit, true)}</span> : formatINR(mrpUnit, true)}
                      </td>
                      <td className="mono" style={{ textAlign: 'right' }}>
                        {formatINR(ln.unit_price_paise, true)}
                      </td>
                      <td className="mono font-bold" style={{ textAlign: 'right' }}>
                        {formatINR(ln.line_total_paise, true)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-slate-200 pt-3">
              <div className="max-w-xs text-xs text-slate-500">
                <div className="font-medium text-slate-700">
                  All items billed at MRP or discount — prices are inclusive of all taxes (GST never charged extra).
                </div>
                {bill.tax_mode === 'regular' && Number(bill.tax_paise || 0) > 0 && (
                  <div className="mono mt-1.5 rounded bg-slate-50 px-2 py-1 text-[11px] text-slate-600">
                    Included GST (in MRP): Taxable {formatINR(bill.subtotal_paise, true)} · CGST {formatINR(bill.cgst_paise, true)} · SGST {formatINR(bill.sgst_paise, true)}
                  </div>
                )}
                <div className="mt-2 font-semibold text-slate-700">धन्यवाद! फिर पधारें · Thank you for shopping!</div>
              </div>
              <div className="min-w-[240px] space-y-1 text-xs">
                {Number(bill.mrp_total_paise || 0) > 0 && Number(bill.total_savings_paise || 0) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-600">MRP Total</span>
                    <span className="mono">{formatINR(bill.mrp_total_paise, true)}</span>
                  </div>
                )}
                {Number(bill.item_discount_paise || 0) > 0 && (
                  <div className="flex justify-between text-[#039855]">
                    <span>MRP Discount</span>
                    <span className="mono">−{formatINR(bill.item_discount_paise, true)}</span>
                  </div>
                )}
                {Number(bill.discount_paise || 0) > 0 && (
                  <div className="flex justify-between text-[#039855]">
                    <span>Extra Discount</span>
                    <span className="mono">−{formatINR(bill.discount_paise, true)}</span>
                  </div>
                )}
                {Number(bill.roundoff_paise || 0) !== 0 && (
                  <div className="flex justify-between text-slate-500">
                    <span>Round-off</span>
                    <span className="mono">
                      {bill.roundoff_paise > 0 ? '+' : ''}
                      {formatINR(bill.roundoff_paise, true)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-900 pt-1.5 text-base font-extrabold text-slate-900">
                  <span>Total Payable</span>
                  <span className="mono text-[#175CD3]">{formatINR(bill.total_paise, true)}</span>
                </div>
                {Number(bill.total_savings_paise || 0) > 0 && (
                  <div className="rounded bg-emerald-50 px-2 py-1 text-center text-[11px] font-bold text-[#039855]">
                    You Saved {formatINR(bill.total_savings_paise, true)} on MRP!
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        </>
      )}
    </MotionModal>
  );
};
