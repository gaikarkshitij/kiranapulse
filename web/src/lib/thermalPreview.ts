import { formatBaseQty, formatINR } from './format';

export function drawThermalReceiptCanvas(canvas: HTMLCanvasElement, bill: any, widthMm: 58 | 80 = 58): void {
  const pxW = widthMm === 58 ? 340 : 440;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const lines: { text: string; font: string; center?: boolean; bold?: boolean }[] = [];
  const store = bill.store || {};
  const docTitle = bill.document_title || (bill.tax_mode === 'regular' && Number(bill.tax_paise || 0) > 0 ? 'TAX INVOICE' : 'BILL OF SUPPLY');

  lines.push({ text: docTitle, font: 'bold 12px "JetBrains Mono", monospace', center: true });
  lines.push({ text: store.name || 'KiranaPulse Store', font: 'bold 17px "Plus Jakarta Sans", sans-serif', center: true });
  lines.push({ text: store.address || '', font: '11px "Plus Jakarta Sans", sans-serif', center: true });
  lines.push({
    text: `Ph: ${store.phone || ''}${store.gstin ? ` | GSTIN: ${store.gstin}` : ''}`,
    font: '11px "JetBrains Mono", monospace',
    center: true,
  });
  if (bill.tax_mode === 'composition') {
    lines.push({
      text: 'Composition taxable person — not eligible to collect tax',
      font: '10px "Plus Jakarta Sans", sans-serif',
      center: true,
    });
  }
  lines.push({ text: '--------------------------------------------', font: '11px "JetBrains Mono", monospace' });
  lines.push({
    text: `Bill: ${bill.bill_no}   ${String(bill.created_at || '').slice(0, 16).replace('T', ' ')}`,
    font: '11px "JetBrains Mono", monospace',
  });
  lines.push({
    text: `Customer: ${bill.buyer_name_snapshot || 'Walk-in Cash'}`,
    font: '12px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif',
  });
  lines.push({ text: '--------------------------------------------', font: '11px "JetBrains Mono", monospace' });

  for (const item of bill.lines || []) {
    const label = item.hindi_name ? `${item.product_name_snapshot} (${item.hindi_name})` : item.product_name_snapshot;
    lines.push({
      text: label.slice(0, 42),
      font: '600 12px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif',
    });
    const qty = formatBaseQty(item.qty_bu, item.base_unit);
    const amt = formatINR(item.line_total_paise, true);
    lines.push({
      text: `  ${qty.padEnd(18, ' ')} ${amt.padStart(14, ' ')}`,
      font: '11px "JetBrains Mono", monospace',
    });
  }

  lines.push({ text: '--------------------------------------------', font: '11px "JetBrains Mono", monospace' });
  const mrpTotal = Number(bill.mrp_total_paise || 0);
  const totalSavings = Number(bill.total_savings_paise || 0);
  if (mrpTotal > 0 && totalSavings > 0) {
    lines.push({
      text: `MRP Total: ${formatINR(mrpTotal, true)}  You Saved: -${formatINR(totalSavings, true)}`,
      font: '11px "JetBrains Mono", monospace',
    });
  }
  lines.push({
    text: `TOTAL: ${formatINR(bill.total_paise, true)}`,
    font: 'bold 16px "JetBrains Mono", monospace',
  });
  lines.push({
    text: '(Incl. of all taxes · MRP / Discount only)',
    font: '10px "Plus Jakarta Sans", sans-serif',
  });
  if (bill.tax_mode === 'regular' && Number(bill.tax_paise || 0) > 0) {
    lines.push({
      text: `Incl. GST: ${formatINR(bill.tax_paise, true)} (already in MRP)`,
      font: '10px "JetBrains Mono", monospace',
    });
  }
  lines.push({
    text: `Cash ${formatINR(bill.cash_paise)} | UPI ${formatINR(bill.upi_paise)} | Udhaar ${formatINR(bill.udhaar_paise)}`,
    font: '11px "JetBrains Mono", monospace',
  });
  if (bill.upi_utr) {
    lines.push({ text: `UPI UTR: ${bill.upi_utr}`, font: '11px "JetBrains Mono", monospace' });
  } else if (bill.upi_ref && Number(bill.upi_paise || 0) > 0) {
    lines.push({ text: `UPI Ref: ${bill.upi_ref}`, font: '11px "JetBrains Mono", monospace' });
  }
  lines.push({ text: 'धन्यवाद! फिर पधारें • Thank You!', font: '600 12px "Noto Sans Devanagari", sans-serif', center: true });

  const totalHeight = 36 + lines.length * 20;
  canvas.width = pxW;
  canvas.height = totalHeight;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, pxW, totalHeight);
  ctx.fillStyle = '#111827';
  ctx.textBaseline = 'top';

  let y = 16;
  for (const l of lines) {
    ctx.font = l.font;
    if (l.center) {
      ctx.textAlign = 'center';
      ctx.fillText(l.text, pxW / 2, y, pxW - 16);
    } else {
      ctx.textAlign = 'left';
      ctx.fillText(l.text, 10, y, pxW - 20);
    }
    y += 20;
  }
}
