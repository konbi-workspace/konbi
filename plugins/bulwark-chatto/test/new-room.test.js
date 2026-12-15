// A room made by anyone.
import { describe, expect, it, vi } from 'vitest';
import { createRoom } from '../src/lib/new-room.js';
import { newRoomPath, parsePath } from '../src/lib/route.js';

describe('a new room', () => {
  it('has an address, with the group it was asked from', () => {
    expect(parsePath(newRoomPath())).toEqual({ page: 'chat', view: 'new-room' });
    expect(parsePath(newRoomPath('G 1'))).toEqual({ page: 'chat', view: 'new-room', group: 'G 1' });
  });
  it('is made in its group, open to join, and joined', async () => {
    const rooms = { createRoom: vi.fn(async () => ({ id: 'R1' })), joinRoom: vi.fn(async () => {}) };
    expect(await createRoom(rooms, { name: ' Site ', description: ' Works ', group: 'G1' })).toBe('R1');
    expect(rooms.createRoom.mock.calls[0][0]).toMatchObject({ name: 'Site', description: 'Works', groupId: 'G1', universal: false });
    expect(rooms.joinRoom).toHaveBeenCalledWith('R1');
  });
  it('opens even when joining fails, and not when creating does', async () => {
    expect(await createRoom({ createRoom: async () => ({ id: 'R2' }), joinRoom: async () => { throw new Error('already'); } }, { name: 'a', description: '', group: 'G' })).toBe('R2');
    const joinRoom = vi.fn();
    await expect(createRoom({ createRoom: async () => { throw new Error('taken'); }, joinRoom }, { name: 'a', description: '', group: 'G' })).rejects.toThrow('taken');
    expect(joinRoom).not.toHaveBeenCalled();
  });
});
