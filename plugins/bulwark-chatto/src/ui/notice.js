// A room's notice: a band under the room's header until dismissed, and beside the room
// all of it, with its editor for those who may write it.
import { createElement as h, useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, InfoBar, LinkButton, Loading, Textarea, ToolbarButton } from '@plugin-host/ui';
import { dateTimeLabel } from '../lib/timeline.js';
import { getApi } from '../lib/host.js';
import { renderMessage } from '../lib/markdown.js';
import { length, MAX_NOTICE, noticeActions, noticeView } from '../lib/notice.js';
import { useReactive, useSubscription } from './hooks.js';
import { Panel } from './panel.js';
import { useRoom } from './room.js';
import { line, mix, muted } from './parts.js';
import { tr } from '../lib/i18n.js';

function useNotice(server, roomId) {
  const store = useMemo(() => server.rooms.notice(roomId), [server, roomId]);
  useEffect(() => store.retain(), [store]);
  const data = useReactive(() => ({ notice: noticeView(store.notice), read: !!store.notice, error: !!store.error, supported: store.supported }), [store]);
  return { store, data };
}

const openLink = (url) => Promise.resolve(getApi().ui.openExternalUrl(url)).catch(() => {});

const Text = ({ body }) => h('div', { className: 'chat-body', style: { lineHeight: 1.5, overflowWrap: 'anywhere', fontSize: 14 } }, renderMessage(body, { openLink }));

export function NoticeBanner({ server, services, roomId, onOpen }) {
  const { data } = useNotice(server, roomId);
  const dismissed = useSubscription(services.notices, () => services.notices.get(roomId));
  useEffect(() => { services.notices.read(roomId); }, [roomId]);
  const notice = data?.notice;
  if (!notice || dismissed === undefined || dismissed === notice.publication) return null;
  return h('div', { 'data-testid': 'notice', role: 'note', 'aria-label': tr('Room notice'), style: { flex: 'none', display: 'flex', alignItems: 'center', gap: 10, padding: '6px 10px 6px 16px', borderBottom: line, background: mix('--color-primary', 8) } },
    h('div', { style: { flex: 1, minWidth: 0, maxHeight: 96, overflowY: 'auto' } }, h(Text, { body: notice.body })),
    h(ToolbarButton, { icon: 'arrows-diagonal', label: tr('Open the notice'), compact: true, onClick: onOpen }),
    h(ToolbarButton, { icon: 'x', label: tr('Dismiss the notice'), compact: true, onClick: () => services.notices.dismiss(roomId, notice.publication) }));
}

function Editor({ store, current, onDone }) {
  // What the draft was written over: a save over a newer notice is refused.
  const [base, setBase] = useState(current);
  const [draft, setDraft] = useState(current?.body ?? '');
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);
  const stale = (current?.version ?? '') !== (base?.version ?? '');
  const may = noticeActions(draft, base);
  const run = (what, work) => {
    setBusy(what); setProblem(null);
    work().then(onDone).catch(() => { setBusy(null); setProblem(tr('That couldn’t be saved. Someone may have changed the notice meanwhile.')); store.refresh().catch(() => {}); });
  };
  const publish = (republish) => run(republish ? 'announce' : 'update', () => store.publish(draft, base?.version ?? store.notice?.version ?? '', republish));
  const clear = async () => {
    const sure = await getApi().ui.confirm({ title: tr('Clear the notice?'), message: tr('It disappears for everyone in the room. What you typed here isn’t published.'), confirmLabel: tr('Clear'), danger: true });
    if (sure) run('clear', () => store.clear(base.version));
  };
  const count = length(draft);
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10, padding: 14 } },
    stale || problem ? h(InfoBar, { tone: 'warning', icon: 'alert-triangle', compact: true, title: problem ?? tr('The notice changed while you were writing.') },
      h(LinkButton, { icon: 'refresh', onClick: () => { setBase(current); setDraft(current?.body ?? ''); setProblem(null); } }, tr('Load the current one'))) : null,
    h(Textarea, { 'aria-label': tr('Notice'), rows: 8, value: draft, onChange: (e) => setDraft(e.target.value), placeholder: tr('What should everyone in this room know? Formatting as in messages.') }),
    h('div', { style: { fontSize: 12, color: count > MAX_NOTICE ? 'var(--color-destructive)' : muted } }, `${count} / ${MAX_NOTICE}`),
    h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
      h(Button, { size: 'sm', icon: 'speakerphone', busy: busy === 'announce', disabled: !!busy || !may.announce || stale, onClick: () => publish(true) }, tr('Announce')),
      base ? h(Button, { size: 'sm', variant: 'secondary', busy: busy === 'update', disabled: !!busy || !may.update || stale, onClick: () => publish(false) }, tr('Update')) : null,
      h(Button, { size: 'sm', variant: 'ghost', disabled: !!busy, onClick: onDone }, tr('Cancel')),
      may.clear ? h(Button, { size: 'sm', variant: 'ghost', icon: 'trash', busy: busy === 'clear', disabled: !!busy || stale, onClick: clear }, tr('Clear')) : null),
    base ? h('p', { style: { margin: 0, fontSize: 12, color: muted } }, tr('“Announce” shows it again to those who dismissed it; “Update” corrects it quietly.')) : null);
}

export function NoticePanel({ server, services, roomId, narrow, onClose }) {
  const { store, data } = useNotice(server, roomId);
  const may = useRoom(server, roomId);
  const [editing, setEditing] = useState(false);
  const notice = data?.notice;
  let body;
  if (!data || (!data.read && !data.error)) body = h(Loading, { label: tr('Reading the notice') });
  else if (data.error && !data.read) body = h(EmptyState, { icon: 'alert-triangle', title: tr('The notice couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: () => store.refresh() }, tr('Retry')) });
  else if (editing && may?.editNotice) body = h(Editor, { store, current: notice, onDone: () => setEditing(false) });
  else if (!notice) body = h(EmptyState, { icon: 'speakerphone', title: tr('This room has no notice'), actions: may?.editNotice ? h(Button, { icon: 'edit', onClick: () => setEditing(true) }, tr('Write one')) : undefined });
  else {
    body = h('article', { style: { padding: 14, display: 'flex', flexDirection: 'column', gap: 10 } },
      notice.at ? h('div', { style: { fontSize: 12, color: muted } }, tr('Published {0}', dateTimeLabel(notice.at))) : null,
      h(Text, { body: notice.body }),
      may?.editNotice ? h('div', null, h(Button, { size: 'sm', variant: 'secondary', icon: 'edit', onClick: () => setEditing(true) }, tr('Edit notice'))) : null);
  }
  return h(Panel, { title: tr('Room notice'), narrow, onClose }, body);
}
