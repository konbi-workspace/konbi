// The day's word search: drag over a word (or tap its two ends), and it is struck off.
// What was found and the time spent are kept for the day.

import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Loading } from '@plugin-host/ui';
import { clock, dayKey, line, puzzle, SIZE, wordAt } from '../lib/game.js';
import { getApi } from '../lib/host.js';

const KEY = 'today';                                    // {day, language, found: [[word, from, to]], seconds}

const languageOf = (api) => String(api.i18n.getLocale?.() || api.i18n.locale || 'en').slice(0, 2);

export function GamePage() {
  const api = getApi();
  const t = api.i18n.t;
  const language = languageOf(api);
  const [day, setDay] = useState(() => dayKey(new Date()));
  const game = useMemo(() => puzzle(day, language), [day, language]);
  const [state, setState] = useState(null);             // {found, seconds}, once read
  const [from, setFrom] = useState(null);               // the first letter chosen
  const [to, setTo] = useState(null);                   // where the finger is
  const down = useRef(false);
  const grid = useRef(null);

  useEffect(() => {
    let live = true;
    setState(null); setFrom(null); setTo(null);
    void Promise.resolve(api.storage.get(KEY)).catch(() => null).then((kept) => {
      if (live) setState(kept?.day === day && kept.language === language ? { found: kept.found ?? [], seconds: kept.seconds ?? 0 } : { found: [], seconds: 0 });
    });
    return () => { live = false; };
  }, [day, language]);
  const keep = (next) => { setState(next); void Promise.resolve(api.storage.set(KEY, { day, language, ...next })).catch(() => {}); };

  const won = !!state && state.found.length === game.words.length;
  // The clock runs while the page is on screen; a new day brings a new grid.
  const latest = useRef(); latest.current = { state, won };
  useEffect(() => {
    const tick = setInterval(() => {
      if (document.hidden) return;
      const today = dayKey(new Date());
      if (today !== day) { setDay(today); return; }
      const { state: now, won: done } = latest.current;
      if (now && !done) keep({ ...now, seconds: now.seconds + 1 });
    }, 1000);
    return () => clearInterval(tick);
  }, [day, language]);

  if (!state) return h(Loading, { label: t('app.loading') });

  const at = (e) => {
    const box = grid.current.getBoundingClientRect();
    const x = Math.floor(((e.clientX - box.left) / box.width) * SIZE), y = Math.floor(((e.clientY - box.top) / box.height) * SIZE);
    return x >= 0 && y >= 0 && x < SIZE && y < SIZE ? [x, y] : null;
  };
  const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];
  const choose = (end) => {
    const word = wordAt(game.rows, line(from, end), game.words);
    if (word && !state.found.some(([w]) => w === word)) keep({ ...latest.current.state, found: [...latest.current.state.found, [word, from, end]] });
    setFrom(null); setTo(null);
  };
  // A tap marks a first letter; a second tap, or the end of a drag, closes the word.
  const press = (cell) => { if (from && !same(from, cell)) { choose(cell); return; } down.current = true; setFrom(cell); setTo(cell); };
  const lift = (cell) => { if (down.current && cell && from && !same(from, cell)) choose(cell); down.current = false; };

  const struck = new Set(state.found.flatMap(([, a, b]) => line(a, b).map(([x, y]) => `${x},${y}`)));
  const picking = new Set((from ? line(from, to ?? from) ?? [from] : []).map(([x, y]) => `${x},${y}`));
  const found = new Set(state.found.map(([w]) => w));

  return h('div', { style: { height: '100%', overflowY: 'auto', color: 'var(--color-foreground)' } },
    h('div', { style: { maxWidth: 460, margin: '0 auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 } },
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' } },
        h('strong', { style: { fontSize: 16, flex: 1 } }, t('game.theme', { theme: game.theme })),
        h('span', { 'data-testid': 'clock', style: { fontVariantNumeric: 'tabular-nums', color: 'var(--color-muted-foreground)' } }, clock(state.seconds))),
      h('div', { ref: grid, role: 'grid', 'aria-label': t('game.grid'), 'data-testid': 'grid',
        onPointerDown: (e) => { const cell = at(e); if (cell) { e.currentTarget.setPointerCapture?.(e.pointerId); press(cell); } },
        onPointerMove: (e) => { if (down.current) { const cell = at(e); if (cell) setTo(cell); } },
        onPointerUp: (e) => lift(at(e)),
        onPointerCancel: () => { down.current = false; setFrom(null); setTo(null); },
        style: { display: 'grid', gridTemplateColumns: `repeat(${SIZE}, 1fr)`, touchAction: 'none', userSelect: 'none', cursor: 'pointer', borderRadius: 12, border: '1px solid var(--color-border)', overflow: 'hidden' } },
        game.rows.flatMap((row, y) => [...row].map((letter, x) => {
          const id = `${x},${y}`;
          const background = picking.has(id) ? 'color-mix(in srgb, var(--color-primary) 45%, transparent)' : struck.has(id) ? 'color-mix(in srgb, var(--color-success) 30%, transparent)' : 'transparent';
          return h('button', { key: id, type: 'button', role: 'gridcell', 'data-cell': id,
            onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press([x, y]); down.current = false; } },
            style: { aspectRatio: '1', padding: 0, border: 0, background, color: 'inherit', font: 'inherit', fontWeight: 600, fontSize: 'clamp(13px, 4.6vw, 19px)', cursor: 'inherit' } }, letter);
        }))),
      h('div', { role: 'status', style: { fontSize: 13, color: won ? 'var(--color-success)' : 'var(--color-muted-foreground)', fontWeight: won ? 600 : 400 } },
        won ? t('game.won', { time: clock(state.seconds) }) : `${t('game.found', { found: found.size, total: game.words.length })} · ${t('game.help')}`),
      h('ul', { 'data-testid': 'words', style: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 1fr))', gap: '4px 10px' } },
        game.words.map((w) => h('li', { key: w, 'data-found': found.has(w) || undefined, style: { fontSize: 13.5, textDecoration: found.has(w) ? 'line-through' : 'none', opacity: found.has(w) ? 0.45 : 1 } }, w))),
      state.found.length ? h('div', null, h(Button, { variant: 'ghost', size: 'sm', onClick: () => keep({ found: [], seconds: 0 }) }, t('game.restart'))) : null));
}
