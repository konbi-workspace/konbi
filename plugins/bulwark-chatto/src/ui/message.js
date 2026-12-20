// One message in the accepted design (SPEC 7.1), for the app and the design page. It
// draws what it is given: a control appears only with a handler for it.
import { createElement as h, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FileIcon, Icon, LinkButton, ToolbarButton } from '@plugin-host/ui';
import { renderMessage } from '../lib/markdown.js';
import { Face, line, mix, muted, plainButton, StatusMark } from './parts.js';
import { tr } from '../lib/i18n.js';

// A mouse shows a message's actions by pointing at it; a finger by tapping it.
const canHover = () => window.matchMedia?.('(hover: hover)').matches ?? true;
const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };

function Reactions({ reactions, onToggle, onAdd }) {
  const pill = (on) => ({ ...plainButton, cursor: onToggle ? 'pointer' : 'default', display: 'inline-flex', alignItems: 'center', gap: 5, height: 26, padding: '0 9px', borderRadius: 13, fontSize: 13,
    border: `1px solid ${on ? 'var(--color-primary)' : 'var(--color-border)'}`, background: on ? mix('--color-primary', 10) : 'transparent' });
  return h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 } },
    reactions.map((r) => h(onToggle ? 'button' : 'span', { key: r.emoji, ...(onToggle ? { type: 'button', 'aria-pressed': !!r.mine, onClick: () => onToggle(r) } : {}), title: r.title, style: pill(r.mine) },
      r.emoji, h('span', null, r.count))),
    onAdd ? h('button', { type: 'button', 'aria-label': tr('Add a reaction'), onClick: onAdd, style: pill(false) }, h(Icon, { name: 'mood-plus', size: 'sm' })) : null);
}

function Attachment({ file }) {
  if (file.src) return h('img', { src: file.src, alt: file.name, style: { display: 'block', marginTop: 8, width: '100%', maxWidth: 380, borderRadius: 8, border: line } });
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, maxWidth: 380, padding: '8px 8px 8px 12px', border: line, borderRadius: 8 } },
    h(FileIcon, { name: file.name, size: 'md' }),
    h('span', { style: { flex: 1, minWidth: 0 } },
      h('div', { style: { ...clip, fontWeight: 500 } }, file.name),
      file.size ? h('div', { style: { fontSize: 12, color: muted } }, file.size) : null),
    (file.actions ?? []).map((a) => h(ToolbarButton, { key: a.label, icon: a.icon, label: a.label, compact: true, onClick: a.onClick })));
}

/**
 * message: { id, person, time, clock (the time in short), fullTime, body, deleted, edited, mention, pending, note,
 *            reply: { name, text, onClick }, attachments (the design's), media, reactions,
 *            thread: { count, last, people, onOpen } }
 * actions: [{ icon, label, onClick(event) }]. `editor` takes the text's place;
 * `onPerson` opens the writer's profile, from the face or the name;
 * `isName(name)` says which "@name"s to mark, `entity(address)` which links are places in
 * Chat (lib/markdown.js); `flash` points the message out.
 */
export function Message({ message, grouped = false, direct = false, actions, onToggleReaction, onAddReaction, openLink, isName, entity, editor, flash, onPerson }) {
  const [over, setOver] = useState(false);
  // Formatting is the costly part, and most redraws are about names and presence.
  const formatted = useMemo(() => (message.body ? renderMessage(message.body, { openLink, isName, entity }) : null), [message.body, openLink, isName, entity]);
  const pointer = canHover();
  const tools = over && !editor && actions?.length ? actions : null;
  // The actions never cover the text: beside the bubble when the line has room, else above
  // it (mouse); under it, pushing what follows, for a finger.
  const bar = useRef(null);
  const [beside, setBeside] = useState(false);
  useLayoutEffect(() => {
    if (!pointer || !bar.current) return;
    const column = bar.current.parentElement;
    const own = column.getBoundingClientRect();
    const row = column.parentElement.getBoundingClientRect();
    setBeside((message.mine ? own.left - row.left : row.right - own.right) >= bar.current.offsetWidth + 8);
  });
  const { pending, thread, reply } = message;
  const mine = !!message.mine;
  // Mine on the right, in its tint; the others' on the left, with who wrote in a room.
  const named = !mine && !direct;
  const fill = mine ? 'color-mix(in srgb, var(--color-success) 20%, var(--color-background))' : 'var(--color-background)';
  return h('article', {
    'data-message': message.id, 'data-mine': mine || undefined,
    ...(pointer ? { onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false) } : { onClick: (e) => { if (!e.target.closest('button, a')) setOver(!over); } }),
    style: { display: 'flex', gap: 8, justifyContent: mine ? 'flex-end' : 'flex-start', padding: `${grouped ? 1 : 7}px 5% 1px`, background: flash ? mix('--color-primary', 14) : 'transparent' },
  },
  named ? grouped ? h('span', { style: { width: 32, flex: 'none' } })
    : h(onPerson ? 'button' : 'span', { ...(onPerson ? { type: 'button', tabIndex: -1, 'aria-hidden': true, onClick: onPerson } : {}), style: { ...(onPerson ? plainButton : {}), display: 'flex', flex: 'none', alignSelf: 'flex-start' } }, h(Face, { person: message.person })) : null,
  h('div', { style: { position: 'relative', minWidth: 0, maxWidth: editor ? '100%' : 'min(76%, 640px)', width: editor ? '100%' : undefined, display: 'flex', flexDirection: 'column', alignItems: mine ? 'flex-end' : 'flex-start' } },
  h('div', { 'data-bubble': true, style: { boxSizing: 'border-box', maxWidth: '100%', width: editor ? '100%' : undefined, minWidth: 0, padding: '6px 9px 4px', borderRadius: 10, background: fill,
    boxShadow: '0 1px 1px rgb(0 0 0 / 0.13)', border: message.mention ? '1px solid var(--color-warning)' : '1px solid transparent',
    ...(grouped ? {} : mine ? { borderStartEndRadius: 2 } : { borderStartStartRadius: 2 }) } },
    grouped || !named ? null : h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0, fontSize: 13 } },
      onPerson ? h('button', { type: 'button', onClick: onPerson, style: { ...plainButton, ...clip, fontWeight: 600, color: 'var(--color-primary)' } }, message.person.name) : h('span', { style: { ...clip, fontWeight: 600, color: 'var(--color-primary)' } }, message.person.name),
      h(StatusMark, { status: message.person.status })),
    message.note ? h('div', { style: { ...clip, fontSize: 12, color: muted } }, message.note) : null,
    reply && !message.deleted ? h(reply.onClick ? 'button' : 'div', { ...(reply.onClick ? { type: 'button', onClick: reply.onClick } : {}), style: { ...plainButton, cursor: reply.onClick ? 'pointer' : 'default', display: 'flex', flexDirection: 'column', width: '100%', boxSizing: 'border-box', margin: '2px 0 4px', padding: '4px 8px', borderRadius: 6, borderInlineStart: '4px solid var(--color-primary)', background: mix('--color-muted', 80), fontSize: 12.5, color: muted } },
      h('span', { style: { fontWeight: 600, color: 'var(--color-primary)' } }, reply.name), h('span', { style: { ...clip, maxWidth: '100%' } }, reply.text)) : null,
    editor ? editor : message.deleted ? h('div', { style: { lineHeight: 1.45, color: muted, fontStyle: 'italic' } }, tr('Message deleted'))
      : h('div', { className: message.edited ? 'chat-body is-edited' : 'chat-body', style: { lineHeight: 1.45, overflowWrap: 'anywhere', opacity: pending?.state === 'sending' ? 0.6 : 1 } },
        formatted,
        message.edited ? h('span', { style: { fontSize: 11, color: muted, marginInlineStart: 4 } }, tr('(edited)')) : null),
    (message.attachments ?? []).map((file) => h(Attachment, { key: file.id ?? file.name, file })),
    message.media ?? null,
    pending ? h('div', { role: 'status', style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: pending.state === 'failed' ? 'var(--color-destructive)' : muted } },
      pending.state === 'failed' ? pending.error : tr('Sending…'),
      pending.onRetry ? h(LinkButton, { icon: 'refresh', onClick: pending.onRetry }, tr('Retry')) : null,
      pending.onDiscard ? h(LinkButton, { icon: 'trash', onClick: pending.onDiscard }, tr('Discard')) : null) : null,
    h('div', { style: { display: 'flex', justifyContent: 'flex-end', marginTop: 1 } },
      h('time', { title: message.fullTime, style: { fontSize: 11, lineHeight: '14px', color: muted } }, message.clock ?? message.time))),
    message.reactions?.length ? h(Reactions, { reactions: message.reactions, onToggle: onToggleReaction, onAdd: onAddReaction }) : null,
    thread ? h(thread.onOpen ? 'button' : 'div', { ...(thread.onOpen ? { type: 'button', onClick: thread.onOpen } : {}), style: { ...plainButton, cursor: thread.onOpen ? 'pointer' : 'default', display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: 13 } },
      h('span', { style: { display: 'flex', gap: 2 } }, thread.people.map((p, i) => h(Face, { key: i, person: p, size: 'xs' }))),
      h('span', { style: { color: 'var(--color-primary)', fontWeight: 500 } }, thread.count === 1 ? tr('1 reply') : tr('{0} replies', thread.count)),
      thread.last ? h('span', { style: { color: muted } }, tr('Last {0}', thread.last)) : null) : null,
  tools ? h('div', { ref: bar, role: 'toolbar', 'aria-label': tr('Message actions'), 'data-place': !pointer ? 'under' : beside ? 'beside' : 'above', style: { ...(!pointer ? { marginTop: 4 }
    : beside ? { position: 'absolute', top: 0, [mine ? 'insetInlineEnd' : 'insetInlineStart']: '100%', margin: '0 4px' }
      : { position: 'absolute', bottom: '100%', [mine ? 'insetInlineEnd' : 'insetInlineStart']: 0 }), whiteSpace: 'nowrap', display: 'flex', padding: 2, borderRadius: 8, border: line, background: 'var(--color-background)', boxShadow: '0 2px 8px rgb(0 0 0 / 0.12)', zIndex: 1 } },
    tools.map((a) => h(ToolbarButton, { key: a.label, icon: a.icon, label: a.label, compact: true, onClick: a.onClick }))) : null));
}
