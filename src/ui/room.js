// What a conversation and its thread share about a room.
import { useMemo } from 'react';
import { permissions, Threading } from '../lib/actions.js';
import * as view from '../lib/view.js';
import { useReactive, useSubscription } from './hooks.js';

/** The viewer's permissions and the room's rules, live. Undefined until first read. */
export function useRoom(server, roomId) {
  return useReactive(() => {
    const summary = server.roomList.rooms.find((r) => r.id === roomId);
    return {
      may: permissions(server.projection.rooms.get(roomId)?.viewerState),
      threading: summary?.threadingMode ?? Threading.ENABLED,
      slowUntil: summary?.slowModeNextPostAt ?? null,
      membership: summary?.showMembershipEvents !== false,
    };
  }, [server, roomId]);
}

/** who(id, actor, known): a person to draw, as they are now. */
export function useWho(server, services) {
  const addresses = useSubscription(services.people, () => services.people.addresses);
  return useMemo(() => (id, actor, known) => {
    // One's own first message is on its way before any window knows its writer.
    const now = known ?? server.projection.users.get(id)?.user ?? (id === server.viewerId ? server.viewerUser : undefined);
    return view.person(id, now ? { ...actor, ...now, deleted: actor?.deleted } : actor, { addresses, presence: server.presence.get(id) });
  }, [server, addresses]);
}
