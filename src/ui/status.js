// One's own status, opened from the foot of the menu: present, away, not to be
// disturbed or looking offline, and a line of one's own (Chatto's records 011, 022).
import { createElement as h, useState } from 'react';
import { Button, Icon, Input, Select } from '@plugin-host/ui';
import { CUSTOM_STATUS_TEMPLATES, customStatusTemplateText, defaultTemplateExpiry } from '@chatto/client/util/customStatusTemplates';
import { getApi } from '../lib/host.js';
import { CLEAR_AFTER, PRESENCE, TEMPLATE_NAMES, expiryFor } from '../lib/status.js';
import { Dot, line, mix, muted, plainButton } from './parts.js';
import { EmojiGrid, local } from './pickers.js';
import { Popover } from './popover.js';

const TEXT_MAX = 100;

function Choice({ lead, label, note, chosen, onClick, role = 'menuitem', disabled }) {
  const [over, setOver] = useState(false);
  return h('button', { type: 'button', role, 'aria-checked': role === 'menuitemradio' ? !!chosen : undefined, disabled, onClick, onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false),
    style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box', padding: '8px 12px', fontSize: 14, opacity: disabled ? 0.5 : 1,
      cursor: disabled ? 'default' : 'pointer', background: over && !disabled ? mix('--color-muted', 70) : 'transparent' } },
  h('span', { style: { display: 'flex', width: 20, justifyContent: 'center' } }, lead),
  h('span', { style: { flex: 1, minWidth: 0 } }, label, note ? h('span', { style: { display: 'block', fontSize: 12, color: muted } }, note) : null),
  chosen ? h('span', { style: { display: 'flex', color: 'var(--color-primary)' } }, h(Icon, { name: 'check', size: 'sm' })) : null);
}

/** The line of one's own: an emoji, a few words, and when it goes away. */
function Editor({ current, narrow, onSave, onCancel }) {
  const [emoji, setEmoji] = useState(current?.emoji ?? '💬');
  const [text, setText] = useState(current?.raw ?? '');
  const [clear, setClear] = useState('never');
  const [custom, setCustom] = useState(() => local(new Date(Date.now() + 3_600_000)));
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const template = CUSTOM_STATUS_TEMPLATES.find((t) => t.token === text && t.emoji === emoji);
  const expiresAt = expiryFor(clear, custom);
  const late = clear === 'custom' && (!expiresAt || expiresAt.getTime() <= Date.now());
  const ready = !!emoji && !!text.trim() && !late && !busy;
  const save = () => {
    if (!ready) return;
    setBusy(true);
    onSave({ emoji, text: text.trim(), expiresAt: expiryFor(clear, custom)?.toISOString() ?? null }).catch(() => setBusy(false));
  };
  const pickTemplate = (t) => {
    setEmoji(t.emoji);
    setText(customStatusTemplateText(t.id));
    setClear(defaultTemplateExpiry(t.id) ? '1h' : 'never');
  };
  if (choosing) return h(EmojiGrid, { narrow, onPick: (item) => { setEmoji(item.emoji); if (template) setText(''); setChoosing(false); } });
  return h('form', { onSubmit: (e) => { e.preventDefault(); save(); }, style: { display: 'flex', flexDirection: 'column' } },
    h('div', { role: 'group', 'aria-label': 'Ready-made statuses', style: { padding: '4px 0', borderBottom: line } },
      CUSTOM_STATUS_TEMPLATES.map((t) => h(Choice, { key: t.id, role: 'menuitemradio', lead: t.emoji, label: TEMPLATE_NAMES[t.id], chosen: template?.id === t.id, onClick: () => pickTemplate(t) }))),
    h('div', { style: { padding: 12, display: 'flex', flexDirection: 'column', gap: 10 } },
      h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
        h('button', { type: 'button', 'aria-label': `Emoji: ${emoji}`, title: 'Choose an emoji', onClick: () => setChoosing(true),
          style: { ...plainButton, width: 38, height: 36, flex: 'none', textAlign: 'center', fontSize: 18, border: line, borderRadius: 6 } }, emoji),
        h('div', { style: { flex: 1, minWidth: 0 } }, h(Input, { value: template ? TEMPLATE_NAMES[template.id] : text, maxLength: TEXT_MAX, placeholder: 'What are you up to?', 'aria-label': 'Status', onChange: (e) => setText(e.target.value) }))),
      h(Select, { block: true, value: clear, options: CLEAR_AFTER, 'aria-label': 'Clear it', onChange: setClear }),
      clear === 'custom' ? h(Input, { type: 'datetime-local', value: custom, 'aria-label': 'Clear it at', onChange: (e) => setCustom(e.target.value) }) : null,
      late ? h('div', { role: 'alert', style: { fontSize: 12, color: 'var(--color-destructive)' } }, 'Choose a time to come.') : null,
      h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8 } },
        h(Button, { size: 'sm', variant: 'ghost', onClick: onCancel }, 'Cancel'),
        h(Button, { size: 'sm', type: 'submit', busy, disabled: !ready }, 'Save'))));
}

/**
 *   presence   lib/status.js trackPresence
 *   chosen     { ready, status } as it is now
 *   current    one's custom status, with `raw` as stored; null without one
 */
export function StatusPopover({ anchor, onClose, services, presence, chosen, current, narrow }) {
  const [editing, setEditing] = useState(false);
  const failed = (text) => getApi().toast.error(text);
  const choose = (status) => {
    onClose();
    // A choice made elsewhere meanwhile wins: it is read again and shown.
    presence.choose(status).catch(() => failed('Your status couldn’t be saved. Please choose again.'));
  };
  const clear = () => { onClose(); services.customStatus.clear().catch(() => failed('Your status couldn’t be cleared.')); };
  const save = (status) => services.customStatus.set(status).then(onClose, (error) => { failed('Your status couldn’t be saved.'); throw error; });
  return h(Popover, { anchor, onClose, label: 'Your status', width: 280 },
    editing ? h(Editor, { current, narrow, onSave: save, onCancel: () => setEditing(false) })
      : h('div', { role: 'menu' },
        h('div', { style: { padding: '4px 0', borderBottom: line } }, PRESENCE.map((p) => h(Choice, {
          key: p.status, role: 'menuitemradio', lead: h(Dot, { presence: p.dot }), label: p.label, chosen: chosen.ready && chosen.status === p.status, disabled: !chosen.ready,
          note: p.status === 3 ? 'No pop-ups' : p.status === 4 ? 'Others see you offline' : undefined, onClick: () => choose(p.status) }))),
        h('div', { style: { padding: '4px 0' } },
          current ? h(Choice, { key: 'clear', lead: h(Icon, { name: 'x', size: 'sm' }), label: 'Clear status', note: `${current.emoji} ${current.text}`, onClick: clear }) : null,
          h(Choice, { key: 'set', lead: h(Icon, { name: 'mood-smile', size: 'sm' }), label: current ? 'Change status…' : 'Set a status…', onClick: () => setEditing(true) }))));
}
