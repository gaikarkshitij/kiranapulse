export function formatINR(paise: number | null | undefined, showDecimals = false): string {
  const val = (paise ?? 0) / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : (Math.abs(val % 1) > 0.001 ? 2 : 0),
    maximumFractionDigits: 2,
  }).format(val);
}

export function formatBaseQty(qtyBu: number, baseUnit?: string | null): string {
  if (baseUnit === 'g') {
    return qtyBu >= 1000 ? `${+(qtyBu / 1000).toFixed(2)} kg` : `${qtyBu} g`;
  }
  if (baseUnit === 'ml') {
    return qtyBu >= 1000 ? `${+(qtyBu / 1000).toFixed(2)} L` : `${qtyBu} ml`;
  }
  return `${qtyBu} pcs`;
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 ** 3)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 ** 2)).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}
