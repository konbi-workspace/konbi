// What a conversation and its thread share about a room.
import { useMemo } from 'react';
import { roomRules } from '../lib/actions.js';
import * as view from '../lib/view.js';
import { useReactive, useSubscription } from './hooks.js';

/** The viewer's permissions and the room's rules, live. Undefined until first read. */
export function useRoom(server, roomId) {
  return useReactive(() => roomRules(server.projection.rooms.get(roomId)), [server, roomId]);
}

/** who(id, actor, known): a person to draw, as they are now. */
export function useWho(server, services) {
  const addresses = useSubscription(services.people, () => services.people.addresses);
  const pictures = useSubscription(services.avatars, services.avatars.version);
  return useMemo(() => (id, actor, known) => {
    // One's own first message is on its way before any window knows its writer.
    const now = known ?? server.projection.users.get(id)?.user ?? (id === server.viewerId ? server.viewerUser : undefined);
    const user = now ? { ...actor, ...now, deleted: actor?.deleted } : actor;
    return view.person(id, user, { addresses, presence: server.presence.get(id), picture: services.avatars.address(user?.avatarUrl) });
  }, [server, addresses, pictures]);
}
