// One's status in the webmail's account menu.
import { describe, expect, it } from 'vitest';
import { accountMenu, createStatusMenu } from '../src/lib/status-menu.js';

const ready = (status = 1) => ({ ready: true, status });
const ids = (menu) => menu.items.map((i) => i.id);

describe('the account menu', () => {
  it('offers nothing until the choice is known', () => {
    expect(accountMenu({ ready: false, status: 1 }, null)).toBeNull();
    expect(accountMenu(ready(0), null)).toBeNull();
  });
  it('ticks the presence chosen and dots the avatar with it', () => {
    const menu = accountMenu(ready(3), null);
    expect(ids(menu)).toEqual(['presence-1', 'presence-2', 'presence-3', 'presence-4', 'status']);
    expect(menu.items.filter((i) => i.checked).map((i) => i.id)).toEqual(['presence-3']);
    expect(menu.presence).toEqual({ dot: 'busy', label: 'Chat: Do not disturb' });
    expect(menu.items[4]).toEqual({ id: 'status', label: 'Set a status…', icon: 'mood-smile' });
  });
  it('shows one’s own line, and a way to clear it', () => {
    const menu = accountMenu(ready(), { emoji: '🍜', text: 'Lunch' });
    expect(menu.items.slice(4)).toEqual([{ id: 'status', label: 'Lunch', note: 'Change status…', emoji: '🍜' }, { id: 'clear', label: 'Clear status', icon: 'x' }]);
    expect(menu.presence.label).toBe('Chat: Online · 🍜 Lunch');
  });
  it('keeps within the webmail’s lengths', () => {
    const menu = accountMenu(ready(), { emoji: '🍜', text: '🙂'.repeat(100) });
    expect(menu.items[4].label.length).toBeLessThanOrEqual(120);
    expect(menu.presence.label.length).toBeLessThanOrEqual(200);
    expect(menu.items.length).toBeLessThanOrEqual(10);
  });
});

function started({ user = {}, status = 1 } = {}) {
  const state = { user, shown: [], failed: [], cleared: 0, edited: 0, choose: async (n) => { state.preference.status = n; redraw(); } };
  state.preference = ready(status);
  let redraw = () => {};
  const menu = createStatusMenu({
    presence: { preference: state.preference, choose: (n) => state.choose(n) },
    read: async () => state.user,
    clear: async () => { state.cleared += 1; },
    show: (m) => { state.shown.push(m); },
    edit: async () => { state.edited += 1; state.user = { customStatus: { emoji: '🌴', text: 'Away for a bit' } }; },
    failed: (text) => state.failed.push(text),
    watch: (draw) => { redraw = draw; draw(); return () => { redraw = () => {}; }; },
  });
  const last = () => state.shown.at(-1);
  return { state, menu, last };
}

describe('keeping it', () => {
  it('hands the menu over when it changes only', async () => {
    const { state, menu } = started();
    await menu.refresh(); await menu.refresh();
    expect(state.shown).toHaveLength(1);
  });
  it('chooses a presence', async () => {
    const { menu, last } = started();
    await menu.press('presence-2');
    expect(last().presence.dot).toBe('away');
  });
  it('says when a choice isn’t saved', async () => {
    const { state, menu } = started();
    state.choose = async () => { throw new Error('no'); };
    await menu.press('presence-2');
    expect(state.failed).toEqual(['Your status couldn’t be saved. Please choose again.']);
  });
  it('reads the line again after the dialog, and clears it', async () => {
    const { state, menu, last } = started();
    await menu.press('status');
    expect([state.edited, last().items[4].label]).toEqual([1, 'Away for a bit']);
    await menu.press('clear');
    expect([state.cleared, last().items[4].label, ids(last()).includes('clear')]).toEqual([1, 'Set a status…', false]);
  });
  it('drops a line that has ended', async () => {
    const { menu, last } = started({ user: { customStatus: { emoji: '🍜', text: 'Lunch', expiresAt: '2000-01-01T00:00:00Z' } } });
    await menu.refresh();
    expect(last().items[4].label).toBe('Set a status…');
  });
  it('takes the menu away when stopped', async () => {
    const { state, menu, last } = started();
    menu.stop(); menu.stop();
    await menu.refresh();
    expect([last(), state.shown.length]).toEqual([null, 2]);
  });
});
