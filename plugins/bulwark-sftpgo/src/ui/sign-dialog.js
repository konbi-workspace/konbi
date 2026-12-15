// "My signature" (SPEC F45): the one kept from last time, or a new one drawn with the finger,
// mouse or pen, or taken from a picture (paper turns clear). Resolves to {png, ratio}; Drive
// keeps it for next time (one per person, in the webmail's plugin storage).

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Button, DialogButtons, Segmented, Stack, Text } from '@plugin-host/ui';
import { SIGNATURE_KEY, clearPaper, inkBox, validSignature } from '../lib/sign.js';

const PAD_HEIGHT = 180;                                // CSS pixels
const INK = '#1f2937';
const MAX_SIDE = 900;                                  // pixels of the kept picture

/** The canvas's drawing, cut to the ink, as {png, ratio}; null when empty. */
function cut(canvas, pad = 6) {
  const ctx = canvas.getContext('2d');
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const box = inkBox(canvas.width, canvas.height, (x, y) => data[(y * canvas.width + x) * 4 + 3], pad);
  if (!box) return null;
  const k = Math.min(1, MAX_SIDE / Math.max(box.w, box.h));
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(box.w * k)); out.height = Math.max(1, Math.round(box.h * k));
  out.getContext('2d').drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, out.width, out.height);
  return { png: out.toDataURL('image/png'), ratio: box.w / box.h };
}

function Pad({ t, onInk, clearRef }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(canvas.clientWidth * scale); canvas.height = Math.round(PAD_HEIGHT * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;                          // no canvas (tests)
    ctx.scale(scale, scale);
    Object.assign(ctx, { lineWidth: 2.6, lineCap: 'round', lineJoin: 'round', strokeStyle: INK, fillStyle: INK });
    let last = null, mid = null;
    const at = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const down = (e) => {
      e.preventDefault(); canvas.setPointerCapture(e.pointerId);
      last = at(e); mid = last;
      ctx.beginPath(); ctx.arc(last.x, last.y, ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill();
    };
    const move = (e) => {
      if (!last) return;
      const p = at(e);
      const m = { x: (last.x + p.x) / 2, y: (last.y + p.y) / 2 };
      ctx.beginPath(); ctx.moveTo(mid.x, mid.y); ctx.quadraticCurveTo(last.x, last.y, m.x, m.y); ctx.stroke();
      last = p; mid = m;
    };
    const up = () => { if (last) { last = null; onInk(true); } };
    canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    clearRef.current = { clear: () => { ctx.clearRect(0, 0, canvas.width, canvas.height); onInk(false); }, cut: () => cut(canvas) };
    return () => {
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up);
    };
  }, []);
  return h('div', { style: { position: 'relative' } },
    h('canvas', { ref, 'aria-label': t('sign.pad'), 'data-testid': 'drive-sign-pad',
      style: { display: 'block', width: '100%', height: PAD_HEIGHT, touchAction: 'none', cursor: 'crosshair', borderRadius: 8,
        background: '#fff', border: '1px solid var(--color-border)' } }),
    // The line to sign on, as on paper.
    h('div', { 'aria-hidden': 'true', style: { position: 'absolute', left: 24, right: 24, bottom: 40, borderTop: '1px dashed #cbd5e1', pointerEvents: 'none' } }));
}

/** A picture of a signature on paper: its ink, on a clear background. */
async function fromPicture(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * k); canvas.height = Math.round(bmp.height * k);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height); bmp.close?.();
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  clearPaper(img.data);
  ctx.putImageData(img, 0, 0);
  return cut(canvas, 4);
}

const preview = (s) => h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'center', height: PAD_HEIGHT, borderRadius: 8, background: '#fff', border: '1px solid var(--color-border)', padding: 16 } },
  h('img', { src: s.png, alt: '', 'data-testid': 'drive-sign-kept', style: { maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' } }));

export function SignDialog({ api, onResult }) {
  const t = api.i18n.t;
  const [kept, setKept] = useState(undefined);         // undefined: still looking
  const [mode, setMode] = useState('kept');             // kept | draw | picture
  const [inked, setInked] = useState(false);
  const [picture, setPicture] = useState(null);
  const [note, setNote] = useState(null);
  const pad = useRef(null);
  const picker = useRef(null);

  useEffect(() => {
    let live = true;
    Promise.resolve(api.storage?.get(SIGNATURE_KEY)).catch(() => null).then((s) => {
      if (!live) return;
      const ok = validSignature(s);
      setKept(ok); setMode(ok ? 'kept' : 'draw');
    });
    return () => { live = false; };
  }, []);

  const pick = async (file) => {
    if (!file) return;
    setNote(null);
    try {
      const s = await fromPicture(file);
      if (s) setPicture(s); else setNote(t('sign.noInk'));
    } catch { setNote(t('sign.badPicture')); }
  };

  const done = () => {
    const s = mode === 'kept' ? kept : mode === 'picture' ? picture : pad.current?.cut();
    const ok = validSignature(s);
    if (!ok) { setNote(t(mode === 'picture' ? 'sign.choosePicture' : 'sign.empty')); return; }
    if (mode !== 'kept') Promise.resolve(api.storage?.set(SIGNATURE_KEY, ok)).catch(() => {});
    onResult(ok);
  };
  const ready = mode === 'kept' ? !!kept : mode === 'picture' ? !!picture : inked;

  if (kept === undefined) return null;
  return h(Stack, { gap: 3 },
    h(Segmented, { value: mode, label: t('sign.how'), onChange: (v) => { setMode(v); setNote(null); setInked(false); },
      options: [...(kept ? [{ value: 'kept', label: t('sign.mine') }] : []), { value: 'draw', label: t('sign.draw') }, { value: 'picture', label: t('sign.picture') }] }),
    mode === 'kept' ? preview(kept) : null,
    mode === 'draw' ? h(Stack, { gap: 2 },
      h(Pad, { t, onInk: setInked, clearRef: pad }),
      h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
        h(Text, { tone: 'muted', size: 'sm' }, t('sign.drawHint')),
        h(Button, { variant: 'ghost', size: 'sm', icon: 'eraser', disabled: !inked, onClick: () => pad.current?.clear() }, t('sign.clear')))) : null,
    mode === 'picture' ? h(Stack, { gap: 2 },
      picture ? preview(picture) : null,
      h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 } },
        h(Text, { tone: 'muted', size: 'sm' }, t('sign.pictureHint')),
        h(Button, { variant: 'secondary', size: 'sm', icon: 'photo', onClick: () => picker.current?.click() }, t(picture ? 'sign.otherPicture' : 'sign.choose'))),
      h('input', { ref: picker, type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, 'data-testid': 'drive-sign-file',
        onChange: (e) => { const f = e.target.files?.[0]; e.target.value = ''; void pick(f); } })) : null,
    h(Text, { tone: 'muted', size: 'sm' }, t('sign.about')),
    note ? h(Alert, { tone: 'warning', icon: 'alert-triangle' }, note) : null,
    h(DialogButtons, {
      buttons: [
        { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
        { id: 'next', label: t('sign.place'), variant: 'primary', disabled: !ready },
      ],
      onClick: (id) => (id === 'cancel' ? onResult(null) : done()),
    }));
}
