// The webmail's Settings → Add-ons → Chat: all of one's settings of Chat.
import { createElement as h, useEffect, useState } from 'react';
import { Loading } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { sidebar } from '../lib/rooms.js';
import { parsePath } from '../lib/route.js';
import { takeSettingsPath } from '../lib/settings-link.js';
import { callActions, useHostCall } from './calls.js';
import { useReactive, useSubscription } from './hooks.js';
import { Problem, useServer } from './server.js';
import { Settings } from './settings.js';
import { tr } from '../lib/i18n.js';

const NOBODY = { subscribe: () => () => {} };

export function SettingsSection() {
  const { server, services, problem, retry } = useServer();
  const [route, setRoute] = useState(null);
  useEffect(() => { void takeSettingsPath(getApi().storage).then((path) => setRoute(parsePath(path))); }, []);
  // Names and pictures come after the list.
  useSubscription(services?.people ?? NOBODY, () => services?.people.addresses);
  useSubscription(services?.avatars ?? NOBODY, () => services?.avatars.version());
  const data = useReactive(() => {
    if (!server) return null;
    // The places the notification rules can be set for.
    const all = sidebar({ rooms: server.roomList.rooms, groups: server.roomList.roomGroups, viewerId: server.viewerId, unread: () => false, counts: server.notifications.roomUnreadCounts, important: server.notifications.roomImportantUnreadCounts });
    return { loading: server.roomList.isLoading, all };
  }, [server]);
  const { host, refresh } = useHostCall('');

  if (problem) return h(Problem, { problem, retry });
  if (!route || !data || data.loading) return h(Loading, { label: tr('Reading your settings') });
  return h(Settings, { server, services, route, all: data.all, show: (to) => setRoute(parsePath(to)),
    onDevices: host.available ? callActions(services, refresh).settings : undefined });
}
