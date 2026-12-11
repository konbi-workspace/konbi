// Places in Chat that a message links to (SPEC 6.5): drawn as a pill with their name, and
// opened inside the app. Only what is already known here is recognised.
import { createElement as h, useMemo, useRef } from 'react';
import { Icon } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { chatLink } from '../lib/links.js';
import { DM, direct } from '../lib/rooms.js';
import { useReactive, useSubscription } from './hooks.js';
import { Face } from './parts.js';
import { tr } from '../lib/i18n.js';

/**
 * entity(address) for renderMessage. `jump(id)` shows a message of the timeline on screen,
 * `find(id)` gives one of its events.
 */
export function usePlaces({ server, services, who, roomId, threadId, jump, find }) {
  const web = useSubscription(services.people, () => services.people.web);
  // A new function when a name a pill could show has changed, so that messages redraw.
  const names = useReactive(() => [server.serverInfo.name,
    ...server.roomList.rooms.map((r) => `${r.id} ${r.name} ${(r.members ?? []).map((m) => m.displayName).join()}`),
    ...[...(server.projection.users.values?.() ?? [])].map((u) => u?.user?.displayName)].join('\n'), [server]);
  const here = useRef(null);
  here.current = { jump, find };

  return useMemo(() => (address) => {
    const to = chatLink(address, web);
    if (!to) return null;
    const open = (path) => getApi().ui.openPage('chat', path);
    const place = (icon, label, go) => ({ address: new URL(address, web).href, icon, label, open: go });
    const symbol = (name) => h(Icon, { name, size: 'xs' });
    if (to.kind === 'server') return place(symbol('messages'), server.serverInfo.name || 'Chat', () => open(''));
    const rooms = server.roomList.rooms;
    let room = null;
    let user = null;
    if (to.userId) {
      user = to.userId === server.viewerId ? server.viewerUser : server.projection.users.get(to.userId)?.user;
      if (!user || user.deleted) return null;
      room = rooms.find((r) => r.type === DM && direct(r, server.viewerId).people.map((m) => m.id).join() === to.userId) ?? null;
    } else {
      room = rooms.find((r) => r.id === to.roomId) ?? null;
      if (!room) return null;
    }
    if (to.kind === 'user') {
      const person = who(to.userId, user, user);
      return place(h(Face, { person, size: 'xs' }), person.name, () => {
        if (room) return open(`r/${room.id}`);
        // Starts the direct message, or gives the one there is.
        return services.rooms.startDM([to.userId]).then((started) => open(`r/${started.id}`))
          .catch(() => getApi().toast.error(tr('The direct message couldn’t be opened.')));
      });
    }
    const name = !room ? null : room.type === DM ? direct(room, server.viewerId).name : `#${room.name}`;
    if (to.kind === 'room') {
      if (room.type === DM) return place(symbol('user'), name, () => open(`r/${room.id}`));
      return place(symbol('hash'), room.name, () => open(`r/${room.id}`));
    }
    if (!room) return null;
    const event = room.id === roomId ? here.current.find(to.messageId) : null;
    const author = event?.actorId ? who(event.actorId, event.actor).name : null;
    return place(symbol('message'), author ? tr('Message from {0}', author) : tr('Message in {0}', name), () => {
      if (room.id === roomId && (to.threadId ?? null) === (threadId ?? null)) return here.current.jump(to.messageId);
      return open(`r/${room.id}${to.threadId ? `/t/${to.threadId}` : ''}/m/${to.messageId}`);
    });
  }, [server, services, who, roomId, threadId, web, names]);
}
