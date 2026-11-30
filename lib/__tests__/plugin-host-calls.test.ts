// konbi: api.calls (permission ui:calls).
import { beforeEach, describe, expect, it } from 'vitest';
import { doCallsConnect, doCallsPrepare, doCallsShow, doCallsState, CALL_QUESTIONS_PER_MINUTE, MAX_CALL_TITLE } from '../plugin-sandbox/host-api-calls';
import { configureCalls, declineCall, resetCalls, useCallStore } from '../calls/controller';
import { HIGH_RISK_PERMISSIONS } from '../plugin-sandbox/permission-text';
import type { InstalledPlugin } from '../plugin-types';

const plugin = (id: string) => ({ id, name: 'Chat', permissions: ['ui:calls'] }) as unknown as InstalledPlugin;

beforeEach(() => {
  resetCalls();
  configureCalls('wss://calls.example.com');
});

describe('api.calls', () => {
  it('takes one line of a title and nothing else', async () => {
    expect(() => doCallsPrepare(plugin('a'), { title: '' })).toThrow();
    expect(() => doCallsPrepare(plugin('a'), { title: 'x'.repeat(MAX_CALL_TITLE + 1) })).toThrow();
    expect(() => doCallsPrepare(plugin('a'), { title: 'x', url: 'wss://elsewhere' })).toThrow();
    const asked = doCallsPrepare(plugin('a'), { title: '#general\nsecond‮ line' });
    expect(useCallStore.getState().question?.title).toBe('#general second line');
    declineCall();
    expect(await asked).toBeNull();
  });

  it('asks only so often', async () => {
    for (let i = 0; i < CALL_QUESTIONS_PER_MINUTE; i += 1) {
      const asked = doCallsPrepare(plugin('b'), { title: 't' });
      declineCall();
      await asked;
    }
    expect(() => doCallsPrepare(plugin('b'), { title: 't' })).toThrow(/a minute/);
  });

  it('checks what it is handed', () => {
    expect(() => doCallsConnect(plugin('a'), 5, { id: 'r', token: 't', key: 'k' })).toThrow();
    expect(() => doCallsConnect(plugin('a'), 'ticket', { id: 'r', token: 't' })).toThrow();
    expect(() => doCallsConnect(plugin('a'), 'ticket', { id: 'r', token: 't', key: 'k', url: 'wss://x' })).toThrow();
    expect(doCallsState(plugin('a'))).toEqual({ available: true, call: null });
    expect(doCallsShow(plugin('a'))).toBe(false);
  });

  it('is marked as a permission to look at', () => {
    expect(HIGH_RISK_PERMISSIONS.has('ui:calls')).toBe(true);
  });
});
