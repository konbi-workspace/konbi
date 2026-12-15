// Administration (SPEC 7.1, 8 M5), in the conversation's place: the administrator
// powers' switch, then a tab for each section one may manage: its list here, and what is
// edited beside it (admin-<section>.js).
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, Checkbox, EmptyState, InfoBar, Tabs } from '@plugin-host/ui';
import { privilegedPrompt, roleName } from '../lib/admin.js';
import { getApi } from '../lib/host.js';
import { adminPath } from '../lib/route.js';
import { timeLabel } from '../lib/timeline.js';
import { BotList, BotsPanel } from './admin-bots.js';
import { failed } from './admin-form.js';
import { InviteList, InvitesPanel } from './admin-invites.js';
import { EventList, EventsPanel, JobList, JobsPanel } from './admin-log.js';
import { MemberList, MembersPanel } from './admin-members.js';
import { ModerationPanel, SuspensionList } from './admin-moderation.js';
import { RoleList, RolesPanel } from './admin-roles.js';
import { RoomList, RoomsPanel } from './admin-rooms.js';
import { ServerPage } from './admin-server.js';
import { SystemPage } from './admin-system.js';
import { Screen } from './screen.js';
import { tr } from '../lib/i18n.js';

const SECTIONS = {
  rooms: { label: tr('Rooms'), List: RoomList, Panel: RoomsPanel },
  roles: { label: tr('Roles'), List: RoleList, Panel: RolesPanel },
  members: { label: tr('Members'), List: MemberList, Panel: MembersPanel },
  moderation: { label: tr('Moderation'), List: SuspensionList, Panel: ModerationPanel },
  bots: { label: tr('Bots'), List: BotList, Panel: BotsPanel },
  invites: { label: tr('Invites'), List: InviteList, Panel: InvitesPanel },
  server: { label: tr('Server'), List: ServerPage },
  system: { label: tr('System'), List: SystemPage },
  events: { label: tr('Events'), List: EventList, Panel: EventsPanel },
  jobs: { label: tr('Jobs'), List: JobList, Panel: JobsPanel },
};

/** `mode`: lib/admin.js privilege(). */
export function PrivilegeBar({ server, mode }) {
  const [left, setLeft] = useState([]);                   // roles not to turn on
  const [busy, setBusy] = useState(false);
  if (!mode.active && !mode.available) return null;
  const set = (active, roles) => {
    setBusy(true);
    server.setPrivilegedMode(active, roles)
      .catch((error) => failed(active ? tr('Administrator powers couldn’t be turned on.') : tr('Administrator powers couldn’t be turned off.'), error))
      .finally(() => setBusy(false));
  };
  if (mode.active) {
    return h('div', { 'data-testid': 'powers', 'data-on': 'true' }, h(InfoBar, { compact: true, tone: 'warning', icon: 'shield-check', title: mode.until ? tr('Administrator powers are on until {0}.', timeLabel(new Date(mode.until))) : tr('Administrator powers are on.') },
      h(Button, { size: 'sm', variant: 'secondary', busy, onClick: () => set(false) }, tr('Turn off'))));
  }
  const chosen = mode.roles.filter((r) => !left.includes(r));
  const turnOn = async () => {
    const sure = await getApi().ui.confirm({ ...privilegedPrompt(chosen), confirmLabel: tr('Turn on') });
    if (sure) set(true, chosen.length ? chosen : undefined);
  };
  return h('div', { 'data-testid': 'powers' }, h(InfoBar, { compact: true, tone: 'info', icon: 'shield', title: tr('Administrator powers are off.') },
    mode.roles.length > 1 ? mode.roles.map((r) => h(Checkbox, { key: r, label: roleName(r), checked: !left.includes(r), disabled: busy, onChange: (on) => setLeft(on ? left.filter((x) => x !== r) : [...left, r]) })) : null,
    h(Button, { size: 'sm', busy, disabled: mode.roles.length > 0 && !chosen.length, onClick: turnOn }, tr('Turn on'))));
}

/**
 * `access`: lib/admin.js adminAccess(); `mode`: privilege(); `layout`: what the menu
 * shows, as a text that changes when it does.
 */
export function Administration(props) {
  const { server, route, access, mode, narrow, onMenu, show } = props;
  const section = access.sections.includes(route.section) ? route.section : access.sections[0];
  // A narrow window shows part of the tabs: the chosen one among them.
  const tabs = useRef(null);
  useEffect(() => {
    tabs.current?.querySelector('[role=tab][aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [section, access.sections.length]);
  const toolbar = h('div', { style: { flex: 'none' } },
    h(PrivilegeBar, { server, mode }),
    access.sections.length > 1 ? h('div', { ref: tabs, style: { padding: '0 8px' } },
      h(Tabs, { label: tr('Administration'), value: section, tabs: access.sections.map((id) => ({ id, label: SECTIONS[id].label })), onChange: (to) => show(adminPath(to)) })) : null);
  return h(Screen, { title: tr('Administration'), narrow, onMenu, toolbar },
    section ? h(SECTIONS[section].List, { key: section, ...props })
      : h(EmptyState, mode.available && !mode.active ? { icon: 'shield', title: tr('Turn on administrator powers'), description: tr('Managing the server needs them.') }
        : { icon: 'lock', title: tr('Nothing to manage here'), description: tr('Your account may not manage this server.') }));
}

/** The panel `route.edit` names, of `route.section`. */
export const AdminPanel = (props) => h(SECTIONS[props.route.section].Panel, props);
