// F5: request files. An upload link (SFTPGo write share, scope 2) to a new
// folder; anyone with the link (and the password) can put files there.

import { escapeHtml, expiresAtFrom, shareName } from './shares.js';
import { cleanName, joinPath, normalizePath } from './paths.js';

/** Where request folders go: <requestFolder> (setting), default "/Mail attachments/Requests". */
export function requestRoot(settings) {
  const base = String(settings?.requestFolder ?? '').trim() || 'Mail attachments/Requests';
  try { return normalizePath('/' + base); } catch { return '/Mail attachments/Requests'; }
}

/** A suggested folder name: "Request 2026-11-26 14.05". */
export function suggestedName(now = new Date()) {
  const pad = (x) => String(x).padStart(2, '0');
  return `Request ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}.${pad(now.getMinutes())}`;
}

/** Make the folder and the upload link. Resolves to the link. */
export async function createRequest(client, { root, name, options, maxUses = 0 }) {
  const folder = await client.mkdir(joinPath(root, cleanName(String(name ?? '').trim() || suggestedName())));
  const password = options.usePassword ? String(options.password ?? '').trim() : '';
  const { id, url } = await client.createShare({
    paths: [folder], name: shareName(`upload to ${folder.split('/').pop()}`), description: 'Upload link created from Bulwark Mail',
    scope: 2, password, expiresAt: expiresAtFrom(options.expireDate), maxUses,
  });
  return { id, url, folder, password, includePassword: !!(password && options.includePassword), expireDate: options.expireDate || '', maxUses };
}

/** The lines that go in the message. */
export function requestBlock(t, link) {
  const extra = [];
  if (link.password && link.includePassword) extra.push(t('links.password', { password: link.password }));
  if (link.expireDate) extra.push(t('links.until', { date: link.expireDate }));
  const tail = extra.length ? ` (${extra.join(', ')})` : '';
  const html = `<p>${escapeHtml(t('request.lead'))} <a href="${escapeHtml(link.url)}">${escapeHtml(link.url)}</a>${escapeHtml(tail)}</p><p></p>`;
  return { html, text: `${t('request.lead')} ${link.url}${tail}` };
}
