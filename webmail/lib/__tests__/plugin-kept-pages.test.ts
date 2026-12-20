import { describe, expect, it } from 'vitest';
import { MAX_KEPT_PAGES, nextFrames, type PageFrame, type ShownPage } from '@/lib/plugin-sandbox/kept-pages';
import { checkPages } from '@/lib/plugin-sandbox/pages';

const page = (id: string, keep = true, path = ''): ShownPage => ({ key: `a/${id}/${id}`, pluginId: id, pageId: id, path, fill: true, keep });
const asBefore = (f: PageFrame) => ({ keep: f.keep });
const visit = (frames: PageFrame[], ...pages: (ShownPage | null)[]) => pages.reduce((all, p) => nextFrames(all, p, asBefore), frames);
const ids = (frames: PageFrame[]) => frames.map((f) => f.pluginId);

describe('kept plugin pages', () => {
  it('drops an ordinary page when the user leaves it, and holds a kept one', () => {
    expect(ids(visit([], page('notes', false), null))).toEqual([]);
    expect(ids(visit([], page('vault'), null))).toEqual(['vault']);
    expect(ids(visit([], page('vault'), page('notes', false), page('drive')))).toEqual(['vault', 'drive']);
  });

  it('never moves a frame, and follows its path while on screen', () => {
    const frames = visit([], page('vault'), page('drive'), page('vault', true, 'item/1'), null);
    expect(ids(frames)).toEqual(['vault', 'drive']);
    expect(frames[0].path).toBe('item/1');
  });

  it('gives back the same list when nothing changed', () => {
    const frames = visit([], page('vault'));
    expect(nextFrames(frames, page('vault'), asBefore)).toBe(frames);
    const away = nextFrames(frames, null, asBefore);
    expect(away).toBe(frames);
  });

  it('drops the page left longest ago beyond the limit', () => {
    const many = Array.from({ length: MAX_KEPT_PAGES + 1 }, (_, i) => page(`p${i}`));
    const frames = visit([], ...many, page('p0'), page('last'), null);
    expect(frames.length).toBeLessThanOrEqual(MAX_KEPT_PAGES + 1);
    expect(ids(visit(frames, page('p0'), null))).not.toContain('p1');
    expect(ids(frames)).toContain('p0');
  });

  it('drops a frame that may not stay (another account, a plugin turned off)', () => {
    const frames = visit([], page('vault'));
    expect(nextFrames(frames, null, () => null)).toEqual([]);
    expect(nextFrames(frames, null, () => ({ keep: false }))).toEqual([]);
  });

  it('is asked for by the page', () => {
    expect(checkPages([{ id: 'vault', title: 'Vault', keepAlive: true }])[0].keepAlive).toBe(true);
    expect(checkPages([{ id: 'vault', title: 'Vault', keepAlive: false }])[0]).not.toHaveProperty('keepAlive');
    expect(() => checkPages([{ id: 'vault', title: 'Vault', keepAlive: 'yes' }])).toThrow(/keepAlive/);
  });

  it('keeps homeOnly only when it is true (konbi)', () => {
    expect(checkPages([{ id: 'manager', title: 'Manager', homeOnly: true }])[0].homeOnly).toBe(true);
    expect(checkPages([{ id: 'manager', title: 'Manager', homeOnly: false }])[0]).not.toHaveProperty('homeOnly');
    expect(() => checkPages([{ id: 'manager', title: 'Manager', homeOnly: 'yes' }])).toThrow(/homeOnly/);
  });
});
