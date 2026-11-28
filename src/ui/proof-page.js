// M0 proof: rooms, one room's messages and a send box, driven by @chatto/client.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { effect } from '@chatto/client/reactivity';
import { RoomService } from '@chatto/client/types';
import { getApi } from '../lib/host.js';
import { openSession, signedIn } from '../lib/session.js';
import { renderMessage } from '../lib/markdown.js';

/** The library's reactive value as React state. */
function useReactive(read, deps) {
  const [, setVersion] = useState(0);
  const value = useRef(undefined);
  useEffect(() => effect(() => { value.current = read(); setVersion((v) => v + 1); }), deps);
  return value.current;
}

export function ProofPage() {
  const [server, setServer] = useState(null);
  const [problem, setProblem] = useState('');
  const [room, setRoom] = useState(null);
  const [text, setText] = useState('');
  const [log, setLog] = useState([]);
  const note = (line) => setLog((all) => [...all.slice(-29), `${new Date().toISOString().slice(11, 19)} ${line}`]);

  useEffect(() => {
    openSession(getApi(), note)
      .then(async (s) => { setServer(s.server); const me = await signedIn(s.server); note(`signed in as ${me.viewerId}`); s.server.onEvent((e) => note(`event: ${e.event?.case ?? 'unknown'}`)); })
      .catch((e) => setProblem(String(e?.message || e)));
  }, []);

  const state = useReactive(() => (server ? {
    status: server.connection.realtimeConnectionStatus ?? server.status,
    me: server.viewerUser?.displayName ?? server.viewerUser?.login ?? '',
    rooms: server.roomList.rooms.map((r) => ({ id: r.id, name: r.name, member: r.viewerIsMember })),
  } : null), [server]);

  async function join() {
    try { await server.service(RoomService).joinRoom({ roomId: room }); note('joined'); await store.refetchAll(); } catch (e) { note(`join: ${e.message}`); }
  }
  const member = state?.rooms.find((r) => r.id === room)?.member;
  const store = server && room ? server.rooms.messages(room) : null;
  useEffect(() => { store?.refetchAll().catch((e) => note(`timeline: ${e.message}`)); }, [store]);
  const messages = useReactive(() => (store ? store.events.map((e) => ({ id: e.id, who: e.actor?.displayName ?? e.actorId ?? '', body: e.event?.body ?? null })).filter((m) => m.body) : []), [store]);

  async function send(ev) {
    ev.preventDefault();
    if (!text.trim() || !room) return;
    try { await server.postMessage({ roomId: room }, text.trim()); setText(''); } catch (e) { note(`send: ${e.message}`); }
  }

  const openLink = (url) => Promise.resolve(getApi().ui.openExternalUrl(url)).catch((e) => note(`link: ${e.message}`));
  const box = { border: '1px solid var(--color-border)', borderRadius: 8, padding: 12, overflow: 'auto' };
  if (problem) return h('div', { 'data-testid': 'problem', style: { padding: 24 } }, problem);
  return h('div', { style: { display: 'flex', gap: 12, padding: 12, height: '100%', boxSizing: 'border-box', color: 'var(--color-foreground)', fontSize: 14 } },
    h('div', { style: { ...box, width: 220 } },
      h('div', { 'data-testid': 'status' }, `${state?.me || '…'} · ${state?.status ?? 'starting'}`),
      (state?.rooms ?? []).map((r) => h('button', { key: r.id, 'data-testid': 'room', onClick: () => setRoom(r.id), style: { display: 'block', padding: 6, fontWeight: room === r.id ? 700 : 400 } }, `# ${r.name}`))),
    h('div', { style: { ...box, flex: 1, display: 'flex', flexDirection: 'column', gap: 6 } },
      h('div', { style: { flex: 1, overflow: 'auto' } }, (messages ?? []).map((m) => h('div', { key: m.id, 'data-testid': 'message', style: { marginBottom: 8 } }, h('b', null, `${m.who}: `), h('div', null, renderMessage(m.body, { openLink }))))),
      room && member === false && h('button', { 'data-testid': 'join', type: 'button', onClick: join }, 'Join this room'),
      h('form', { onSubmit: send, style: { display: 'flex', gap: 6 } },
        h('textarea', { 'data-testid': 'compose', value: text, rows: 2, onChange: (e) => setText(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter' && !e.shiftKey) send(e); }, placeholder: 'Message', style: { flex: 1, padding: 6, border: '1px solid var(--color-border)', borderRadius: 6, background: 'transparent' } }),
        h('button', { 'data-testid': 'send', type: 'submit', disabled: !room }, 'Send'))),
    h('pre', { 'data-testid': 'log', style: { ...box, width: 320, fontSize: 11, whiteSpace: 'pre-wrap', margin: 0 } }, log.join('\n')));
}
