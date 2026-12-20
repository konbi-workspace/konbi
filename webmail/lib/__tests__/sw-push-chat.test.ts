import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

const SW = readFileSync(join(process.cwd(), 'public', 'sw.js'), 'utf8');

// konbi: a Chat signal sent through the relay shows without any content.
function worker(quiet: boolean, note?: Record<string, unknown>) {
  const listeners = new Map<string, (event: unknown) => void>();
  const shown: Array<{ title: string; options: Record<string, unknown> }> = [];
  const self = {
    location: { href: 'https://mail.example.com/sw.js', origin: 'https://mail.example.com' },
    navigator: { language: 'fr-FR' },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    registration: {
      showNotification: async (title: string, options: Record<string, unknown>) => { shown.push({ title, options }); },
      getNotifications: async () => [],
    },
  };
  const caches = { open: async () => ({ match: async () => (quiet ? { json: async () => ({ me: true }) } : undefined), put: async () => {} }) };
  // eslint-disable-next-line no-new-func
  new Function('self', 'caches', 'fetch', SW)(self, caches, async () => (note ? { ok: true, json: async () => note } : { ok: false }));
  return async () => {
    const waits: Promise<unknown>[] = [];
    listeners.get('push')!({
      data: { json: () => ({ kind: 'jmap-state-change', accountLabel: 'me', accountId: 'chat', emailIds: [], changed: { chat: { ChatMessage: '1' } } }) },
      waitUntil: (p: Promise<unknown>) => waits.push(p),
    });
    await Promise.all(waits);
    return shown;
  };
}

describe('Chat push', () => {
  it('says there is a new message, and opens Chat', async () => {
    const shown = await worker(false)();
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ title: 'Chat', options: { body: 'Nouveau message', data: { kind: 'konbi-chat' } } });
  });
  it('names who writes, and leads to the message', async () => {
    const shown = await worker(false, { title: 'Ada', body: 'Lunch?', path: 'r/abc/m/def', room: 'abc', more: 2 })();
    expect(shown[0]).toMatchObject({ title: 'Ada', options: { body: 'Lunch? (+2)', tag: 'konbi-chat:abc', data: { path: 'r/abc/m/def' } } });
  });
  it('stays silent under do not disturb', async () => {
    const shown = await worker(true)();
    expect(shown.every((n) => n.options.silent === true)).toBe(true);
  });
});
