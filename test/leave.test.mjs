import { describe, expect, it } from 'vitest';
import { hasUnsaved, holdUnsaved, keepAsking, mayLeave } from '../src/lib/leave.js';
import { openRoute } from '../src/lib/routes.js';

describe('unsaved changes', () => {
  const api = (opened) => ({ ui: { openPage: async (id, path) => { opened.push(path); return true; } } });
  it('lets move when nothing is open or nothing changed', async () => {
    expect(await mayLeave()).toBe(true);
    const free = holdUnsaved({ dirty: () => false, ask: async () => false });
    expect(await mayLeave()).toBe(true);
    free();
  });
  it('stays on the page unless the person agrees', async () => {
    const opened = [];
    let answer = false;
    const free = holdUnsaved({ dirty: () => true, ask: async () => answer });
    expect(hasUnsaved()).toBe(true);
    expect(await openRoute(api(opened), 'Villa')).toBe(true);          // handled: no "can't open" error
    expect(opened).toEqual([]);
    answer = true; await openRoute(api(opened), 'Villa');
    expect(opened).toEqual(['Villa']);
    free();
    expect(hasUnsaved()).toBe(false);
  });
  it('asks once: agreed changes are given up, unless the move fails', async () => {
    let asked = 0;
    const free = holdUnsaved({ dirty: () => true, ask: async () => { asked += 1; return true; } });
    await mayLeave(); await mayLeave();
    expect([asked, hasUnsaved()]).toEqual([1, false]);
    keepAsking();
    expect(hasUnsaved()).toBe(true);
    free();
  });
  it('keeps the newer editor when an older one lets go', () => {
    const first = holdUnsaved({ dirty: () => false, ask: async () => true });
    const second = holdUnsaved({ dirty: () => true, ask: async () => true });
    first();
    expect(hasUnsaved()).toBe(true);
    second();
  });
});

describe('what opens beside the list', async () => {
  const { paneAction, paneListWidth, PANE_LIST } = await import('../src/lib/preview.js');
  it('previews what can be shown, edits what has an editor, else nothing', () => {
    expect(['a.pdf', 'a.png', 'a.txt', 'a.docx', 'a.md', 'a.excalidraw', 'a.zip', 'a.mp4'].map((name) => paneAction({ name })))
      .toEqual(['view', 'view', 'view', 'edit', 'edit', 'edit', null, null]);
    expect(paneAction({ name: 'a.pdf', isDir: true })).toBe(null);
    expect(paneAction(null)).toBe(null);
  });
  it('keeps the list readable and the pane wide enough', () => {
    expect(paneListWidth(100, 1200)).toBe(PANE_LIST.min);
    expect(paneListWidth(900, 1200)).toBe(1200 - PANE_LIST.paneMin);
    expect(paneListWidth(340, 1200)).toBe(340);
    expect(paneListWidth(340, 600)).toBe(PANE_LIST.min);
    expect(paneListWidth(500, 0)).toBe(500);                          // the room isn't measured yet
  });
});
