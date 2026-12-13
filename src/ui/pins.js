// A room's pinned messages, beside it. A press on one shows it in its place.
import { useShellExtras } from '../lib/shell-header.js';
import { createElement as h, useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, Loading, ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { whenLabel } from '../lib/notify.js';
import { pinRows } from '../lib/pins.js';
import { oneLine } from '../lib/threads.js';
import { useReactive } from './hooks.js';
import { Panel } from './panel.js';
import { useRoom, useWho } from './room.js';
import { Face, line, mix, muted, plainButton } from './parts.js';
import { tr } from '../lib/i18n.js';

/** The room's pin store, once what was seen of it is back. Retained while used. */
function usePins(server, services, roomId) {
  const [store, setStore] = useState(null);
  useEffect(() => {
    let live = true;
    let release = null;
    setStore(null);
    services.pinsSeen.restore(roomId).then(() => {
      if (!live) return;
      const pins = server.rooms.pins(roomId);
      release = pins.retain();
      setStore(pins);
    });
    return () => { live = false; release?.(); };
  }, [server, roomId]);
  return store;
}

/** The header's button, with a dot while there is a pin not yet looked at. */
export function PinsButton({ server, services, roomId, active, onClick }) {
  const pins = usePins(server, services, roomId);
  const unseen = useReactive(() => !!pins?.hasUnseen, [pins]);
  const inShell = useShellExtras(h(ToolbarButton, { icon: 'pin', label: unseen ? tr('Pinned messages (new)') : tr('Pinned messages'), onClick }));
  if (inShell) return null;
  return h('span', { style: { position: 'relative', display: 'inline-flex' } },
    h(ToolbarButton, { icon: 'pin', label: unseen ? tr('Pinned messages (new)') : tr('Pinned messages'), compact: true, active, onClick }),
    unseen && !active ? h('span', { 'data-testid': 'new-pins', 'aria-hidden': true, style: { position: 'absolute', top: 4, insetInlineEnd: 4, width: 7, height: 7, borderRadius: 4, background: 'var(--color-primary)', pointerEvents: 'none' } }) : null);
}

function Pin({ row, who, onOpen, onRemove }) {
  const [over, setOver] = useState(false);
  const author = who(row.actorId);
  return h('div', { 'data-pin': row.id, onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false), style: { display: 'flex', alignItems: 'flex-start', borderBottom: line, background: over ? mix('--color-muted', 45) : 'transparent' } },
    h('button', { type: 'button', onClick: onOpen, style: { ...plainButton, display: 'flex', gap: 10, flex: 1, minWidth: 0, padding: '10px 4px 10px 14px' } },
      h(Face, { person: author, size: 'sm' }),
      h('span', { style: { flex: 1, minWidth: 0 } },
        h('span', { style: { display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 } },
          h('span', { style: { fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, author.name),
          h('span', { style: { fontSize: 12, color: muted, flex: 'none' } }, row.at ? whenLabel(row.at) : '')),
        h('span', { style: { display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere', fontSize: 13, lineHeight: 1.45 } },
          oneLine(row.body) || (row.files === 1 ? tr('A file') : tr('{0} files', row.files))),
        row.threadId ? h('span', { style: { display: 'block', fontSize: 12, color: muted } }, tr('In a thread')) : null)),
    onRemove ? h('span', { style: { padding: '6px 6px 0 0' } }, h(ToolbarButton, { icon: 'pinned-off', label: tr('Unpin'), compact: true, onClick: onRemove })) : null);
}

export function PinsPanel({ server, services, roomId, narrow, onClose, onOpen }) {
  const pins = usePins(server, services, roomId);
  const who = useWho(server, services);
  const may = useRoom(server, roomId)?.may;
  const data = useReactive(() => (pins ? { rows: pinRows(pins.items), loading: pins.isInitialLoading, more: pins.hasMore, busy: pins.isLoadingMore, error: pins.error } : null), [pins]);
  // Looked at: no dot, here or after the next visit.
  const newest = data?.rows[0]?.id;
  useEffect(() => { if (pins && data && !data.loading) { pins.markSeen(); services.pinsSeen.save(roomId); } }, [pins, newest, data?.loading]);
  const person = useMemo(() => (id) => who(id, server.projection.users.get(id)?.user), [who, server]);

  let body;
  if (!data || (data.loading && !data.rows.length)) body = h(Loading, { label: tr('Reading pinned messages') });
  else if (data.error && !data.rows.length) body = h(EmptyState, { icon: 'alert-triangle', title: tr('The pins couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: () => pins.retry() }, tr('Retry')) });
  else if (!data.rows.length) body = h(EmptyState, { icon: 'pin', title: tr('Nothing is pinned'), description: may?.pin ? tr('Pin a message from its actions to keep it here.') : undefined });
  else {
    body = [data.rows.map((row) => h(Pin, { key: row.id, row, who: person, onOpen: () => onOpen(row),
      onRemove: may?.pin ? () => pins.remove(row.id).catch(() => getApi().toast.error(tr('The message couldn’t be unpinned.'))) : undefined })),
    data.more ? h('div', { key: 'more', style: { display: 'flex', justifyContent: 'center', padding: 12 } }, h(Button, { variant: 'ghost', size: 'sm', busy: data.busy, disabled: data.busy, onClick: () => pins.loadMore() }, tr('Load more'))) : null];
  }
  return h(Panel, { title: tr('Pinned messages'), narrow, onClose }, body);
}
