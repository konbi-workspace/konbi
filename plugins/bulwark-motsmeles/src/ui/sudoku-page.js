// The day's sudoku. The clock starts when the player presses Start (the grid is hidden until then),
// every wrong digit adds PENALTY seconds, and there is no starting again: the ranking compares these times.

import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Loading } from '@plugin-host/ui';
import { clock, dayKey } from '../lib/game.js';
import { getApi } from '../lib/host.js';
import { board as readBoard, submit } from '../lib/ranking.js';
import { related, sudoku } from '../lib/sudoku.js';

const GAME = 'sudoku';
const KEY = 'sudoku-today';        // {day, values, notes, seconds, errors, started}, with the account
export const PENALTY = 30;

const fresh = (given) => ({ values: [...given], notes: Array(81).fill(0), seconds: 0, errors: 0, started: false });
const primary = (percent) => `color-mix(in srgb, var(--color-primary) ${percent}%, transparent)`;
const muted = 'var(--color-muted-foreground)';

export function SudokuPage() {
  const api = getApi();
  const t = api.i18n.t;
  const [day, setDay] = useState(() => dayKey(new Date()));
  const game = useMemo(() => sudoku(day), [day]);
  const [state, setState] = useState(null);
  const [cell, setCell] = useState(null);
  const [noting, setNoting] = useState(false);
  const [wrong, setWrong] = useState(null);               // {at, digit}, shown for a moment
  const latest = useRef(null);
  const keep = (next) => {
    latest.current = next; setState(next);
    void Promise.resolve(api.storage.set(KEY, { day, ...next }, { sync: true })).catch(() => {});
  };

  useEffect(() => {
    let live = true;
    latest.current = null; setState(null); setCell(null);
    void Promise.resolve(api.storage.get(KEY)).catch(() => null).then((kept) => {
      if (!live) return;
      const ok = kept?.day === day && Array.isArray(kept.values) && kept.values.length === 81;
      const next = ok ? { values: kept.values, notes: kept.notes ?? Array(81).fill(0), seconds: kept.seconds ?? 0, errors: kept.errors ?? 0, started: !!kept.started } : fresh(game.given);
      latest.current = next; setState(next);
    });
    return () => { live = false; };
  }, [day]);

  const won = !!state && state.values.every((v, i) => v === game.solution[i]);
  const total = state ? state.seconds + PENALTY * state.errors : 0;

  // Once a second while on screen; kept every five, so a reload loses nothing that matters.
  useEffect(() => {
    const tick = setInterval(() => {
      if (document.hidden) return;
      const today = dayKey(new Date());
      if (today !== day) { setDay(today); return; }
      const now = latest.current;
      if (!now?.started || now.values.every((v, i) => v === game.solution[i])) return;
      const next = { ...now, seconds: now.seconds + 1 };
      if (next.seconds % 5 === 0) keep(next); else { latest.current = next; setState(next); }
    }, 1000);
    return () => clearInterval(tick);
  }, [day]);

  const [ranks, setRanks] = useState(null);
  useEffect(() => {
    let live = true;
    const ask = won ? submit(api, GAME, day, Math.max(10, total)) : readBoard(api, GAME, day);
    void Promise.resolve(ask).then((r) => { if (live && r) setRanks(r); }, () => {});
    return () => { live = false; };
  }, [day, won]);

  const play = (digit) => {
    const now = latest.current;
    if (!now?.started || cell === null || won || game.given[cell] || now.values[cell]) return;
    if (noting) { const notes = [...now.notes]; notes[cell] ^= 1 << digit; keep({ ...now, notes }); return; }
    if (digit !== game.solution[cell]) {
      keep({ ...now, errors: now.errors + 1 });
      setWrong({ at: cell, digit });
      return;
    }
    const values = [...now.values]; values[cell] = digit;
    const notes = now.notes.map((n, i) => (i === cell ? 0 : related(i, cell) ? n & ~(1 << digit) : n));
    setWrong(null); keep({ ...now, values, notes });
  };
  const erase = () => {
    const now = latest.current;
    if (!now || cell === null || !now.notes[cell]) return;
    const notes = [...now.notes]; notes[cell] = 0; keep({ ...now, notes });
  };
  useEffect(() => {
    if (!wrong) return undefined;
    const timer = setTimeout(() => setWrong(null), 900);
    return () => clearTimeout(timer);
  }, [wrong]);

  const keys = useRef(); keys.current = { play, erase };
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -9, ArrowDown: 9 }[e.key];
      if (/^[1-9]$/.test(e.key)) keys.current.play(Number(e.key));
      else if (e.key === 'Backspace' || e.key === 'Delete') keys.current.erase();
      else if (e.key.toLowerCase() === 'n') setNoting((v) => !v);
      else if (step) { e.preventDefault(); setCell((c) => ((c ?? 40) + step + 81) % 81); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!state) return h(Loading, { label: t('app.loading') });

  const chosen = cell === null ? 0 : state.values[cell];
  const line = (heavy) => `${heavy ? 2 : 1}px solid ${heavy ? muted : 'var(--color-border)'}`;
  const grid = h('div', { role: 'grid', 'aria-label': t('sudoku.grid'), 'data-testid': 'sudoku-grid',
    style: { display: 'grid', gridTemplateColumns: 'repeat(9, minmax(0, 1fr))', border: line(true), borderRadius: 10, overflow: 'hidden', userSelect: 'none', touchAction: 'manipulation',
      filter: state.started ? 'none' : 'blur(7px)', pointerEvents: state.started ? 'auto' : 'none' } },
  state.values.map((value, i) => {
    const bad = wrong?.at === i;
    const background = bad ? 'color-mix(in srgb, var(--color-destructive, #dc2626) 25%, transparent)'
      : i === cell ? primary(32) : chosen && value === chosen ? primary(20) : cell !== null && related(i, cell) ? primary(8) : 'transparent';
    return h('button', { key: i, type: 'button', role: 'gridcell', 'data-cell': i, onClick: () => setCell(i),
      style: { aspectRatio: '1', minWidth: 0, padding: 0, background, font: 'inherit', fontSize: 'clamp(16px, 5.4vw, 23px)', cursor: 'pointer', borderRadius: 0,
        fontWeight: game.given[i] ? 650 : 500, color: bad ? 'var(--color-destructive, #dc2626)' : game.given[i] ? 'inherit' : 'var(--color-primary)',
        border: 0, borderRight: i % 9 === 8 ? 0 : line(i % 3 === 2), borderBottom: i >= 72 ? 0 : line(Math.floor(i / 9) % 3 === 2) } },
    bad ? wrong.digit : value || (state.notes[i] ? h('span', { style: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', fontSize: 'clamp(7px, 2vw, 9px)', lineHeight: 1.15, color: muted, fontWeight: 400 } },
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => h('span', { key: d }, state.notes[i] & (1 << d) ? d : ''))) : ''));
  }));

  const placed = (d) => state.values.filter((v) => v === d).length;
  const pad = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(9, minmax(0, 1fr))', gap: 4 } },
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => h('button', { key: d, type: 'button', 'data-digit': d, onClick: () => play(d), disabled: placed(d) === 9,
      style: { minWidth: 0, height: 48, padding: 0, borderRadius: 10, border: '1px solid var(--color-border)', background: noting ? primary(10) : 'transparent', color: 'inherit', font: 'inherit', fontSize: 21, fontWeight: 600, cursor: 'pointer', opacity: placed(d) === 9 ? 0.25 : 1 } }, d)));

  return h('div', { style: { height: '100%', overflowY: 'auto', color: 'var(--color-foreground)' } },
    h('div', { style: { maxWidth: 460, margin: '0 auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 } },
      h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 8 } },
        h('strong', { style: { fontSize: 16, flex: 1 } }, t(`sudoku.level.${game.level}`)),
        state.errors ? h('span', { 'data-testid': 'errors', style: { fontSize: 13, color: 'var(--color-destructive, #dc2626)' } }, t('sudoku.errors', { count: state.errors, seconds: PENALTY * state.errors })) : null,
        h('span', { 'data-testid': 'sudoku-clock', style: { fontVariantNumeric: 'tabular-nums', color: muted } }, clock(total))),
      h('div', { style: { position: 'relative' } }, grid,
        state.started ? null : h('div', { style: { position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, textAlign: 'center', padding: 24 } },
          h(Button, { onClick: () => keep({ ...latest.current, started: true }) }, t('sudoku.start')),
          h('div', { style: { fontSize: 13, maxWidth: 280 } }, t('sudoku.rules', { seconds: PENALTY })))),
      won ? h('div', { role: 'status', style: { fontSize: 14, fontWeight: 600, color: 'var(--color-success)', textAlign: 'center' } }, t('sudoku.won', { time: clock(total) }))
        : state.started ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } }, pad,
          h('div', { style: { display: 'flex', gap: 8, justifyContent: 'center' } },
            h(Button, { variant: noting ? 'default' : 'ghost', size: 'sm', 'aria-pressed': noting, onClick: () => setNoting(!noting) }, t('sudoku.notes')),
            h(Button, { variant: 'ghost', size: 'sm', onClick: erase }, t('sudoku.erase')))) : null,
      ranks ? h(Ranks, { ranks, t }) : null));
}

function Ranks({ ranks, t }) {
  const [tab, setTab] = useState('day');
  const medal = ['🥇', '🥈', '🥉'];
  const rows = (tab === 'day' ? ranks.ranking : ranks.overall) ?? [];
  const tabButton = (id) => h('button', { type: 'button', role: 'tab', 'aria-selected': tab === id, 'data-tab': id, onClick: () => setTab(id),
    style: { flex: 1, padding: '7px 0', borderRadius: 8, border: 0, font: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer',
      background: tab === id ? primary(12) : 'transparent', color: tab === id ? 'var(--color-primary)' : muted } }, t(`sudoku.tab.${id}`));
  return h('section', { 'data-testid': 'sudoku-ranking', style: { display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 10, borderTop: '1px solid var(--color-border)' } },
    h('div', { role: 'tablist', style: { display: 'flex', gap: 4 } }, tabButton('day'), tabButton('overall')),
    rows.length === 0 ? h('div', { style: { fontSize: 13, color: muted, textAlign: 'center', padding: 8 } }, t('sudoku.empty'))
      : h('ol', { style: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 } },
        rows.map((r, i) => h('li', { key: `${tab}-${r.name}-${i}`, 'data-you': r.you || undefined,
          style: { display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 13.5, padding: '6px 8px', borderRadius: 8, fontWeight: r.you ? 600 : 400, background: r.you ? primary(12) : 'transparent' } },
        h('span', { style: { width: 24, textAlign: 'center' } }, medal[i] || String(i + 1)),
        h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, r.name),
        tab === 'day' ? h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, clock(r.seconds))
          : h('span', { style: { fontSize: 12.5, fontVariantNumeric: 'tabular-nums', color: muted, whiteSpace: 'nowrap' } },
            t('sudoku.overall.row', { wins: r.wins, podiums: r.podiums, played: r.played, best: clock(r.best) }))))));
}
