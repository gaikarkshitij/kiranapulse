const PASTEL_PALETTE = [
  { bg: '#DCFCE7', fg: '#15803D' }, // Emerald mint
  { bg: '#DBEAFE', fg: '#1D4ED8' }, // Cobalt sky
  { bg: '#FCE7F3', fg: '#BE185D' }, // Rose blush
  { bg: '#FEF3C7', fg: '#B45309' }, // Warm marigold
  { bg: '#E0E7FF', fg: '#3730A3' }, // Indigo slate
  { bg: '#FEE2E2', fg: '#B91C1C' }, // Crimson tint
  { bg: '#CCFBF1', fg: '#0F766E' }, // Teal mint
  { bg: '#FFEDD5', fg: '#C2410C' }, // Saffron soft
];

export function getInitials(name: string): string {
  const parts = (name || 'KP')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'KP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getAvatarTone(seed: string | number): { bg: string; fg: string } {
  const str = String(seed || '0');
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return PASTEL_PALETTE[hash % PASTEL_PALETTE.length];
}
