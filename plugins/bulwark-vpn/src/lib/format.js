export function bytes(n, locale) {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'];
  let i = 0;
  let value = Number(n) || 0;
  while (value >= 1000 && i < units.length - 1) { value /= 1000; i += 1; }
  return new Intl.NumberFormat(locale, { style: 'unit', unit: units[i], unitDisplay: 'short', maximumFractionDigits: value < 10 && i ? 1 : 0 }).format(value);
}

export const dateTime = (iso, locale) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

export function qrBlob(base64) {
  const raw = atob(base64);
  return new Blob([Uint8Array.from(raw, (c) => c.charCodeAt(0))], { type: 'image/png' });
}

/** WireGuard takes a tunnel's name from the file's: at most 15 plain characters. */
export function fileName(device) {
  const plain = device.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 15).replace(/-+$/, '');
  return `${plain || 'vpn'}.conf`;
}
