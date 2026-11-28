// A room or direct message (SPEC 7.1): its messages and the message box. The caller keys
// it by room, so each conversation starts afresh.
import { createElement as h, useState } from 'react';
import { MessageBox } from './message-box.js';
import { Messages } from './messages.js';

export function Conversation({ server, services, roomId, name, direct, unread, narrow, onOpenThread }) {
  const [reply, setReply] = useState(null);
  return h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
    h(Messages, { server, services, roomId, unread, narrow, onReply: setReply, onOpenThread }),
    h(MessageBox, { server, services, roomId, placeholder: `Message ${direct ? name : `#${name}`}`, narrow, reply, onCancelReply: () => setReply(null) }));
}
