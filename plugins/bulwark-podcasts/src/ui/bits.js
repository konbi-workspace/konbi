import { createElement as h, useEffect, useState } from 'react';
import { playerState, subscribe } from '../lib/player.js';

export const line = '1px solid var(--color-border)';
export const muted = { fontSize: 12, color: 'var(--color-muted-foreground)' };
export const plain = { background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', textAlign: 'start', cursor: 'pointer' };
export const HEADER = { display: 'flex', alignItems: 'center', gap: 8, height: 56, flex: 'none', boxSizing: 'border-box', padding: '0 12px 0 14px', borderBottom: line, fontWeight: 600, fontSize: 15 };
const TINTS = ['--color-chart-1', '--color-chart-2', '--color-chart-3', '--color-chart-4', '--color-chart-5'];

export function usePlayer() {
  const [, again] = useState(0);
  useEffect(() => subscribe(() => again((n) => n + 1)), []);
  return playerState();
}

/** A show's picture; its initials while there is none. */
export function Cover({ client, id, name = '', size = 60, listed = false }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true;
    if (id) void client.cover(id, listed).then((u) => { if (live) setUrl(u); });
    return () => { live = false; };
  }, [client, id, listed]);
  const box = { width: size, height: size, borderRadius: 8, flex: 'none' };
  if (url) return h('img', { src: url, alt: '', style: { ...box, objectFit: 'cover' } });
  const tint = TINTS[[...name].reduce((n, c) => n + c.codePointAt(0), 0) % TINTS.length];
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 3).map((w) => [...w][0]).join('').toUpperCase();
  return h('span', { 'aria-hidden': true, style: { ...box, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: Math.round(size * 0.28), color: 'var(--color-background)', background: `var(${tint})` } }, letters);
}

// The webmail's icon set has no pause nor skips: drawn here.
const PATHS = {
  check: 'M5 12l5 5 9-10', again: 'M5 12a7 7 0 1 0 2-5M5 4v4h4',
  play: 'M7 4v16l13-8z', pause: 'M8 5v14M16 5v14',
  back: 'M9 4L5 8l4 4M5 8h9a5 5 0 0 1 0 10h-2', forward: 'M15 4l4 4-4 4M19 8h-9a5 5 0 0 0 0 10h2',
};
export function Round({ icon, label, onClick, size = 44, main = false, text }) {
  return h('button', { type: 'button', 'aria-label': label, title: label, onClick,
    style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 2, width: size, height: size, flex: 'none', borderRadius: '50%', border: 0, cursor: 'pointer',
      color: main ? 'var(--color-primary-foreground)' : 'var(--color-primary)', background: main ? 'var(--color-primary)' : 'color-mix(in srgb, var(--color-primary) 12%, transparent)' } },
  h('svg', { width: size * 0.45, height: size * 0.45, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: PATHS[icon] })),
  text ? h('span', { style: { fontSize: 10, fontWeight: 700 } }, text) : null);
}

export const clock = (s) => {
  const n = Math.max(0, Math.floor(s || 0));
  const two = (v) => String(v).padStart(2, '0');
  return n >= 3600 ? `${Math.floor(n / 3600)}:${two(Math.floor((n % 3600) / 60))}:${two(n % 60)}` : `${Math.floor(n / 60)}:${two(n % 60)}`;
};
