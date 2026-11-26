import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ERROR_CODES, SftpgoError, errorFromException, errorFromResponse, errorText, needsConnect } from '../src/lib/errors.js';

const res = (status, body = '', extra = {}) => ({ status, ok: status >= 200 && status < 300, headers: {}, body, ...extra });
const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
const t = (key, vars = {}) => (manifest.locales.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k]);

describe('errorFromResponse', () => {
  it('passes successful answers', () => expect(errorFromResponse(res(200, '[]'))).toBe(null));
  it('treats SFTPGo\'s 400 for a bad API key as auth (SFTPGo 2.7 answer)', () => {
    const e = errorFromResponse(res(400, '{"error":"the provided api key is not valid","message":""}'));
    expect(e.code).toBe('auth');
    expect(needsConnect(e)).toBe(true);
  });
  it('maps the status codes of SPEC §8', () => {
    expect(errorFromResponse(res(401)).code).toBe('auth');
    expect(errorFromResponse(res(403, '{"error":"permission denied"}')).code).toBe('forbidden');
    expect(errorFromResponse(res(404, '{"error":"file does not exist","message":"Unable to get directory lister"}')).code).toBe('not_found');
    expect(errorFromResponse(res(413)).code).toBe('quota');
    expect(errorFromResponse(res(500, '{"error":"denying write due to space limit or quota exceeded"}')).code).toBe('quota');
    expect(errorFromResponse(res(502)).code).toBe('server');
    expect(errorFromResponse(res(400, '{"error":"invalid path"}')).code).toBe('rejected');
    const busy = errorFromResponse(res(429, '', { headers: { 'retry-after': '7' } }));
    expect([busy.code, busy.retryAfter]).toEqual(['rate_limited', 7]);
  });
  it('maps proxy refusals', () => {
    expect(errorFromResponse(res(403, '', { proxyError: 'blocked_address' })).code).toBe('blocked');
    expect(errorFromResponse(res(401, '', { proxyError: 'no_credential' })).code).toBe('not_connected');
  });
});

describe('errorFromException', () => {
  it('reads what proxy.fetch throws', () => {
    expect(errorFromException(new Error('Request timed out')).code).toBe('timeout');
    expect(errorFromException(new Error('NetworkError when attempting to fetch')).code).toBe('unreachable');
    expect(errorFromException(new Error('aborted')).code).toBe('cancelled');
    expect(errorFromException(new Error('weird')).code).toBe('unknown');
  });
});

describe('errorText', () => {
  it('has an English sentence for every code', () => {
    for (const code of ERROR_CODES) expect(manifest.locales.en[`error.${code}`], code).toBeTruthy();
  });
  it('adds SFTPGo\'s detail where it helps, and the wait for 429', () => {
    expect(errorText(t, new SftpgoError('forbidden', { detail: 'permission denied' }))).toBe('You aren\'t allowed to do this in that folder on SFTPGo. (permission denied)');
    expect(errorText(t, new SftpgoError('auth', { detail: 'x' }))).toBe('SFTPGo doesn\'t accept the connection any more.');
    expect(errorText(t, new SftpgoError('rate_limited', { retryAfter: 5 }))).toBe('SFTPGo is busy. Try again in 5 s.');
  });
});
