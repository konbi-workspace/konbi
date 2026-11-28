// Notification rules, laid out as the app's own settings: what notifies, per cause,
// everywhere or at one place.
import { createElement as h, useEffect, useState } from 'react';
import { Button, EmptyState, Loading, Select, SettingRow, ToolbarButton } from '@plugin-host/ui';
import { createNotificationAPI } from '@chatto/client/api/notifications';
import { getApi } from '../lib/host.js';
import { causes, choice, places, saved } from '../lib/rules.js';
import { Screen, Toolbar } from './screen.js';
import { muted } from './parts.js';

/** `all`: the menu's rooms (lib/rooms.js sidebar); `route.scope`: the place shown. */
export function Rules({ server, route, all, narrow, onMenu, show }) {
  const list = places(all.groups, [...all.direct, ...(all.hidden ?? [])]);
  const place = list.find((p) => p.scope.kind === route.scope.kind && p.scope.id === route.scope.id) ?? null;
  const key = place?.value;
  const [read, setRead] = useState({ key: null, policy: null, error: false });
  const [saving, setSaving] = useState(null);             // the cause being saved
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!place) return undefined;
    let live = true;
    server.connection.getAPI(createNotificationAPI).getScopedNotificationPolicy(place.scope)
      .then((policy) => { if (live) setRead({ key, policy, error: false }); })
      .catch(() => { if (live) setRead({ key, policy: null, error: true }); });
    return () => { live = false; };
  }, [key, attempt]);
  const change = (field, value) => {
    setSaving(field);
    server.connection.getAPI(createNotificationAPI).updateScopedNotificationPolicy(place.scope, { [field]: saved(value) })
      .then((policy) => setRead((r) => (r.key === key ? { key, policy, error: false } : r)))
      .catch(() => getApi().toast.error('That couldn’t be saved.'))
      .finally(() => setSaving(null));
  };

  let body;
  if (!place) body = h(EmptyState, { icon: 'bell', title: 'This conversation isn’t in your list' });
  else if (read.key !== key) body = h(Loading, { label: 'Reading the rules' });
  else if (read.error) body = h(EmptyState, { icon: 'alert-triangle', title: 'The rules couldn’t be read', actions: h(Button, { icon: 'refresh', onClick: () => { setRead({ key: null }); setAttempt((n) => n + 1); } }, 'Retry') });
  else {
    body = h('div', { style: { maxWidth: 640, padding: '4px 16px 24px' } },
      causes({ kind: place.scope.kind, direct: place.direct }).map(({ field, label }) => {
        const { value, options } = choice(read.policy, field, place.scope.kind);
        return h(SettingRow, { key: field, label, htmlFor: `rule-${field}` },
          h(Select, { id: `rule-${field}`, value, options, disabled: saving === field, onChange: (next) => change(field, next) }));
      }),
      h('p', { style: { margin: '16px 0 0', fontSize: 12, color: muted } }, 'These rules follow you to every device. Push to a closed webmail comes with a later version.'));
  }

  return h(Screen, { title: 'Notification rules', narrow, onMenu,
    actions: h(ToolbarButton, { icon: 'arrow-left', label: 'Notifications', compact: narrow, onClick: () => show('notifications') }),
    toolbar: h(Toolbar, null, h(Select, { 'aria-label': 'Where', value: place?.value ?? '', options: (place ? list : [{ value: '', label: 'Choose a place' }, ...list]).map(({ value, label }) => ({ value, label })),
      onChange: (v) => { const to = list.find((p) => p.value === v); if (to) show(to.path); } })),
  }, body);
}
