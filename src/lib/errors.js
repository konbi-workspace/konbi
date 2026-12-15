// SFTPGo and proxy failures turned into a few codes, each with one plain
// sentence for the user (SPEC §8). Never a stack trace.
// The structure follows Bulwark's Nextcloud plugin (AGPL-3.0).

export class SftpgoError extends Error {
  /** @param {string} code one of ERROR_CODES  @param {{ status?: number, detail?: string, retryAfter?: number }} [info] */
  constructor(code, info = {}) {
    super(info.detail ? `${code}: ${info.detail}` : code);
    this.name = 'SftpgoError';
    this.code = code;
    this.status = info.status ?? 0;
    this.detail = info.detail ?? '';
    this.retryAfter = info.retryAfter ?? 0;
  }
}

export const ERROR_CODES = [
  'not_connected', 'auth', 'forbidden', 'not_found', 'exists', 'quota', 'too_large', 'rate_limited',
  'timeout', 'no_answer', 'unreachable', 'blocked', 'server', 'cancelled', 'wrong_server', 'bad_answer', 'bad_path',
  'rejected', 'login_expired', 'denied', 'no_signin', 'attach_refused', 'mail_upload', 'mail_rate_limited', 'too_large_upload', 'changed',
  'zip_failed', 'shared_inside', 'shared_name', 'shared_delete', 'shared_held', 'network_delete', 'network_fixed', 'into_itself', 'too_many', 'unknown',
];

// The proxy marks its own refusals (res.proxyError).
const PROXY_CODES = {
  no_credential: 'not_connected',
  rate_limited: 'rate_limited',
  timeout: 'timeout',
  unreachable: 'unreachable',
  blocked_address: 'blocked',
  wrong_origin: 'blocked',
  redirect_off_origin: 'blocked',
  too_large: 'too_large',
};

/** SFTPGo's own error text: {"error": "...", "message": "..."}. */
export function sftpgoMessage(body) {
  let data = body;
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch { return ''; }
  }
  const parts = [data?.message, data?.error].filter((s) => typeof s === 'string' && s.trim());
  return parts.join(': ').slice(0, 300);
}

function retryAfterSeconds(headers) {
  const raw = headers?.['retry-after'] ?? headers?.['Retry-After'];
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 300) : 0;
}

/** The error for a proxy.fetch result, or null when it went through. */
export function errorFromResponse(res) {
  if (!res || typeof res !== 'object') return new SftpgoError('unknown');
  if (res.proxyError) {
    return new SftpgoError(PROXY_CODES[res.proxyError] ?? 'unknown', { status: res.status, detail: String(res.proxyError) });
  }
  if (res.ok) return null;
  const status = Number(res.status) || 0;
  const detail = sftpgoMessage(res.body);
  const info = { status, detail };
  // SFTPGo answers an unknown or revoked API key with 400, not 401.
  if (status === 401 || (status === 400 && /api key/i.test(detail))) return new SftpgoError('auth', info);
  if (status === 403 && /api key|token/i.test(detail)) return new SftpgoError('auth', info);
  if (status === 403) return new SftpgoError('forbidden', info);
  if (status === 404) return new SftpgoError('not_found', info);
  if (status === 409) return new SftpgoError('exists', info);
  if (status === 413 || /quota/i.test(detail)) return new SftpgoError('quota', info);
  if (status === 429) return new SftpgoError('rate_limited', { ...info, retryAfter: retryAfterSeconds(res.headers) });
  if (status === 408 || status === 504) return new SftpgoError('timeout', info);
  if (status === 400) return new SftpgoError('rejected', info);
  if (status >= 500) return new SftpgoError('server', info);
  return new SftpgoError('unknown', info);
}

/** An exception thrown by api.proxy.fetch itself (the host refused, or the network broke). */
export function errorFromException(err, signal) {
  if (err instanceof SftpgoError) return err;
  if (signal?.aborted) return new SftpgoError('cancelled');
  const message = String(err?.message ?? err ?? '');
  if (/cancel|abort/i.test(message)) return new SftpgoError('cancelled');
  if (/timed out/i.test(message)) return new SftpgoError('timeout');
  if (/larger than/i.test(message)) return new SftpgoError('too_large');
  if (/at most \d+ proxy requests|rate.?limit|too many requests/i.test(message)) return new SftpgoError('rate_limited');
  if (/network|fetch failed/i.test(message)) return new SftpgoError('unreachable');
  return new SftpgoError('unknown', { detail: message.slice(0, 200) });
}

/** An exception from the mail side (api.jmap.uploadBlob, api.email.*): not SFTPGo's fault. */
export function mailError(err, signal) {
  if (err instanceof SftpgoError) return err;
  if (signal?.aborted) return new SftpgoError('cancelled');
  const message = String(err?.message ?? err ?? '');
  if (/rate.?limit|too many requests|429/i.test(message)) return new SftpgoError('mail_rate_limited');
  if (/larger than|too large|413|25 MB/i.test(message)) return new SftpgoError('too_large');
  return new SftpgoError('mail_upload', { detail: message.slice(0, 200) });
}

/** Whether the user should be offered to connect again. */
export function needsConnect(err) {
  return err instanceof SftpgoError && ['auth', 'not_connected', 'wrong_server'].includes(err.code);
}

/** Worth retrying a GET once (SPEC §8). */
export function isTransient(err) {
  return err instanceof SftpgoError && ['unreachable', 'timeout', 'rate_limited'].includes(err.code);
}

/** One sentence for the user; `t` is api.i18n.t. SFTPGo's text is added where it helps. */
export function errorText(t, err) {
  const e = err instanceof SftpgoError ? err : errorFromException(err);
  const code = ERROR_CODES.includes(e.code) ? e.code : 'unknown';
  if (code === 'rate_limited' && e.retryAfter) return t('error.rate_limited_wait', { seconds: e.retryAfter });
  const text = t(`error.${code}`);
  if (code === 'attach_refused' && e.detail) return t('error.attach_refused_name', { name: e.detail });
  if (code === 'too_large' && e.detail) return t('error.too_large_name', { name: e.detail });
  if (code === 'shared_held') return t('error.shared_held', { name: e.detail });
  return ['forbidden', 'rejected', 'unknown', 'bad_answer', 'mail_upload', 'zip_failed'].includes(code) && e.detail ? `${text} (${e.detail})` : text;
}
