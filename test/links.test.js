import { describe, expect, it } from 'vitest';
import { chatLink } from '../src/lib/links.js';

const WEB = 'https://chat.example:8443';
const ROOM = 'R8rLgzhPkYja7Gs';
const EVENT = 'EabcdefghijklmN';
const read = (path) => chatLink(`${WEB}${path}`, WEB);

describe('links to places in Chat', () => {
  it('reads the server, rooms, people and messages', () => {
    for (const path of ['', '/', '/chat/-', '/chat/-/']) expect(read(path), path).toEqual({ kind: 'server' });
    expect(read(`/chat/-/${ROOM}`)).toEqual({ kind: 'room', roomId: ROOM });
    expect(read('/chat/-/user/U1')).toEqual({ kind: 'user', userId: 'U1' });
    expect(read(`/chat/-/${ROOM}/m/${EVENT}`)).toEqual({ kind: 'message', roomId: ROOM, messageId: EVENT });
    expect(read(`/chat/-/${ROOM}/${EVENT}/m/${EVENT}`)).toEqual({ kind: 'message', roomId: ROOM, threadId: EVENT, messageId: EVENT });
    expect(read(`/chat/-/user/U1/m/${EVENT}`)).toEqual({ kind: 'message', userId: 'U1', messageId: EVENT });
    expect(chatLink(`/chat/-/${ROOM}`, WEB)).toEqual({ kind: 'room', roomId: ROOM });
  });
  it('knows nothing else', () => {
    for (const path of ['/settings', `/chat/other.example/${ROOM}`, '/chat/-/nothing', `/chat/-/${ROOM}/${EVENT}`, `/chat/-/${ROOM}?x=1`, `/chat/-/${ROOM}#x`,
      `/chat/-/${ROOM}%2Fm%2F${EVENT}`, `/chat/-/${ROOM}/m/nothing`, '/chat/-/user', '/chat/-/%E0%A4%A']) expect(read(path), path).toBeNull();
    for (const address of [`https://other.example/chat/-/${ROOM}`, `//other.example/chat/-/${ROOM}`, `https://a:b@chat.example:8443/chat/-/${ROOM}`, 'mailto:a@chat.example', 'javascript:alert(1)', 'chat/-']) {
      expect(chatLink(address, WEB), address).toBeNull();
    }
    expect(chatLink(`${WEB}/chat/-`, null)).toBeNull();
  });
});
