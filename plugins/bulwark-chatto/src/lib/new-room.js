// Creating a room as anyone: made in a group, then joined by who made it.
import { DEFAULT_THREADING } from './admin.js';

/** The new room's id. `rooms`: the services' room calls. */
export async function createRoom(rooms, { name, description, group }) {
  const room = await rooms.createRoom({ name: name.trim(), description: description.trim(), groupId: group, universal: false, threadingMode: DEFAULT_THREADING });
  // Made all the same when joining fails: the room then offers to be joined.
  await Promise.resolve(rooms.joinRoom(room.id)).catch(() => {});
  return room.id;
}
