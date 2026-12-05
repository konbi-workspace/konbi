// F7 share options and the link block that goes into a message.

import { formatSize } from './format.js';
import { baseName } from './paths.js';

// No look-alikes (0/O, 1/l/I).
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export function generatePassword(length = 16) {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  // 256 % 57 bias is negligible for a share password; keep it simple.
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** YYYY-MM-DD `days` from `now` in local time; '' for 0 or less (never expires). */
export function dateInDays(days, now = new Date()) {
  const n = Math.floor(Number(days) || 0);
  if (n <= 0) return '';
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
  const pad = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The end of that local day, as unix ms (SFTPGo's expires_at); 0 for no date. */
export function expiresAtFrom(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? ''));
  if (!m) return 0;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59).getTime();
}

/** How long a new link lasts unless the person changes it in the dialog. */
export const LINK_DAYS = 14;

/** Starting options of a new link: a password, and an end date. */
export function defaultShareOptions() {
  return { usePassword: true, password: generatePassword(), includePassword: false, expireDate: dateInDays(LINK_DAYS) };
}

/**
 * The share's name in SFTPGo, so shares made from mail stand out there.
 * SFTPGo refuses slashes, colons and control characters in share names.
 */
export function shareName(label) {
  const clean = String(label ?? '').replace(/[\/:\\\u0000-\u001f\u007f]/g, '-').trim().slice(0, 200);
  return `Bulwark - ${clean || 'file'}`;
}

/** One read share per entry. Resolves to the links, in order. */
export async function shareEntries(client, entries, options) {
  const password = options.usePassword ? String(options.password ?? '').trim() : '';
  const expiresAt = expiresAtFrom(options.expireDate);
  const links = [];
  for (const entry of entries) {
    const { id, url } = await client.createShare({
      paths: entry.paths ?? [entry.path], name: shareName(entry.name ?? baseName(entry.path)), description: 'Created from Bulwark Mail', password, expiresAt,
    });
    links.push({
      id, url, name: entry.name ?? baseName(entry.path), size: entry.isDir ? 0 : Number(entry.size) || 0,
      password, includePassword: !!(password && options.includePassword), expireDate: options.expireDate || '',
    });
  }
  return links;
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function safeUrl(url) {
  const s = String(url ?? '');
  return /^https?:\/\//i.test(s) ? s : '';
}

function details(t, link, locale) {
  const parts = [];
  if (link.size) parts.push(formatSize(link.size, locale));
  if (link.password && link.includePassword) parts.push(t('links.password', { password: link.password }));
  if (link.expireDate) parts.push(t('links.until', { date: link.expireDate }));
  return parts;
}

/** HTML and text listing the links, in the sender's language. Pattern from Bulwark's Nextcloud plugin (AGPL-3.0). */
export function linkBlock(t, links, locale) {
  const usable = (links ?? []).filter((l) => safeUrl(l.url));
  if (usable.length === 0) return { html: '', text: '' };
  const title = t('links.title');
  const items = usable.map((l) => {
    const extra = details(t, l, locale);
    return `<li><a href="${escapeHtml(safeUrl(l.url))}">${escapeHtml(l.name || l.url)}</a>${extra.length ? ` (${escapeHtml(extra.join(', '))})` : ''}</li>`;
  }).join('');
  // The empty paragraph puts the caret back in plain text after the block.
  const html = `<div class="sftpgo-links"><p><strong>${escapeHtml(title)}</strong></p><ul>${items}</ul></div><p></p>`;
  const lines = usable.map((l) => {
    const extra = details(t, l, locale);
    return `- ${l.name || l.url}: ${safeUrl(l.url)}${extra.length ? ` (${extra.join(', ')})` : ''}`;
  });
  return { html, text: `${title}\n${lines.join('\n')}` };
}
