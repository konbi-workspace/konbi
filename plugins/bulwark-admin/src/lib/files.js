// Home > Administration > File server: the plain parts (admin_files.py in the stack answers).

/** Bytes as people read them: 1.2 GB, 340 MB. */
export function size(locale, bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let n = Number(bytes) || 0; let i = 0;
  while (n >= 1000 && i < units.length - 1) { n /= 1000; i += 1; }
  const digits = n < 10 && i > 0 ? 1 : 0;
  try { return `${new Intl.NumberFormat(locale || 'en', { maximumFractionDigits: digits }).format(n)} ${units[i]}`; } catch { return `${n.toFixed(digits)} ${units[i]}`; }
}

/** What a network folder's test found, in a few words. */
export function testText(t, r) {
  if (r.ok) return t('files.network.answers', { ms: r.ms });
  return t(`files.network.${{ silent: 'silent', refused: 'refused', 'not sftp': 'notSftp', 'bad address': 'badAddress' }[r.why] || 'failed'}`);
}

/** How someone is connected: Drive and the webmail go through SFTPGo's web API. */
export function protocolText(t, p) {
  if (/^HTTP/i.test(p || '')) return t('files.protocol.web');
  if (p === 'DAV') return 'WebDAV';
  if (p === 'SSH' || p === 'SCP') return 'SFTP';
  return p || '?';
}
