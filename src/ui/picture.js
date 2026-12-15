// A picture from a public image server, fetched by the webmail and shown from memory: the page's
// own security policy takes no image from elsewhere. Nothing is shown while it loads or when it fails.
import { createElement as h, useEffect, useState } from 'react';
import { getApi } from '../lib/host.js';

const made = new Map();                      // address -> promise of a blob: address (or null)
let running = 0; const waiting = [];
const next = () => { while (running < 4 && waiting.length) { const go = waiting.shift(); running += 1; go().finally(() => { running -= 1; next(); }); } };

export const ALLOWED = /^https:\/\/(cdn\.openagenda\.com|image\.tmdb\.org)\//;

export function pictureUrl(url) {
  if (!ALLOWED.test(url || '')) return Promise.resolve(null);
  if (!made.has(url)) {
    made.set(url, new Promise((done) => {
      waiting.push(async () => {
        try {
          const res = await getApi().http.fetch(url);
          const type = String(res.headers?.['content-type'] || '');
          done(res.ok && /^image\/(jpeg|png|webp)/.test(type) ? URL.createObjectURL(new Blob([res.bodyBytes], { type: type.split(';')[0] })) : null);
        } catch { done(null); }
      });
      next();
    }));
  }
  return made.get(url);
}

export function Picture({ url, height = 130, colour, icon }) {
  const [src, setSrc] = useState(null);
  useEffect(() => { let live = true; void pictureUrl(url).then((s) => { if (live) setSrc(s); }); return () => { live = false; }; }, [url]);
  if (!src) {
    // No picture (or not loaded): a banner in the kind's colour, when the card asks for one.
    return icon ? h('div', { 'aria-hidden': true, style: { height, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 44, background: `linear-gradient(135deg, color-mix(in srgb, ${colour} 35%, transparent), color-mix(in srgb, ${colour} 10%, transparent))` } }, icon) : null;
  }
  return h('img', { src, alt: '', loading: 'lazy', style: { width: '100%', height, objectFit: 'cover', borderRadius: 8, display: 'block' } });
}
