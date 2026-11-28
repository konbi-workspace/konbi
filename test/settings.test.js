// Personal settings (M3).
import { afterEach, describe, expect, it } from 'vitest';
import { createAvatars } from '../src/lib/avatars.js';
import { composerPrefs, profileChange, sends, timePreference } from '../src/lib/preferences.js';
import { parsePath, settingsPath, SETTINGS } from '../src/lib/route.js';
import { clockLabel, dateTimeLabel, dayKey, dayLabel, setTimePreference, timeLabel } from '../src/lib/timeline.js';

describe('addresses', () => {
  it('names each tab; the notifications tab keeps the rules’ address', () => {
    for (const tab of SETTINGS) expect(parsePath(settingsPath(tab))).toMatchObject({ view: 'settings', tab });
    expect(parsePath('settings')).toMatchObject({ tab: 'profile' });
    expect(parsePath('settings/nothing')).toMatchObject({ tab: 'profile' });
    expect(parsePath('notifications/settings/room/R')).toMatchObject({ view: 'settings', tab: 'notifications', scope: { kind: 'room', id: 'R' } });
    expect(parsePath('settings/notifications')).toMatchObject({ scope: { kind: 'server' } });
  });
});

describe('writing', () => {
  const key = (more) => ({ key: 'Enter', ...more });
  it('sends with Enter, or only with Ctrl or ⌘ when chosen; never with Shift', () => {
    expect([sends(key(), 'enter'), sends(key({ shiftKey: true }), 'enter'), sends(key(), 'modifier'), sends(key({ ctrlKey: true }), 'modifier'), sends(key({ metaKey: true }), 'modifier'), sends({ key: 'a' }, 'enter')])
      .toEqual([true, false, false, true, true, false]);
  });
  it('starts a line with Enter on a phone', () => {
    expect([sends(key(), 'enter', true), sends(key({ ctrlKey: true }), 'enter', true)]).toEqual([false, true]);
  });
  it('is kept in this browser, and a choice made meanwhile wins', async () => {
    const values = { 'composer:U': { send: 'modifier' } };
    const storage = { get: async (k) => values[k], set: async (k, v) => { values[k] = v; } };
    const read = composerPrefs(storage, 'U');
    await read.ready;
    expect(read.get().send).toBe('modifier');
    const early = composerPrefs(storage, 'U');
    await early.set({ send: 'enter' });
    await early.ready;
    expect([early.get().send, values['composer:U'].send]).toEqual(['enter', 'enter']);
  });
});

describe('the profile', () => {
  const saved = { displayName: 'Alice', bio: '' };
  it('sends only what changed', () => {
    expect(profileChange(saved, { displayName: 'Alice ', bio: '' })).toMatchObject({ changed: false, change: {} });
    expect(profileChange(saved, { displayName: 'Alice', bio: 'Hi' })).toMatchObject({ change: { bio: 'Hi' }, problem: null });
    expect(profileChange({ ...saved, bio: 'Hi' }, { displayName: 'Alice', bio: '' }).change).toEqual({ bio: '' });
  });
  it('says what can’t be saved', () => {
    expect(profileChange(saved, { displayName: ' ', bio: '' }).problem).toMatch(/empty/);
    expect(profileChange(saved, { displayName: '🙂'.repeat(32), bio: '' }).problem).toBeNull();
    expect(profileChange(saved, { displayName: 'a'.repeat(33), bio: '' }).problem).toMatch(/32/);
    expect(profileChange(saved, { displayName: 'Alice', bio: 'a'.repeat(1001) }).problem).toMatch(/1000/);
  });
});

describe('time', () => {
  afterEach(() => setTimePreference({}));
  const late = new Date('2026-11-28T23:30:00Z');
  it('shows times and days in one’s zone and hours', () => {
    setTimePreference(timePreference({ timezone: 'Asia/Tokyo', timeFormat: 3 }));
    expect([timeLabel(late, 'en-US'), clockLabel(late, 'en-US'), dayKey(late)]).toEqual(['08:30', '08:30', '2026-11-29']);
    expect(dateTimeLabel(late, undefined, 'en-US')).toMatch(/Nov 29, 2026.*08:30/);
    setTimePreference(timePreference({ timezone: 'America/New_York', timeFormat: 2 }));
    expect([timeLabel(late, 'en-US'), dayKey(late)]).toEqual(['06:30 PM', '2026-11-28']);
  });
  it('calls days today and yesterday in that zone', () => {
    setTimePreference({ zone: 'Asia/Tokyo' });
    expect(dayLabel(late, new Date('2026-11-29T10:00:00Z'), 'en-US')).toBe('Today');
    expect(dayLabel(late, new Date('2026-11-30T10:00:00Z'), 'en-US')).toBe('Yesterday');
    expect(dayLabel(late, new Date('2026-12-05T10:00:00Z'), 'en-US')).toBe('Sunday, November 29');
  });
  it('ignores a zone the browser doesn’t know, and “as this device”', () => {
    expect(timePreference({ timezone: '', timeFormat: 1 })).toEqual({ zone: undefined, cycle: undefined });
    setTimePreference({ zone: 'Moon/Base' });
    expect(() => timeLabel(late)).not.toThrow();
  });
});

describe('pictures', () => {
  it('reads each once, however its address is signed, and says when it is there', async () => {
    const asked = [];
    const avatars = createAvatars({ hold: (key, url) => { asked.push(url); return { promise: Promise.resolve(`blob:${key}`) }; } });
    let told = 0; avatars.subscribe(() => { told += 1; });
    expect([avatars.address(null), avatars.address('/assets/a?sig=1'), avatars.address('/assets/a?sig=2')]).toEqual([undefined, undefined, undefined]);
    await new Promise((r) => setTimeout(r, 0));
    expect([avatars.address('/assets/a?sig=3'), asked.length, told, avatars.version()]).toEqual(['blob:avatar /assets/a', 1, 1, 1]);
  });
});
