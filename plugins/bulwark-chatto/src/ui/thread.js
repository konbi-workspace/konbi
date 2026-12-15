// A thread beside its room, on a phone in its place (SPEC 7.1): the first message, the
// answers, following, and a message box. Keyed by thread.
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useMemo, useState } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { useReactive } from './hooks.js';
import { header } from './menu.js';
import { DropZone } from './compose-files.js';
import { draftKey, MessageBox, takeFiles } from './message-box.js';
import { Messages } from './messages.js';
import { line } from './parts.js';
import { useRoom } from './room.js';
import { tr } from '../lib/i18n.js';

export function Thread({ server, services, roomId, threadId, at, narrow, onClose, onPerson }) {
  const [reply, setReply] = useState(null);
  const [chosen, setChosen] = useState(null);             // following, as just chosen
  const store = useMemo(() => server.rooms.thread(roomId, threadId), [server, roomId, threadId]);
  const may = useRoom(server, roomId)?.may;
  const root = useReactive(() => {
    const event = store.events.find((e) => e.id === threadId)?.event;
    return { following: !!event?.viewerIsFollowingThread, unread: !!event?.viewerHasUnreadThread, slow: store.threadSlowModeNextPostAt ?? null };
  }, [store]);
  const following = chosen ?? root?.following ?? false;
  const follow = () => {
    const next = !following;
    setChosen(next);
    (next ? services.threads.followThread({ roomId, threadRootEventId: threadId }) : services.threads.unfollowThread({ roomId, threadRootEventId: threadId }))
      .catch(() => { setChosen(!next); getApi().toast.error(tr('That couldn’t be saved.')); });
  };
  return h('aside', { 'aria-label': tr('Thread'), style: { width: narrow ? '100%' : 360, flex: narrow ? 1 : '0 0 360px', display: 'flex', flexDirection: 'column', borderInlineStart: narrow ? 0 : line, minWidth: 0, minHeight: 0 } },
    h(ShellBar, { on: narrow, title: tr('Thread'), lead: 'back', onBack: onClose, actions: h(ToolbarButton, { icon: following ? 'bell' : 'bell-off', label: following ? tr('Stop following') : tr('Follow'), onClick: follow }), bar: 'div', barProps: { style: header } },
      narrow ? h(ToolbarButton, { icon: 'arrow-left', label: tr('Back'), compact: true, onClick: onClose }) : null,
      h('span', { style: { flex: 1, fontWeight: 600, fontSize: 15 } }, tr('Thread')),
      h(ToolbarButton, { icon: following ? 'bell' : 'bell-off', label: following ? tr('Stop following') : tr('Follow'), active: following, compact: true, onClick: follow }),
      narrow ? null : h(ToolbarButton, { icon: 'x', label: tr('Close the thread'), compact: true, onClick: onClose })),
    h(DropZone, { onFiles: may?.thread && may.attach ? takeFiles(services, draftKey(roomId, threadId)) : undefined, style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
      h(Messages, { server, services, roomId, threadId, at, unread: root?.unread, narrow, onReply: setReply, onPerson, empty: { icon: 'message-circle', title: tr('Nothing here yet') } }),
      h(MessageBox, { server, services, roomId, threadId, placeholder: tr('Reply in the thread'), narrow, reply, onCancelReply: () => setReply(null), threadSlow: root?.slow })));
}
