import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { Conversation } from '../src/ui/conversation.js';

vi.mock('../src/ui/compose-files.js', () => ({ DropZone: ({ children }) => children }));
vi.mock('../src/ui/message-box.js', () => ({ MessageBox: () => null, draftKey: () => '', takeFiles: () => null }));
vi.mock('../src/ui/messages.js', () => ({ Messages: () => null }));
vi.mock('../src/ui/room.js', () => ({ useRoom: () => null }));
vi.mock('../src/lib/i18n.js', () => ({ tr: (s) => s }));

afterEach(() => vi.useRealTimers());

it('snows behind a conversation in December', () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 18) });
  expect(renderToStaticMarkup(h(Conversation, { roomId: 'r', name: 'n' }))).toContain('data:image/svg+xml');
});
