// A room or direct message (SPEC 7.1): its messages and the message box. The caller keys
// it by room, so each conversation starts afresh.
import { createElement as h, useState } from 'react';
import { DropZone } from './compose-files.js';
import { draftKey, MessageBox, takeFiles } from './message-box.js';
import { Messages } from './messages.js';
import { useRoom } from './room.js';
import { tr } from '../lib/i18n.js';
import { season } from './seasons.js';

export function Conversation({ server, services, roomId, name, about, direct, unread, narrow, at, onOpenThread, onPerson }) {
  const [reply, setReply] = useState(null);
  const may = useRoom(server, roomId)?.may;
  return h(DropZone, { onFiles: may?.post && may.attach ? takeFiles(services, draftKey(roomId)) : undefined, style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
    // The wall behind the bubbles; the message box lies on it too.
    h('div', { className: 'chat-wall', style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', ...season() } },
    h(Messages, { server, services, roomId, name, about, unread, narrow, at, onReply: setReply, onOpenThread, onPerson }),
    h(MessageBox, { server, services, roomId, placeholder: tr('Message {0}', direct ? name : `#${name}`), narrow, reply, onCancelReply: () => setReply(null) })));
}
