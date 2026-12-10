import { createElement as h } from 'react';

export const muted = { fontSize: 12, color: 'var(--color-muted-foreground)' };
export const line = '1px solid var(--color-border)';
export const plain = { background: 'none', border: 0, padding: 0, font: 'inherit', textAlign: 'start', cursor: 'pointer' };
export const heading = { fontSize: 13, fontWeight: 600, margin: '16px 0 4px', borderBottom: '2px solid var(--color-border)', paddingBottom: 4 };

/** A link to an article or a site. The frame can't open tabs itself: the app does. */
export function Out({ api, url, children, style }) {
  return h('button', {
    type: 'button', title: url, style: { ...plain, color: 'var(--color-foreground)', ...style },
    onClick: () => { if (/^https?:\/\//i.test(url)) void api.ui.openExternalUrl(url); },
  }, children);
}

export function Notice({ notice }) {
  if (!notice) return null;
  const busy = notice.busy;
  return h('div', {
    role: 'status', 'data-testid': 'notice',
    style: { fontSize: 13, padding: '6px 12px', borderRadius: 8, border: line, background: 'var(--color-muted)' },
  }, `${busy ? '⏳' : notice.failed ? '⚠' : '✓'} ${notice.text}${busy ? ` ${notice.more}` : ''}`);
}
