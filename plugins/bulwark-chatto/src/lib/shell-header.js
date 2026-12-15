// One header on a phone (konbi88): the webmail's header over the page takes the view's
// title, its buttons and its menus, and the view draws no bar of its own. A view calls
// useShellHeader; the page's root passes on the presses with useShellEvents. The same file
// in each konbi plugin.

import { createElement as h, Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getApi } from './host.js';

const stack = [];                                       // the views on screen; the last one mounted speaks
const extras = [];                                      // buttons of pieces inside a header that asked for them
const listeners = new Set();
let merged = false;
let sent = 'null';
let due = false;

/** A bar's elements as what the header can show: buttons, menu entries, and the rest. */
export function collect(nodes, out = { buttons: [], items: [], rest: [] }) {
  for (const node of [nodes].flat(Infinity)) {
    if (!node) continue;
    const props = node.props ?? {};
    if (node.type === Fragment) collect(props.children, out);
    else if (Array.isArray(props.items)) out.items.push(...props.items.filter((item) => !item.disabled).map((item, i) => ({ ...item, separated: item.separated || (i === 0 && out.items.length > 0) })));
    else if (typeof props.icon === 'string' && props.label && props.onClick) { if (!props.disabled) out.buttons.push({ icon: props.icon, label: props.label, onSelect: () => props.onClick() }); }
    else out.rest.push(node);
  }
  return out;
}

/** The first two buttons stay buttons; the others go to the menu, before its entries. */
function actionsOf(spec) {
  const found = collect([spec.children, spec.extras ? extras.map((e) => e.current) : null]);
  const items = [...found.buttons.slice(2), ...found.items, ...(spec.items ?? [])];
  const named = (list, prefix) => list.map((item, i) => ({ ...item, id: `${prefix}${i}` }));
  return { buttons: named(found.buttons.slice(0, 2), 'b'), items: named(items, 'i'), rest: found.rest };
}

const plain = ({ id, label, icon, danger, separated }) => ({ id, label: String(label), icon: icon ?? '', danger: !!danger, separated: !!separated });

const top = () => [...stack].reverse().find((entry) => entry.spec.current)?.spec.current ?? null;

// Told once the screen has settled: a view leaving and the next arriving make one message.
function publish() {
  if (due) return;
  due = true;
  queueMicrotask(() => {
    due = false;
    let api = null;
    try { api = getApi(); } catch { return; }           // outside the webmail (a view shown alone in a test)
    const spec = top();
    let value = null;
    if (spec) {
      const { buttons, items } = actionsOf(spec);
      value = { title: String(spec.title ?? ''), note: spec.note ? String(spec.note) : '', lead: spec.lead ?? 'none', scroll: !!spec.scroll, buttons: buttons.map(plain), items: items.map(plain) };
    }
    const json = JSON.stringify(value);
    if (json === sent) return;
    sent = json;
    void Promise.resolve(api?.ui.setPhoneHeader?.(value)).then((yes) => {
      if (!value || merged === (yes === true)) return;
      merged = yes === true;
      for (const l of listeners) l();
    }, () => {});
  });
}

/**
 * `spec`, or null on a wide screen: {title, note?, lead?: 'menu' | 'back', onMenu?, onBack?,
 * scroll?, children? (the bar's buttons and menus), items?}. Answers {merged, rest}: once
 * merged, only `rest` (what the header cannot hold) is left to draw.
 */
export function useShellHeader(spec) {
  const [, again] = useState(0);
  const latest = useRef(spec);
  latest.current = spec;
  useLayoutEffect(() => {
    const entry = { spec: latest };
    const listener = () => again((n) => n + 1);
    stack.push(entry); listeners.add(listener);
    return () => { stack.splice(stack.indexOf(entry), 1); listeners.delete(listener); publish(); };
  }, []);
  useEffect(publish);
  return { merged: !!spec && merged, rest: spec ? collect(spec.children).rest : [] };
}

/** A piece inside a header (one with `extras: true`) adds its buttons and menus. True once
 *  the webmail's header shows them. */
export function useShellExtras(children) {
  const [, again] = useState(0);
  const latest = useRef(children);
  latest.current = children;
  useLayoutEffect(() => {
    const listener = () => again((n) => n + 1);
    extras.push(latest); listeners.add(listener);
    return () => { extras.splice(extras.indexOf(latest), 1); listeners.delete(listener); publish(); };
  }, []);
  useEffect(publish);
  return merged && !!top()?.extras;
}

// Turned from a phone to a wider screen (or back): the webmail is asked again.
if (typeof window !== 'undefined') window.matchMedia?.('(max-width: 767px)')?.addEventListener?.('change', () => { sent = ''; publish(); });

/** True once the webmail's header speaks for the page (a ☰ of one's own is then left out). */
export function useShellMerged() {
  const [, again] = useState(0);
  useEffect(() => { const listener = () => again((n) => n + 1); listeners.add(listener); return () => { listeners.delete(listener); }; }, []);
  return merged;
}

/**
 * A view's own bar, `bar` with its `children`. On a phone (`on`), the webmail's header takes
 * its place: `title`, `lead`, and the buttons and menus among `actions`; what of `actions`
 * the header cannot hold (a search box, a row of tabs) stays in a slim row.
 */
export function ShellBar({ on = true, title, note, lead, onMenu, onBack, scroll, extras: takesExtras, actions, bar, barProps = null, keepStyle, children }) {
  const shell = useShellHeader(on ? { title, note, lead, onMenu, onBack, scroll, extras: takesExtras, children: actions } : null);
  if (!shell.merged) return h(bar, barProps, children);
  return shell.rest.length ? h('div', { style: keepStyle ?? { display: 'flex', flex: 'none', alignItems: 'center', justifyContent: 'flex-end', gap: 8, padding: '8px 12px', borderBottom: '1px solid var(--color-border)' } }, shell.rest) : null;
}

/** The page's root: the webmail counts the presses in these two props. */
export function useShellEvents(press, menuTick) {
  const seen = useRef({ n: press?.n ?? 0, menu: menuTick ?? 0 });
  useEffect(() => {
    const n = press?.n ?? 0, menu = menuTick ?? 0;
    const spec = top();
    if (spec && menu > 0 && menu !== seen.current.menu) spec.onMenu?.();
    if (spec && n > 0 && n !== seen.current.n) {
      if (press.id === 'back') spec.onBack?.();
      else { const { buttons, items } = actionsOf(spec); [...buttons, ...items].find((item) => item.id === press.id)?.onSelect?.(); }
    }
    seen.current = { n, menu };
  }, [press?.n, menuTick]);
}

/** For tests: as before the first view. */
export function resetShellHeader() { stack.length = 0; extras.length = 0; listeners.clear(); merged = false; sent = 'null'; due = false; }
