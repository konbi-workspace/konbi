// A conversation's scrolling: it opens at the newest message (or at the "New" rule),
// stays there while messages arrive, keeps its place when older ones are added above, and
// offers the way back to the present.
import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Loading } from '@plugin-host/ui';
import { tr } from '../lib/i18n.js';

const BOTTOM = 40;                                        // this close counts as "at the newest"
const OLDER = 300;                                        // this close to the top reads older ones
const HOLD_MS = 2000;                                     // a shown message stays in view this long

/**
 *   first, last   keys of the first and last row
 *   mine          the last row is the viewer's own message on its way: show it
 *   hasOlder, loadingOlder, onOlder
 *   fromTop       a short conversation starts at the top (threads), not the bottom
 *   historical    the window doesn't reach the newest message; onPresent() brings it
 *   target        { id, n }: show that message, once for each n
 *   onBottom(is)  whether the newest message is in view
 */
export function Scroller({ first, last, mine, hasOlder, loadingOlder, onOlder, historical, onPresent, target, onBottom, fromTop, children }) {
  const box = useRef(null);
  const content = useRef(null);
  const stick = useRef(true);
  const lastTop = useRef(0);
  const before = useRef({ first: null, last: null, height: 0 });
  const rule = useRef(false);
  const [away, setAway] = useState(false);

  const place = (atBottom) => {
    stick.current = atBottom;
    setAway(!atBottom);
    onBottom?.(atBottom);
  };
  const toBottom = () => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; };
  const measure = () => {
    const el = box.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < BOTTOM;
    const up = el.scrollTop < lastTop.current - 1;
    lastTop.current = el.scrollTop;
    // Content can grow between a scroll and its event: only going up leaves the newest.
    if (!atBottom && stick.current && !up) toBottom();
    else if (atBottom !== stick.current) place(atBottom);
    if (el.scrollTop < OLDER && hasOlder && !loadingOlder) onOlder?.();
  };

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const was = before.current;
    if (mine && last !== was.last) place(true);
    if (stick.current) toBottom();
    else if (first !== was.first) el.scrollTop += el.scrollHeight - was.height;
    // The "New" rule arrives after opening: go to it once, unless the reader has moved.
    const marker = !rule.current && stick.current ? el.querySelector('[data-new]') : null;
    if (marker) {
      rule.current = true;
      const top = marker.offsetTop - 40;
      if (top < el.scrollHeight - el.clientHeight - BOTTOM) { el.scrollTop = Math.max(0, top); place(false); }
    }
    before.current = { first, last, height: el.scrollHeight };
  });

  // A message asked for, as soon as it is in the window. After the placing above, which
  // would otherwise take the view back to the newest.
  const shown = useRef(null);
  // What arrives just after (the "New" rule, a picture) must not push it away: it is
  // held until then, or until the reader moves.
  const held = useRef(null);
  const hold = () => {
    const wanted = held.current;
    if (!wanted || Date.now() > wanted.until) return;
    const el = box.current?.querySelector(`[data-message="${wanted.id}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    lastTop.current = box.current.scrollTop;
  };
  const release = () => { held.current = null; };
  useLayoutEffect(() => {
    if (!target || shown.current === target.n) { hold(); return; }
    const el = box.current?.querySelector(`[data-message="${target.id}"]`);
    if (!el) return;
    shown.current = target.n;
    place(false);
    held.current = { id: target.id, until: Date.now() + HOLD_MS };
    hold();
  });

  // Pictures and diagrams change heights after the fact.
  useEffect(() => {
    if (!window.ResizeObserver || !content.current) return undefined;
    const observer = new window.ResizeObserver(() => { if (stick.current) toBottom(); else hold(); before.current.height = box.current?.scrollHeight ?? 0; });
    observer.observe(content.current);
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  // A window that doesn't fill the page can't be scrolled to its top. Once for each
  // oldest row, so a read that fails isn't repeated for ever.
  const filled = useRef(null);
  useEffect(() => {
    const el = box.current;
    if (!el || !hasOlder || loadingOlder || filled.current === first || el.scrollHeight > el.clientHeight + OLDER) return;
    filled.current = first;
    onOlder?.();
  }, [first, hasOlder, loadingOlder]);

  const present = async () => {
    release();
    if (historical) await onPresent?.();
    place(true);
    requestAnimationFrame(toBottom);
  };

  return h('div', { style: { position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
    h('div', { ref: box, 'data-testid': 'timeline', role: 'log', 'aria-label': tr('Messages'), onScroll: measure, onWheel: release, onTouchStart: release, onPointerDown: release, style: { flex: 1, overflowY: 'auto', overflowAnchor: 'none', display: 'flex', flexDirection: 'column' } },
      fromTop ? null : h('div', { style: { flex: '1 0 0' } }),
      h('div', { ref: content, style: { position: 'relative', flex: 'none', padding: '8px 0 4px' } },
        loadingOlder ? h(Loading, { label: tr('Reading older messages') }) : null,
        children)),
    away || historical ? h('div', { style: { position: 'absolute', bottom: 8, insetInlineStart: 0, insetInlineEnd: 0, display: 'flex', justifyContent: 'center', pointerEvents: 'none' } },
      h(Button, { size: 'sm', variant: 'secondary', icon: 'arrow-down', onClick: present, style: { pointerEvents: 'auto', background: 'var(--color-background)', boxShadow: '0 2px 8px rgb(0 0 0 / 0.15)' } }, tr('Jump to present'))) : null);
}
