// The message box (SPEC 7.1): one bordered field with its tools below. On a computer
// Enter sends and Shift+Enter starts a line, unless one chose Ctrl+Enter to send; on a
// phone Enter starts a line.
import { createElement as h, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, ToolbarButton, ToolbarSpacer, Icon } from '@plugin-host/ui';
import { insertAt, queryAt } from '../lib/suggest.js';
import { LinkCard } from './attachments.js';
import { useLinkPreview } from './compose-files.js';
import { sends } from '../lib/preferences.js';
import { useSubscription } from './hooks.js';
import { line, mix, muted, plainButton } from './parts.js';
import { EmojiPicker, TimePicker } from './pickers.js';
import { tr } from '../lib/i18n.js';

const MAX_ROWS = 8;
const NO_PREFERENCES = { subscribe: () => () => {} };

/**
 *   drafts, draftKey    keep what isn't sent
 *   tools               [{ icon, label, onClick }]: buttons drawn as given
 *   pickers             adds the emoji, mention and time buttons
 *   suggest(query)      resolves to [{ key, label, hint, lead, insert }] for a lib/suggest query
 *   onSend(text, { preview })  if it returns a promise, the text stays until it succeeds
 *   onFiles(files)      takes files: adds the attach button and pasting
 *   ready               there is something to send besides text
 *   services            with it, a link's preview is made while writing
 *   prefs               lib/preferences.js `composerPrefs`: which key sends
 *   initial, submit     the text to start from and { label, icon } of the button (editing)
 *   onCancel            Escape; with `submit`, a Cancel button too
 *   extra, blocked      a line above the tools; a reason why nothing can be sent now
 */
export function Composer({ placeholder, onSend, onTyping, drafts, draftKey, tools = [], pickers, suggest, initial, submit, onCancel, extra, blocked, narrow, flush, focusKey, onFiles, ready, services, prefs, children }) {
  const sendMode = useSubscription(prefs ?? NO_PREFERENCES, () => prefs?.get().send ?? 'enter');
  const [text, setText] = useState(() => initial ?? drafts?.peek(draftKey) ?? '');
  const [cursor, setCursor] = useState(() => (initial ?? '').length);
  const [focus, setFocus] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(null);             // { kind, anchor }
  const [found, setFound] = useState({ at: null, items: [] });
  const [chosen, setChosen] = useState(0);
  const [dismissed, setDismissed] = useState(null);       // the start of a query closed with Escape
  const touched = useRef(false);
  const field = useRef(null);
  const chooser = useRef(null);
  const link = useLinkPreview(services?.fetchPreview, text);
  const place = useRef(null);                             // the cursor to set after the next render
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => {
    let on = true;
    if (initial == null) drafts?.load(draftKey).then((stored) => { if (on && !touched.current && stored) { setText(stored); setCursor(stored.length); } });
    return () => { on = false; };
  }, [drafts, draftKey]);
  // A computer's keyboard is ready at once; a phone's would cover the conversation. An
  // edit, and an answer just chosen, are typed at once on both.
  useEffect(() => {
    if (narrow && initial == null && !focusKey) return;
    const el = field.current;
    el?.focus({ preventScroll: true });
    if (initial != null) el?.setSelectionRange(initial.length, initial.length);
  }, [focusKey]);
  useLayoutEffect(() => {
    if (place.current == null) return;
    field.current?.setSelectionRange(place.current, place.current);
    place.current = null;
  });

  const query = suggest && focus ? queryAt(text, Math.min(cursor, text.length)) : null;
  const key = query ? `${query.kind} ${query.start} ${query.name}` : null;
  useEffect(() => {
    if (!key) return undefined;
    let on = true;
    Promise.resolve(suggest(query)).then((items) => { if (on) { setFound({ at: key, items: items ?? [] }); setChosen(0); } }).catch(() => {});
    return () => { on = false; };
  }, [key]);
  // While the next answer is on its way, the last one of the same query stays.
  const offered = query && query.start !== dismissed && found.at?.startsWith(`${query.kind} ${query.start} `) ? found.items : [];

  const change = (value, at) => {
    touched.current = true;
    setText(value);
    if (at != null) setCursor(at);
    if (initial == null) drafts?.set(draftKey, value);
    if (value.trim()) onTyping?.();
  };
  const insert = (what, from, to) => {
    const start = from ?? field.current?.selectionStart ?? text.length;
    const next = insertAt(text, what, start, to ?? (from == null ? field.current?.selectionEnd ?? start : start));
    place.current = next.cursor;
    change(next.text, next.cursor);
    field.current?.focus({ preventScroll: true });
  };
  const pick = (item) => insert(`${item.insert} `, query.start, query.end);
  /** A word of its own: with a space before it, unless one is there. */
  const insertWord = (word) => { const at = field.current?.selectionStart ?? text.length; insert(at && !/\s$/.test(text.slice(0, at)) ? ` ${word}` : word); };
  const send = () => {
    const body = text.trim();
    if ((!body && !ready) || blocked || busy) return;
    const done = onSend(body, { preview: link.preview });
    if (done?.then) {
      setBusy(true);
      done.catch(() => {}).finally(() => { if (live.current) setBusy(false); });
    } else change('', 0);
    field.current?.focus({ preventScroll: true });
  };
  const keys = (e) => {
    if (e.nativeEvent?.isComposing) return;
    if (offered.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setChosen((chosen + (e.key === 'ArrowDown' ? 1 : offered.length - 1)) % offered.length); return; }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') { e.preventDefault(); pick(offered[chosen] ?? offered[0]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setDismissed(query.start); return; }
    }
    if (e.key === 'Escape' && onCancel) { e.preventDefault(); onCancel(); return; }
    if (sends(e, sendMode, narrow)) { e.preventDefault(); send(); }
  };
  const track = (e) => setCursor(e.target.selectionStart);
  const paste = (e) => {
    const files = [...(e.clipboardData?.files ?? [])];
    if (files.length && onFiles) { e.preventDefault(); onFiles(files); }
  };
  const attach = onFiles ? [{ icon: 'paperclip', label: tr('Attach a file'), onClick: () => chooser.current?.click() }] : [];
  const own = pickers ? [
    { icon: 'mood-smile', label: tr('Emoji'), onClick: (e) => setPicker({ kind: 'emoji', anchor: e.currentTarget }) },
    { icon: 'at', label: tr('Mention someone'), onClick: () => { setDismissed(null); insertWord('@'); } },
    { icon: 'clock', label: tr('Insert a time'), onClick: (e) => setPicker({ kind: 'time', anchor: e.currentTarget }) },
  ] : [];

  // The conversation's own box is one rounded line, with its buttons around the text; the
  // box that edits a message keeps its buttons below.
  const bar = !flush && !submit;
  const buttons = [...attach, ...tools, ...own].map((t) => h(ToolbarButton, { key: t.label, icon: t.icon, label: t.label, compact: true, onClick: t.onClick }));
  const off = (!text.trim() && !ready) || !!blocked || busy;
  const area = h('textarea', { onPaste: paste, ref: field, value: text, rows: Math.min(MAX_ROWS, Math.max(1, text.split('\n').length)), placeholder, 'aria-label': placeholder, onFocus: () => setFocus(true), onBlur: () => setFocus(false),
    onChange: (e) => { setDismissed(null); change(e.target.value, e.target.selectionStart); }, onSelect: track, onKeyDown: keys,
    style: { display: 'block', flex: 1, minWidth: 0, width: '100%', boxSizing: 'border-box', resize: 'none', border: 0, outline: 'none', background: 'transparent', color: 'inherit', font: 'inherit', fontSize: narrow ? 16 : 'inherit', padding: bar ? '10px 8px' : '10px 12px 4px', lineHeight: 1.5, fieldSizing: 'content', maxHeight: '40vh' } });
  const wait = blocked ? h('span', { role: 'status', style: { fontSize: 12, color: muted, marginInlineEnd: 8 } }, blocked) : null;

  return h('div', { 'data-testid': 'composer', style: { position: 'relative', flex: 'none', margin: flush ? '6px 0 2px' : narrow ? '0 6px 8px' : '0 12px 10px', display: bar ? 'flex' : 'block', alignItems: 'flex-end', gap: 8 } },
    offered.length ? h(Suggestions, { items: offered, chosen, onPick: pick }) : null,
    h('div', { style: { flex: 1, minWidth: 0, borderRadius: bar ? 24 : 8, background: 'var(--color-background)', border: `1px solid ${focus ? 'var(--color-primary)' : bar ? 'transparent' : 'var(--color-border)'}`, boxShadow: '0 1px 2px rgb(0 0 0 / 0.14)' } },
      children,
      link.preview ? h('div', { style: { padding: '8px 4px 2px 12px' } }, h(LinkCard, { preview: link.preview, services, onRemove: link.dismiss, flush: true })) : null,
      onFiles ? h('input', { ref: chooser, type: 'file', multiple: true, hidden: true, 'aria-label': tr('Choose files'),
        onChange: (e) => { onFiles([...e.target.files]); e.target.value = ''; field.current?.focus({ preventScroll: true }); } }) : null,
      extra ? h('div', { style: { padding: '6px 16px 0', fontSize: 13 } }, extra) : null,
      bar ? h('div', { style: { display: 'flex', alignItems: 'flex-end', gap: 0, padding: '3px 6px' } },
        h('div', { style: { display: 'flex', alignItems: 'center', flex: 'none', height: 41 } }, narrow ? buttons.slice(0, 2) : buttons), area,
        wait ? h('div', { style: { alignSelf: 'center' } }, wait) : null) : area,
      bar ? null : h('div', { style: { display: 'flex', alignItems: 'center', gap: 2, padding: '4px 6px 6px' } },
        buttons, h(ToolbarSpacer), wait,
        onCancel && submit ? h(Button, { size: 'sm', variant: 'ghost', onClick: onCancel }, tr('Cancel')) : null,
        h(Button, { size: 'sm', icon: submit?.icon ?? 'send', busy, disabled: off, onClick: send }, submit?.label ?? tr('Send')))),
    bar ? h('button', { type: 'button', 'aria-label': tr('Send'), title: tr('Send'), disabled: off, onClick: send,
      style: { width: 47, height: 47, borderRadius: 24, border: 0, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--color-success)', color: '#fff', cursor: off ? 'default' : 'pointer', opacity: off ? 0.55 : 1, boxShadow: '0 1px 2px rgb(0 0 0 / 0.2)' } },
    h(Icon, { name: 'send' })) : null,
    picker?.kind === 'emoji' ? h(EmojiPicker, { anchor: picker.anchor, narrow, onClose: () => setPicker(null), onPick: (item) => insert(item.emoji) }) : null,
    picker?.kind === 'time' ? h(TimePicker, { anchor: picker.anchor, onClose: () => setPicker(null), onPick: (token) => insertWord(`${token} `) }) : null);
}

/** What the box offers, above it. Pressing keeps the text field's focus. */
function Suggestions({ items, chosen, onPick }) {
  return h('div', { role: 'listbox', 'aria-label': tr('Suggestions'), onMouseDown: (e) => e.preventDefault(),
    style: { position: 'absolute', bottom: '100%', insetInlineStart: 0, marginBottom: 4, width: 320, maxWidth: '100%', maxHeight: 260, overflowY: 'auto', zIndex: 10, padding: '4px 0',
      background: 'var(--color-background)', border: line, borderRadius: 8, boxShadow: '0 8px 24px rgb(0 0 0 / 0.18)' } },
  items.map((item, i) => h('button', { key: item.key, type: 'button', role: 'option', 'aria-selected': i === chosen, onClick: () => onPick(item),
    style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box', padding: '6px 12px', background: i === chosen ? mix('--color-primary', 12) : 'transparent' } },
  item.lead, h('span', { style: { fontWeight: 500, whiteSpace: 'nowrap' } }, item.label),
  item.hint ? h('span', { style: { color: muted, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 } }, item.hint) : null)));
}
