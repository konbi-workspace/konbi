import { createElement as h, useEffect, useRef, useState } from 'react';

export const muted = { fontSize: 12, color: 'var(--color-muted-foreground)' };
export const line = '1px solid var(--color-border)';
export const plain = { background: 'none', border: 0, padding: 0, font: 'inherit', textAlign: 'start', cursor: 'pointer' };
export const HEADER = {
  display: 'flex', alignItems: 'center', gap: 8, height: 56, flex: 'none', boxSizing: 'border-box',
  padding: '0 12px 0 14px', borderBottom: '1px solid var(--color-border)', fontWeight: 600, fontSize: 15,
};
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
    // Stays in sight wherever the list is scrolled: what was clicked may be far down.
    style: { fontSize: 13, padding: '6px 12px', borderRadius: 8, border: line, background: 'var(--color-muted)', position: 'sticky', top: 0, zIndex: 5 },
  }, `${busy ? '⏳' : notice.failed ? '⚠' : '✓'} ${notice.text}${busy ? ` ${notice.more}` : ''}`);
}

/** A picture the server keeps, shown once it has come. `later`: asked for only when its place
 * comes near the view, for a list that can be long. */
export function Picture({ client, id, style, later = false }) {
  const [url, setUrl] = useState(null);
  const [near, setNear] = useState(!later || typeof IntersectionObserver === 'undefined');
  const place = useRef(null);
  useEffect(() => {
    if (near) return undefined;
    const watch = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) setNear(true); }, { rootMargin: '400px' });
    watch.observe(place.current);
    return () => watch.disconnect();
  }, [near]);
  useEffect(() => {
    if (!near) return undefined;
    let live = true;
    void client.picture(id).then((u) => { if (live) setUrl(u); });
    return () => { live = false; };
  }, [client, id, near]);
  if (url) return h('img', { src: url, alt: '', style });
  return later ? h('span', { ref: place, style: { ...style, background: 'var(--color-muted)' } }) : null;
}
