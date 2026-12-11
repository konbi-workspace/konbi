import { beforeEach, describe, expect, it, vi } from 'vitest';
import { announced, followLink, forgetMeetingServer, meetingName, openMeeting } from '../src/lib/meetings.js';

const BASE = 'https://mail.example.com:8443';
const answer = (body) => ({ status: 200, body: JSON.stringify(body) });
const fake = (meetings = true) => ({
  proxy: {
    accounts: async () => [{ credentialId: 'tickets', connected: true, origin: 'http://chat-service:8005' }],
    fetch: vi.fn(async (id, url, { body }) => (JSON.parse(body).about ? answer({ url: BASE }) : answer({ url: `${BASE}/a-1?jwt=t`, invite: `${BASE}/a-1` }))),
  },
  ui: { openExternalUrl: vi.fn(), ...(meetings ? { openMeeting: vi.fn() } : {}) },
});

describe('meetings', () => {
  beforeEach(forgetMeetingServer);
  it('knows its own links', () => {
    expect(meetingName(`${BASE}/salon-1`, BASE)).toBe('salon-1');
    expect(meetingName(`${BASE}/static/close.html`, BASE)).toBeNull();
    expect(meetingName('https://evil.example/salon-1', BASE)).toBeNull();
    expect(meetingName(`${BASE}/salon-1`, '')).toBeNull();
  });
  it('opens a meeting in the webmail and gives its address', async () => {
    const api = fake();
    expect(await openMeeting(api, { room: 'R' }, '#a')).toBe(`${BASE}/a-1`);
    expect(api.ui.openMeeting).toHaveBeenCalledWith(expect.objectContaining({ url: `${BASE}/a-1?jwt=t`, invite: `${BASE}/a-1`, title: '#a' }));
  });
  it('follows a meeting’s link into the window, any other outside', async () => {
    const api = fake();
    await followLink(api, `${BASE}/a-1`);
    expect(api.ui.openMeeting).toHaveBeenCalledTimes(1);
    await followLink(api, 'https://example.org/x');
    expect(api.ui.openExternalUrl).toHaveBeenCalledWith('https://example.org/x');
  });
  it('leaves links alone in a webmail without meetings', async () => {
    const api = fake(false);
    await followLink(api, `${BASE}/a-1`);
    expect(api.ui.openExternalUrl).toHaveBeenCalledWith(`${BASE}/a-1`);
    expect(api.proxy.fetch).not.toHaveBeenCalled();
  });
  it('tells a room once an hour', () => {
    const events = [{ createdAt: '2026-01-01T10:00:00Z', event: { body: `x ${BASE}/a-1` } }];
    expect(announced(events, `${BASE}/a-1`, Date.parse('2026-01-01T10:30:00Z'))).toBe(true);
    expect(announced(events, `${BASE}/a-1`, Date.parse('2026-01-01T12:00:00Z'))).toBe(false);
  });
});
