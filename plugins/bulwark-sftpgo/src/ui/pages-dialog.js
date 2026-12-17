// Extract (F49) and rotate (F50) pages: the PDF's pages as thumbnails (the konbi page picker,
// in a frame). Extract also takes the choice written ("1-3, 5"); rotate turns the pages touched,
// or all when none is. The new file goes beside the PDF.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Button, DialogButtons, Field, Input, Loading, Stack, Text } from '@plugin-host/ui';
import { DEFAULT_DRAW_URL, editorOrigin } from '../lib/documents.js';
import { extractPages, openPdf, parsePages, rotatePages, writePages } from '../lib/pages.js';
import { baseName, parentPath } from '../lib/paths.js';
import { planUpload } from '../lib/save.js';
import { signedName } from '../lib/sign.js';

export function PagesDialog({ api, client, onResult, path, size, drawUrl, mode = 'extract' }) {
  const t = api.i18n.t;
  const frame = useRef(null);
  const file = useRef(null);                             // {bytes, doc}
  const [count, setCount] = useState(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rotating = mode === 'rotate';
  const [picked, setPicked] = useState([]);              // rotate: the pages touched
  const [turns, setTurns] = useState([]);                // rotate: degrees per page
  const turned = turns.some(Boolean);
  const turn = (by) => {
    const next = Array.from({ length: count }, (_, i) => (!picked.length || picked.includes(i + 1) ? ((turns[i] || 0) + by + 360) % 360 : turns[i] || 0));
    setTurns(next); post({ type: 'turn', turns: next });
  };
  const origin = editorOrigin(drawUrl, DEFAULT_DRAW_URL);
  const post = (m, transfer) => frame.current?.contentWindow?.postMessage({ konbipdf: 1, ...m }, '*', transfer || []);
  const pages = count ? parsePages(text, count) : null;

  // The frame may be ready before the file is here, or after: whichever comes last loads it.
  const ready = useRef(false);
  const load = () => {
    if (!ready.current || !file.current) return;
    const b = file.current.bytes;
    const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    const style = getComputedStyle(document.documentElement);
    post({ type: 'load', id: 1, bytes: buf, background: style.getPropertyValue('--color-muted').trim(), color: style.getPropertyValue('--color-primary').trim() }, [buf]);
  };

  useEffect(() => {
    let live = true;
    const onMessage = (e) => {
      if (!e.source || e.source !== frame.current?.contentWindow || e.data?.konbipdf !== 1) return;
      if (e.data.type === 'ready') { ready.current = true; load(); }
      else if (e.data.type === 'picked') { setText(writePages(e.data.pages)); setPicked(e.data.pages); setError(''); }
    };
    window.addEventListener('message', onMessage);
    (async () => {
      try {
        const bytes = await client.download({ path, name: baseName(path), size });
        const doc = await openPdf(bytes);
        if (!live) return;
        file.current = { bytes, doc };
        setCount(doc.getPageCount());
        load();
      } catch (err) { if (live) setError(t(`pages.error.${err?.reason === 'locked' ? 'locked' : 'damaged'}`)); }
    })();
    return () => { live = false; window.removeEventListener('message', onMessage); };
  }, [path]);

  const type = (value) => {
    setText(value); setError('');
    post({ type: 'select', pages: parsePages(value, count) || [] });
  };
  const go = async () => {
    setBusy(true); setError('');
    try {
      // A fresh copy to turn, so that a second try doesn't turn twice.
      const out = rotating ? await rotatePages(await openPdf(file.current.bytes), turns) : await extractPages(file.current.doc, pages);
      const dest = await planUpload(client, parentPath(path), signedName(baseName(path), t(rotating ? 'rotate.word' : 'pages.word')));
      await client.upload(dest, out);
      onResult({ path: dest });
    } catch (err) { setError(err?.message || String(err)); setBusy(false); }
  };

  return h(Stack, { gap: 3 },
    !count && !error ? h(Loading, { label: t('pages.reading') }) : null,
    h('iframe', { ref: frame, src: `${origin}/pick.html`, title: t(rotating ? 'rotate.which' : 'pages.which'), 'data-testid': 'pdf-pick',
      style: { width: '100%', height: 360, border: '1px solid var(--color-border)', borderRadius: 8, display: count ? 'block' : 'none' } }),
    count && rotating ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
      h(Button, { variant: 'secondary', size: 'sm', icon: 'rotate', 'data-testid': 'rotate-left', onClick: () => turn(-90) }, t('rotate.left')),
      h(Button, { variant: 'secondary', size: 'sm', icon: 'rotate-clockwise', 'data-testid': 'rotate-right', onClick: () => turn(90) }, t('rotate.right')),
      h(Text, { tone: 'muted', size: 'sm' }, t('rotate.which'))) : null,
    count && !rotating ? h(Field, { label: t('pages.which') }, h(Input, { value: text, placeholder: '1-3, 5', 'data-testid': 'pdf-pick-text', onChange: (e) => type(e.target.value) })) : null,
    !rotating && text && count && !pages ? h(Alert, { tone: 'warning' }, t('pages.bad', { count })) : null,
    error ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, error) : null,
    h(DialogButtons, {
      buttons: [
        { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
        { id: 'run', label: t(rotating ? 'rotate.go' : 'pages.go'), variant: 'primary', busy, disabled: busy || !(rotating ? turned : pages) },
      ],
      onClick: (id) => { if (id === 'cancel') onResult(null); else if ((rotating ? turned : pages) && !busy) void go(); },
    }));
}
