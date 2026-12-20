// The photo editor: turn, mirror, crop by dragging, brightness, contrast, saturation, a
// smaller size. It only makes a copy's bytes: where they go is the plugin's business
// (`onSave`). The work on the picture is in photo.js.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Button, Input, Loading, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { UNEDITED, WHOLE, dragCrop, isEdited, mirror, openPhoto, orientedSize, outputPlan, paint, renderPhoto, rotate } from './photo.js';
import { photoText } from './locales.js';

const NARROW = 460;                                     // px: under it, the toolbar can't hold everything
const PREVIEW = 1400;                                   // px, the longest side drawn on screen
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const CURSOR = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };
const KEYS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/**
 * `name`, `bytes`: the picture's file.
 * `onSave(out)`: keeps the edited copy ({bytes, type, width, height}); may throw.
 * `onSaved(result)`: after it, with what onSave returned; default: onClose.
 * `onClose()`: left without saving.
 * `askToLeave()`: resolves true to give up the changes; default: the host's confirm dialog.
 * `holdUnsaved({dirty, ask})`: for a plugin that guards its own navigation; returns release.
 * `errorText(error)`: words for an error of onSave.
 * `tool`: 'crop', 'rotate' or 'flip' when the editor was opened for that: its buttons stand
 *   out (the crop box takes the keyboard) and a line says what to do.
 * `closeOnEscape`: off where the plugin already handles Escape around the editor.
 */
export function PhotoEditor({ api, name, bytes, onSave, onSaved, onClose, askToLeave, holdUnsaved, errorText, tool: chosen = null, closeOnEscape = false }) {
  const t = photoText(api);
  const [bitmap, setBitmap] = useState(null);
  const [edit, setEdit] = useState(UNEDITED);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [stage, setStage] = useState(null);
  const canvas = useRef(null);
  const drag = useRef(null);
  const box = useRef(null);
  const done = useRef(false);                           // saved or given up: nothing to lose
  const dirty = useRef(false);
  dirty.current = !done.current && isEdited(edit);

  useEffect(() => {
    let live = true, opened = null;
    openPhoto(bytes).then((b) => { if (live) { opened = b; setBitmap(b); } else b.close?.(); }, (err) => { if (live) setError(err); });
    return () => { live = false; opened?.close?.(); };
  }, []);
  const ask = askToLeave ?? (() => api.ui.confirm({ title: t('photo.leaveTitle', { name }), message: t('photo.leaveText'), confirmLabel: t('photo.leave'), cancelLabel: t('photo.cancel'), danger: true }));
  useEffect(() => holdUnsaved?.({ dirty: () => dirty.current, ask }), []);
  useEffect(() => {
    if (!stage) return undefined;
    const measure = () => setRoom({ w: stage.clientWidth, h: stage.clientHeight });
    measure();
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    watch?.observe(stage);
    return () => watch?.disconnect();
  }, [stage]);

  // The whole turned picture is shown, with the part kept marked on it.
  const source = bitmap ? orientedSize(edit, bitmap) : null;
  useEffect(() => {
    if (!bitmap || !canvas.current) return undefined;
    const frame = requestAnimationFrame(() => {
      const o = orientedSize(edit, bitmap);
      const f = Math.min(1, PREVIEW / Math.max(o.width, o.height));
      try {
        paint(canvas.current, bitmap, edit, { crop: { x: 0, y: 0, w: o.width, h: o.height }, width: Math.max(1, Math.round(o.width * f)), height: Math.max(1, Math.round(o.height * f)) });
      } catch (err) { setError(err); }
    });
    return () => cancelAnimationFrame(frame);
  }, [bitmap, edit.turn, edit.flip, edit.brightness, edit.contrast, edit.saturation]);

  useEffect(() => { if (chosen === 'crop' && bitmap) box.current?.focus({ preventScroll: true }); }, [chosen, bitmap]);

  const fit = source && room.w && room.h ? Math.min((room.w - 24) / source.width, (room.h - 24) / source.height) : 0;
  const shown = fit > 0 ? { width: Math.round(source.width * fit), height: Math.round(source.height * fit) } : null;
  const plan = bitmap ? outputPlan(edit, bitmap) : null;

  const close = async () => {
    if (saving) return;
    if (dirty.current && !(await ask())) return;
    done.current = true; onClose();
  };
  const save = async () => {
    if (!bitmap || saving || !isEdited(edit)) return;
    setSaving(true); setError(null);
    try {
      const result = await onSave(await renderPhoto(bitmap, edit, name, bytes));
      done.current = true; dirty.current = false;
      (onSaved ?? onClose)(result);
    } catch (err) { setError(err); setSaving(false); }
  };
  const keys = useRef(null); keys.current = { save, close };
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void keys.current.save(); }
      else if (e.key === 'Escape' && closeOnEscape) { e.preventDefault(); void keys.current.close(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const down = (handle) => (e) => {
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { handle, x: e.clientX, y: e.clientY, crop: edit.crop };
  };
  const move = (e) => {
    const d = drag.current;
    if (!d || !shown) return;
    const crop = dragCrop(d.crop, d.handle, (e.clientX - d.x) / shown.width, (e.clientY - d.y) / shown.height);
    setEdit((now) => ({ ...now, crop }));
  };
  const up = () => { drag.current = null; };
  // The arrows move the part kept; with Shift they change its size.
  const nudge = (e) => {
    const by = KEYS[e.key];
    if (!by) return;
    e.preventDefault(); e.stopPropagation();
    setEdit((now) => ({ ...now, crop: dragCrop(now.crop, e.shiftKey ? 'se' : 'move', by[0] / 100, by[1] / 100) }));
  };

  const tool = (icon, key, change, group) => h(ToolbarButton, { icon, label: t(key), compact: true, active: chosen === group, disabled: !bitmap || saving, onClick: () => setEdit(change) });
  const slider = (key) => h('label', { key, style: { display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 220px', minWidth: 0 } },
    h('span', { style: { width: 84, flex: 'none' } }, h(Text, { size: 'sm' }, t(`photo.${key}`))),
    h('input', { type: 'range', min: -100, max: 100, value: edit[key], disabled: !bitmap || saving, 'aria-label': t(`photo.${key}`),
      onChange: (e) => { const v = Number(e.target.value); setEdit((now) => ({ ...now, [key]: v })); },
      onDoubleClick: () => setEdit((now) => ({ ...now, [key]: 0 })),
      style: { flex: 1, minWidth: 0, accentColor: 'var(--color-primary)' } }),
    h('span', { style: { width: 34, flex: 'none', textAlign: 'end' } }, h(Text, { size: 'sm', tone: 'muted' }, String(edit[key]))));

  const pct = (v) => `${v * 100}%`;
  const c = edit.crop;
  const handle = (id) => h('div', { key: id, 'data-testid': `crop-${id}`, onPointerDown: down(id), onPointerMove: move, onPointerUp: up, onPointerCancel: up,
    // A 24 px target around a 10 px mark: a finger finds it.
    style: { position: 'absolute', width: 24, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', touchAction: 'none', cursor: CURSOR[id],
      left: id.includes('w') ? -12 : id.includes('e') ? 'calc(100% - 12px)' : 'calc(50% - 12px)',
      top: id.includes('n') ? -12 : id.includes('s') ? 'calc(100% - 12px)' : 'calc(50% - 12px)' } },
    h('div', { style: { width: 10, height: 10, borderRadius: 3, background: '#fff', border: '2px solid var(--color-primary)' } }));

  const errText = (err) => (String(err.code).startsWith('image_') ? t(`photo.error.${err.code}`) : errorText?.(err) ?? String(err.message || err));

  const narrow = room.w > 0 && room.w < NARROW;
  const actions = [
    h(Button, { key: 'cancel', size: 'sm', variant: 'secondary', disabled: saving, onClick: () => void close() }, t('photo.cancel')),
    h(Button, { key: 'save', size: 'sm', icon: 'device-floppy', busy: saving, disabled: !bitmap || saving || !isEdited(edit), onClick: () => void save() }, t('photo.saveCopy'))];

  return h('div', { 'data-testid': 'photo-editor', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
    h(Toolbar, null,
      tool('rotate', 'photo.rotateLeft', (e) => rotate(e, -90), 'rotate'),
      tool('rotate-clockwise', 'photo.rotateRight', (e) => rotate(e, 90), 'rotate'),
      tool('flip-vertical', 'photo.flipH', (e) => mirror(e), 'flip'),
      tool('flip-horizontal', 'photo.flipV', (e) => mirror(e, true), 'flip'),
      h(ToolbarButton, { icon: 'refresh', label: t('photo.reset'), compact: true, disabled: !isEdited(edit) || saving, onClick: () => setEdit(UNEDITED) }),
      narrow ? null : h(ToolbarSpacer, null),
      narrow ? null : actions),
    // On a phone the two buttons that end the work get their own row, where they fit.
    narrow ? h(Toolbar, null, h(ToolbarSpacer, null), actions) : null,
    chosen ? h('div', { 'data-testid': 'photo-hint', style: { flex: 'none', padding: '6px 12px' } }, h(Text, { size: 'sm', tone: 'muted' }, t(`photo.hint.${chosen}`))) : null,
    error ? h(Alert, { tone: 'error' }, errText(error)) : null,
    h('div', { ref: setStage, style: { flex: 1, minHeight: 160, position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'repeating-conic-gradient(var(--color-muted) 0% 25%, transparent 0% 50%) 50% / 20px 20px' } },
    !bitmap && !error ? h(Loading, { label: t('photo.loading') }) : null,
    h('div', { style: { position: 'relative', display: bitmap ? 'block' : 'none', width: shown?.width, height: shown?.height, userSelect: 'none' } },
      h('canvas', { ref: canvas, 'aria-label': name, style: { display: 'block', width: '100%', height: '100%' } }),
      // What is cut off is dimmed; the box's huge shadow does it, kept inside the picture.
      h('div', { style: { position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' } },
        h('div', { style: { position: 'absolute', left: pct(c.x), top: pct(c.y), width: pct(c.w), height: pct(c.h), boxShadow: '0 0 0 100vmax rgba(0,0,0,.55)' } })),
      h('div', { ref: box, role: 'group', tabIndex: 0, 'aria-label': t('photo.crop'), 'data-testid': 'crop-box', onKeyDown: nudge,
        onPointerDown: down('move'), onPointerMove: move, onPointerUp: up, onPointerCancel: up,
        style: { position: 'absolute', left: pct(c.x), top: pct(c.y), width: pct(c.w), height: pct(c.h), boxSizing: 'border-box', border: '1px solid #fff', cursor: 'move', touchAction: 'none' } },
        HANDLES.map(handle)))),
    h('div', { style: { flex: 'none', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 20px', padding: '10px 12px', borderTop: '1px solid var(--color-border)' } },
      ['brightness', 'contrast', 'saturation'].map(slider),
      h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, flex: '0 0 auto' } },
        h(Text, { size: 'sm' }, t('photo.longest')),
        h('span', { style: { width: 90 } }, h(Input, { style: { width: '100%' }, type: 'number', min: 0, inputMode: 'numeric', disabled: !bitmap || saving, value: edit.longest || '', 'aria-label': t('photo.longest'),
          placeholder: plan ? String(Math.max(plan.crop.w, plan.crop.h)) : '',
          onChange: (e) => { const v = Math.max(0, Math.floor(Number(e.target.value) || 0)); setEdit((now) => ({ ...now, longest: v })); } }))),
      h('span', { 'data-testid': 'photo-size', style: { whiteSpace: 'nowrap' } }, h(Text, { size: 'sm', tone: 'muted' }, plan ? `${plan.width} × ${plan.height}` : '')),
      c.w < 1 || c.h < 1 ? h(Button, { size: 'sm', variant: 'secondary', disabled: saving, onClick: () => setEdit((now) => ({ ...now, crop: WHOLE })) }, t('photo.uncrop')) : null));
}
