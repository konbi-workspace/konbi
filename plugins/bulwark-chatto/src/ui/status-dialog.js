// The dialog behind "Set a status…" in the account menu: a line of one's own, with an
// emoji and when it goes away (Chatto's record 022). It runs in a frame of its own, so it
// connects to Chat itself.
import { createElement as h, useEffect, useState } from 'react';
import { DialogButtons, EmptyState, Input, Loading, Select } from '@plugin-host/ui';
import { setCustomStatus } from '@chatto/client/api/userStatus';
import { getCurrentUserViaConnect } from '@chatto/client/api/viewer';
import { CUSTOM_STATUS_TEMPLATES, customStatusTemplateText, defaultTemplateExpiry } from '@chatto/client/util/customStatusTemplates';
import { getApi } from '../lib/host.js';
import { CLEAR_AFTER, TEMPLATE_NAMES, customStatus, expiryFor } from '../lib/status.js';
import { connectChat } from '../lib/transport.js';
import { line, mix, muted, plainButton } from './parts.js';
import { EmojiGrid, local } from './pickers.js';
import { tr } from '../lib/i18n.js';

const TEXT_MAX = 100;
const box = { border: line, borderRadius: 6, overflow: 'hidden' };

function Template({ template, chosen, onClick }) {
  const [over, setOver] = useState(false);
  return h('button', { type: 'button', 'aria-pressed': chosen, onClick, onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false),
    style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box', padding: '8px 12px', fontSize: 14,
      background: chosen ? mix('--color-primary', 12) : over ? mix('--color-muted', 70) : 'transparent' } },
  h('span', { 'aria-hidden': true, style: { display: 'flex', width: 20, justifyContent: 'center' } }, template.emoji),
  h('span', { style: { flex: 1, minWidth: 0 } }, TEMPLATE_NAMES[template.id]));
}

/** `current`: { emoji, raw } or null. */
function Editor({ current, onSave, onCancel }) {
  const [emoji, setEmoji] = useState(current?.emoji || '💬');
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
  if (choosing) {
    return h('div', null,
      h('div', { style: box }, h(EmojiGrid, { onPick: (item) => { setEmoji(item.emoji); if (template) setText(''); setChoosing(false); } })),
      h(DialogButtons, { buttons: [{ id: 'back', label: tr('Back'), variant: 'secondary' }], onClick: () => setChoosing(false) }));
  }
  return h('form', { onSubmit: (e) => { e.preventDefault(); save(); }, style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
      h('button', { type: 'button', 'aria-label': tr('Emoji: {0}', emoji), title: tr('Choose an emoji'), onClick: () => setChoosing(true),
        style: { ...plainButton, width: 38, height: 36, flex: 'none', textAlign: 'center', fontSize: 18, border: line, borderRadius: 6 } }, emoji),
      h('div', { style: { flex: 1, minWidth: 0 } }, h(Input, { value: template ? TEMPLATE_NAMES[template.id] : text, maxLength: TEXT_MAX, placeholder: tr('What are you up to?'), 'aria-label': tr('Status'), onChange: (e) => setText(e.target.value) }))),
    h('div', { role: 'group', 'aria-label': tr('Ready-made statuses'), style: box },
      CUSTOM_STATUS_TEMPLATES.map((t) => h(Template, { key: t.id, template: t, chosen: template?.id === t.id, onClick: () => pickTemplate(t) }))),
    h('label', { style: { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: muted } }, tr('Clear it'),
      h(Select, { block: true, value: clear, options: CLEAR_AFTER, 'aria-label': tr('Clear it'), onChange: setClear })),
    clear === 'custom' ? h(Input, { type: 'datetime-local', value: custom, 'aria-label': tr('Clear it at'), onChange: (e) => setCustom(e.target.value) }) : null,
    late ? h('div', { role: 'alert', style: { fontSize: 12, color: 'var(--color-destructive)' } }, tr('Choose a time to come.')) : null,
    h(DialogButtons, { buttons: [{ id: 'cancel', label: tr('Cancel'), variant: 'secondary' }, { id: 'save', label: tr('Save'), busy, disabled: !ready }], onClick: (id) => (id === 'save' ? save() : onCancel()) }));
}

/** The slot "plugin-dialog". onResult(true) after saving, onResult(null) otherwise. */
export function StatusDialog({ onResult }) {
  const [state, setState] = useState(null);               // { config, current } | { failed }
  useEffect(() => {
    let live = true;
    let restore = null;
    connectChat(getApi(), globalThis).then(async (chat) => {
      restore = chat.restore;
      const user = await getCurrentUserViaConnect(chat.config);
      const shown = customStatus(user);
      if (live) setState({ config: chat.config, current: shown && { emoji: shown.emoji, raw: user.customStatus.text } });
    }).catch(() => { if (live) setState({ failed: true }); });
    return () => { live = false; restore?.(); };
  }, []);
  const close = h(DialogButtons, { buttons: [{ id: 'cancel', label: tr('Cancel'), variant: 'secondary' }], onClick: () => onResult(null) });
  if (!state) return h('div', null, h(Loading, { label: tr('Reading your status') }), close);
  if (state.failed) return h('div', null, h(EmptyState, { icon: 'plug-connected-x', title: tr('Chat is unreachable'), description: tr('Please try again in a moment.') }), close);
  const onSave = (status) => setCustomStatus(state.config, status).then(() => onResult(true), (error) => { getApi().toast.error(tr('Your status couldn’t be saved.')); throw error; });
  return h(Editor, { current: state.current, onSave, onCancel: () => onResult(null) });
}
