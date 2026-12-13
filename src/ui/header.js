// The header of each Photos view.
import { createElement as h, useEffect, useState } from 'react';
import { Text } from '@plugin-host/ui';

/** On a phone, asks the webmail to show the title and the menu button in its own header
 *  (konbi85 and later); true once it does, and this one then keeps only its buttons. */
function useShellHeader(api, title, note, narrow) {
  const [merged, setMerged] = useState(false);
  useEffect(() => {
    let live = true;
    void Promise.resolve(api.ui.setPhoneHeader?.(narrow ? { title: String(title), note: note || '' } : null))
      .then((shown) => { if (live) setMerged(shown === true); }, () => {});
    return () => { live = false; };
  }, [title, note, narrow]);
  return merged;
}

/** The header of a view: title, a count, buttons; the menu button on phones. */
export function Header({ api, title, sub, narrow, openMenu, children }) {
  const merged = useShellHeader(api, title, sub, narrow);
  if (merged && narrow) {
    const buttons = [children].flat(Infinity).filter(Boolean);
    return buttons.length ? h('div', { style: { display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, padding: '8px 16px', borderBottom: '1px solid var(--color-border)', flex: 'none' } }, buttons) : null;
  }
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 56, padding: '0 16px', borderBottom: '1px solid var(--color-border)', flex: 'none', flexWrap: 'wrap' } },
    narrow ? h('button', { type: 'button', onClick: openMenu, 'aria-label': api.i18n.t('nav.menu'), style: { border: 0, background: 'none', fontSize: 20, cursor: 'pointer', color: 'inherit' } }, '☰') : null,
    h('h1', { style: { font: 'inherit', fontWeight: 600, fontSize: 16, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '50%' }, 'data-testid': 'view-title' }, title),
    sub ? h(Text, { tone: 'muted', size: 'sm' }, sub) : null,
    h('div', { style: { flex: 1 } }),
    children);
}

