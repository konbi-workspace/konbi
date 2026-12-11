// One's settings (SPEC 8, M3), on Chat's page of the webmail's Settings and laid out as the
// webmail's own: titled sections, a label with its control beside it, saved as chosen.
// One's name, picture and account are not set here (since 0.5.2).
import { createElement as h, useEffect, useState } from 'react';
import { Loading, Section, Select, SettingRow, Switch, Tabs } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { SEND_MODES, TIME_FORMATS, timePreference } from '../lib/preferences.js';
import { SETTINGS, settingsPath } from '../lib/route.js';
import { dateTimeLabel, setTimePreference } from '../lib/timeline.js';
import { VoiceSettings } from './calls.js';
import { useReactive, useSubscription } from './hooks.js';
import { Rules } from './rules.js';
import { muted } from './parts.js';
import { tr } from '../lib/i18n.js';

const LABELS = { notifications: tr('Notifications'), composer: tr('Writing'), time: tr('Time'), voice: tr('Voice and video') };

const failed = (text, error) => getApi().toast.error(error?.rawMessage ? `${text} ${error.rawMessage}` : text);
const note = (text) => h('p', { style: { margin: '6px 0 0', fontSize: 12, color: muted } }, text);

/** Keeps what the server answered as one's own account data. */
const keep = (server, change) => server.currentUser.update(server.viewerId, () => change);

function Writing({ services }) {
  const value = useSubscription(services.composer, () => services.composer.get());
  const set = (send) => services.composer.set({ send }).catch(() => getApi().toast.error(tr('That couldn’t be saved.')));
  return h(Section, { title: tr('Writing'), description: tr('Kept in this browser.') },
    h(SettingRow, { label: tr('Send a message with'), htmlFor: 'send-with', description: value.send === 'enter' ? tr('Shift + Enter starts a new line.') : tr('Enter starts a new line.') },
      h(Select, { id: 'send-with', value: value.send, options: SEND_MODES, onChange: set })),
    note(tr('On a phone, Enter starts a new line either way.')));
}

const deviceZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;

function Time({ server, services, me }) {
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const timer = setInterval(() => tick((n) => n + 1), 15_000); return () => clearInterval(timer); }, []);
  const settings = me.settings ?? { timeFormat: 1 };
  const zones = Intl.supportedValuesOf?.('timeZone') ?? [];
  // A zone chosen elsewhere, under a name this browser doesn't list.
  const all = settings.timezone && !zones.includes(settings.timezone) ? [settings.timezone, ...zones] : zones;
  const save = (change) => {
    setBusy(true);
    services.account.updateSettings(change)
      .then((next) => { setTimePreference(timePreference(next)); keep(server, { settings: next }); })
      .catch((error) => failed(tr('That couldn’t be saved.'), error))
      .finally(() => setBusy(false));
  };
  return h(Section, { title: tr('Time'), description: tr('These choices follow you to every device.') },
    h(SettingRow, { label: tr('Time zone'), htmlFor: 'zone', description: tr('Now: {0}', dateTimeLabel(new Date())) },
      h(Select, { id: 'zone', value: settings.timezone ?? '', disabled: busy, onChange: (zone) => save({ timezone: zone || null }),
        options: [{ value: '', label: tr('This device’s ({0})', deviceZone()) }, ...all.map((zone) => ({ value: zone, label: zone }))] })),
    h(SettingRow, { label: tr('Time format'), htmlFor: 'format' },
      h(Select, { id: 'format', value: String(settings.timeFormat > 1 ? settings.timeFormat : 1), disabled: busy, options: TIME_FORMATS, onChange: (format) => save({ timeFormat: Number(format) }) })),
    settings.shareTimezone === undefined ? null
      : h(SettingRow, { label: tr('Show your local time'), htmlFor: 'share', description: settings.timezone ? tr('Others see it, and your time zone, on your profile.') : tr('Choose a time zone first.') },
        h(Switch, { id: 'share', label: tr('Show your local time'), checked: !!settings.shareTimezone, disabled: busy || (!settings.timezone && !settings.shareTimezone), onChange: (on) => save({ shareTimezone: on }) })));
}

/**
 * `route.tab` is one of SETTINGS; `all`: the menu's rooms, for the notification rules.
 * `onDevices`: opens the webmail's voice and video settings, where it has calls.
 */
export function Settings({ server, services, route, all, show, onDevices }) {
  const me = useReactive(() => {
    const user = server.viewerUser;
    return user && { ...user, settings: user.settings && { ...user.settings } };
  }, [server]);
  const offered = SETTINGS.filter((id) => id !== 'voice' || onDevices);
  const tab = offered.includes(route.tab) ? route.tab : offered[0];
  const tabs = h(Tabs, { label: tr('Settings'), value: tab, tabs: offered.map((id) => ({ id, label: LABELS[id] })), onChange: (to) => show(settingsPath(to)) });
  const pages = {
    notifications: () => h(Rules, { server, route, all, show }),
    composer: () => h(Writing, { services }),
    time: () => h(Time, { server, services, me }),
    voice: () => h(VoiceSettings, { onOpen: onDevices }),
  };
  return h('div', null, tabs,
    h('div', { 'data-settings': tab, style: { padding: '20px 0 8px', display: 'flex', flexDirection: 'column', gap: 28 } },
      me ? pages[tab]() : h(Loading, { label: tr('Reading your settings') })));
}
