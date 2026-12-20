// The emoji and time pickers of the message box and the reactions.
import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { createMessageTimestampToken } from '@chatto/client/messaging/timestampTokens';
import { Button, Input, SearchInput } from '@plugin-host/ui';
import { quick, searchEmoji } from '../lib/emoji.js';
import { line, mix, muted, plainButton } from './parts.js';
import { Popover } from './popover.js';
import { tr } from '../lib/i18n.js';

function Glyph({ item, onPick }) {
  const [over, setOver] = useState(false);
  return h('button', { type: 'button', title: `:${item.name}:`, 'aria-label': item.name, onClick: () => onPick(item), onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false),
    style: { ...plainButton, height: 34, borderRadius: 6, fontSize: 20, textAlign: 'center', background: over ? mix('--color-muted', 80) : 'transparent' } }, item.emoji);
}

const grid = { display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 2 };

/** onPick({ name, emoji }) */
export function EmojiPicker({ anchor, onClose, onPick, narrow }) {
  return h(Popover, { anchor, onClose, label: tr('Emoji'), width: 320 }, h(EmojiGrid, { narrow, onPick: (item) => { onClose(); onPick(item); } }));
}

/** The emoji to choose from, with their search: in the picker, and in the status editor. */
export function EmojiGrid({ onPick: pick, narrow }) {
  const [query, setQuery] = useState('');
  const field = useRef(null);
  const found = useMemo(() => searchEmoji(query), [query]);
  useEffect(() => { if (!narrow) field.current?.querySelector('input')?.focus({ preventScroll: true }); }, []);
  return h('div', null,
    h('div', { ref: field, style: { padding: 8, borderBottom: line }, onKeyDown: (e) => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); pick(found[0]); } } },
      h(SearchInput, { value: query, onChange: setQuery, placeholder: tr('Search emoji…'), label: tr('Search emoji'), className: 'w-full' })),
    query ? null : h('div', { style: { ...grid, padding: 8, borderBottom: line } }, quick().map((item) => h(Glyph, { key: item.name, item, onPick: pick }))),
    h('div', { style: { ...grid, padding: 8, maxHeight: 220, overflowY: 'auto' } }, found.map((item) => h(Glyph, { key: item.name, item, onPick: pick }))),
    found.length ? null : h('div', { style: { padding: '0 12px 12px', color: muted, fontSize: 13 } }, tr('No emoji by that name.')));
}

const pad = (n) => String(n).padStart(2, '0');
/** A date as the value of a datetime-local field. */
export const local = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

/** A moment everyone reads in their own time. onPick(token) */
export function TimePicker({ anchor, onClose, onPick }) {
  const [value, setValue] = useState(() => local(new Date(Date.now() + 3_600_000)));
  const date = new Date(value);
  const valid = !Number.isNaN(date.getTime()) && date.getTime() >= 0;
  const insert = () => { if (!valid) return; onClose(); onPick(createMessageTimestampToken(Math.floor(date.getTime() / 1000))); };
  return h(Popover, { anchor, onClose, label: tr('Insert a time'), width: 280 },
    h('div', { style: { padding: 12, display: 'flex', flexDirection: 'column', gap: 8 } },
      h('div', { style: { fontSize: 13, color: muted } }, tr('Everyone sees it in their own time zone.')),
      h(Input, { type: 'datetime-local', value, 'aria-label': tr('Date and time'), onChange: (e) => setValue(e.target.value) }),
      h('div', { style: { display: 'flex', justifyContent: 'flex-end' } }, h(Button, { size: 'sm', disabled: !valid, onClick: insert }, tr('Insert')))));
}
