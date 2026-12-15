// TALK's meetings page: start one, make a link to send, join by link or name, and come
// back to the last ones. The meeting itself opens in the webmail's window.
import { createElement as h, useCallback, useEffect, useState } from 'react';
import { Button, EmptyState, Icon, Input, Loading, ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { copy } from './admin-form.js';
import { forgetMeeting, meetingServer, newMeetingLink, openMeeting, recentMeetings, requestFor } from '../lib/meetings.js';
import { listTime, timeLabel } from '../lib/timeline.js';
import { useWidth, NARROW } from './hooks.js';
import { RoomFace } from './chat-list.js';
import { ChatTabs } from './chat-tabs.js';
import { line, mix, muted, plainButton } from './parts.js';
import { tr } from '../lib/i18n.js';

const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };

function Action({ icon, label, hint, onClick }) {
  const [over, setOver] = useState(false);
  return h('button', { type: 'button', onClick, onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false),
    style: { ...plainButton, display: 'flex', alignItems: 'center', gap: 12, width: '100%', boxSizing: 'border-box', padding: '10px 12px', background: over ? mix('--color-muted', 55) : 'transparent' } },
  h('span', { style: { width: 46, height: 46, borderRadius: 23, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--color-success)', color: '#fff' } }, h(Icon, { name: icon, size: 'lg' })),
  h('span', { style: { minWidth: 0 } }, h('div', { style: { fontWeight: 600, fontSize: 15 } }, label), h('div', { style: { ...clip, fontSize: 13, color: muted } }, hint)));
}

export function MeetingsPage() {
  const narrow = useWidth() < NARROW;
  const [list, setList] = useState(null);                 // null: not read yet
  const [base, setBase] = useState('');
  const [typed, setTyped] = useState('');
  const [made, setMade] = useState('');
  const failed = () => getApi().toast.error(tr('The meeting couldn’t be opened.'));
  const read = useCallback(() => recentMeetings(getApi()).then(setList).catch(() => setList(false)), []);
  useEffect(() => { void read(); meetingServer(getApi()).then(setBase); }, []);
  const open = (request, title) => openMeeting(getApi(), request, title).then(read).catch(failed);
  const create = () => newMeetingLink(getApi(), tr('Meeting')).then((address) => { setMade(address); void copy(address); return read(); }).catch(failed);
  const join = (e) => {
    e.preventDefault();
    const request = requestFor(typed, base);
    if (!request) { getApi().toast.error(tr('This isn’t one of our meetings’ links.')); return; }
    setTyped('');
    void open(request, request.name);
  };
  const when = (at) => { const date = new Date(at * 1000); const day = listTime(date); return day === timeLabel(date) ? day : `${day}, ${timeLabel(date)}`; };
  // A room's meeting goes back to the same room: the server knows it by its full name.
  const again = (m) => open({ name: m.room }, m.title);

  const column = h('nav', { 'aria-label': tr('Calls'), style: { width: narrow ? '100%' : 256, flex: narrow ? 1 : '0 0 256px', display: 'flex', flexDirection: 'column', background: 'var(--color-secondary, var(--color-background))', borderInlineEnd: narrow ? 0 : line, minWidth: 0 } },
    h('div', { style: { display: 'flex', alignItems: 'center', height: 56, boxSizing: 'border-box', flex: 'none', padding: '0 8px', borderBottom: line } }, h(ChatTabs, { on: 'meetings' })),
    h('div', { style: { flex: 1, overflowY: 'auto' } },
      h(Action, { icon: 'phone', label: tr('New call'), hint: tr('Start now'), onClick: () => open({}, tr('Meeting')) }),
      h(Action, { icon: 'link', label: tr('Create a meeting link'), hint: tr('To send by mail or message'), onClick: create }),
      made ? h('div', { 'data-testid': 'meeting-link', style: { margin: '0 12px 8px', padding: 10, borderRadius: 8, background: mix('--color-muted', 70), fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 } },
        h('span', { style: { flex: 1, minWidth: 0, overflowWrap: 'anywhere', userSelect: 'all' } }, made),
        h(ToolbarButton, { icon: 'copy', label: tr('Copy link'), compact: true, onClick: () => copy(made) })) : null,
      h('form', { onSubmit: join, style: { display: 'flex', gap: 8, padding: '6px 12px 10px' } },
        h('div', { style: { flex: 1, minWidth: 0 } }, h(Input, { value: typed, onChange: (e) => setTyped(e.target.value), placeholder: tr('A link or a name'), 'aria-label': tr('A link or a name') })),
        h(Button, { type: 'submit', variant: 'outline', disabled: !typed.trim() }, tr('Join'))),
      h('div', { style: { padding: '10px 16px 4px', fontWeight: 600, fontSize: 13, color: muted } }, tr('Recent calls')),
      list === null ? h(Loading, { label: tr('Loading') })
        : !list || !list.length ? h('p', { style: { padding: '4px 16px', margin: 0, color: muted, fontSize: 13 } }, list ? tr('Your calls will be listed here.') : tr('The list couldn’t be read.'))
          : list.map((m) => h('div', { key: m.room, 'data-meeting': m.room, style: { display: 'flex', alignItems: 'center', gap: 12, padding: '0 12px', height: 66 } },
            h(RoomFace, { id: m.room, icon: 'phone' }),
            h('span', { style: { flex: 1, minWidth: 0 } }, h('div', { style: { ...clip, fontWeight: 500, fontSize: 15 } }, m.title), h('div', { style: { fontSize: 12.5, color: muted } }, when(m.at))),
            h(ToolbarButton, { icon: 'copy', label: tr('Copy link'), compact: true, onClick: () => copy(m.invite) }),
            h(ToolbarButton, { icon: 'phone', label: tr('Join {0}', m.title), compact: true, onClick: () => again(m) }),
            h(ToolbarButton, { icon: 'trash', label: tr('Remove from the list'), compact: true, onClick: () => forgetMeeting(getApi(), m.room).then(setList).catch(() => getApi().toast.error(tr('It couldn’t be removed.'))) })))));

  return h('div', { 'data-testid': 'meetings', style: { display: 'flex', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)', fontSize: 14 } },
    column,
    narrow ? null : h('div', { style: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' } },
      h(EmptyState, { icon: 'phone', title: tr('Video calls'), description: tr('Guests only need the link; they wait until one of you is there.') })));
}
