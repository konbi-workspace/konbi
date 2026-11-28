// One's settings (SPEC 8, M3), in the conversation's place and laid out as the app's own
// settings: titled sections, a label with its control beside it, saved as chosen. Only
// the profile's texts wait for "Save".
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, DetailList, DetailRow, Field, Input, Loading, Section, Select, SettingRow, Switch, Tabs, Textarea } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { MAX_BIO, MAX_NAME, SEND_MODES, TIME_FORMATS, profileChange, timePreference } from '../lib/preferences.js';
import { SETTINGS, settingsPath } from '../lib/route.js';
import { dateTimeLabel, setTimePreference } from '../lib/timeline.js';
import { VoiceSettings } from './calls.js';
import { useReactive, useSubscription } from './hooks.js';
import { useWho } from './room.js';
import { Rules } from './rules.js';
import { Screen } from './screen.js';
import { Face, muted } from './parts.js';

const LABELS = { profile: 'Profile', account: 'Account', notifications: 'Notifications', composer: 'Writing', time: 'Time', voice: 'Voice and video' };
const PICTURES = 'image/png,image/jpeg,image/gif,image/webp';

const failed = (text, error) => getApi().toast.error(error?.rawMessage ? `${text} ${error.rawMessage}` : text);
const note = (text) => h('p', { style: { margin: '6px 0 0', fontSize: 12, color: muted } }, text);

/** Keeps what the server answered as one's own account data. */
const keep = (server, change) => server.currentUser.update(server.viewerId, () => change);

function Picture({ server, services, me }) {
  const who = useWho(server, services);
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const person = who(server.viewerId, me, me);
  const run = (work, wrong) => {
    setBusy(true);
    work().then((user) => keep(server, { avatarUrl: user.avatarUrl })).catch((error) => failed(wrong, error)).finally(() => setBusy(false));
  };
  const chosen = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const most = server.serverInfo.maxUploadSize;
    if (most && file.size > most) { failed(`That picture is too big (at most ${Math.floor(most / 1024 / 1024)} MB).`); return; }
    run(() => services.profile.uploadAvatar(server.viewerId, file), 'The picture couldn’t be saved.');
  };
  return h(Section, { title: 'Picture', description: 'Shown beside your messages in Chat.' },
    h('div', { 'data-testid': 'picture', style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
      h(Face, { person, size: 'lg' }),
      h('input', { ref: input, type: 'file', accept: PICTURES, 'aria-label': 'Picture file', tabIndex: -1, onChange: chosen, style: { display: 'none' } }),
      h(Button, { variant: 'secondary', icon: 'upload', busy, disabled: busy, onClick: () => input.current?.click() }, 'Upload a picture'),
      me.avatarUrl ? h(Button, { variant: 'ghost', icon: 'trash', disabled: busy, onClick: () => run(() => services.profile.deleteAvatar(server.viewerId), 'The picture couldn’t be removed.') }, 'Remove') : null));
}

function Details({ server, services, me }) {
  const [saved, setSaved] = useState({ displayName: me.displayName ?? '', bio: me.bio ?? '' });
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const { change, problem, changed } = profileChange(saved, draft);
  const save = (e) => {
    e.preventDefault();
    if (!changed || problem || busy) return;
    setBusy(true);
    services.profile.updateUserProfile(server.viewerId, change)
      .then((user) => {
        const now = { displayName: user.displayName, bio: user.bio ?? '' };
        keep(server, now); setSaved(now); setDraft(now);
        getApi().toast.success('Profile saved.');
      })
      .catch((error) => failed('Your profile couldn’t be saved.', error))
      .finally(() => setBusy(false));
  };
  const set = (field) => (e) => setDraft((d) => ({ ...d, [field]: e.target.value }));
  return h(Section, { title: 'About you', description: 'What others see on your profile.' },
    h('form', { onSubmit: save, style: { display: 'flex', flexDirection: 'column', gap: 14 } },
      h(Field, { label: 'Name', hint: `At most ${MAX_NAME} characters. A change of your name in the directory replaces it.` },
        h(Input, { value: draft.displayName, onChange: set('displayName'), 'aria-label': 'Name', autoComplete: 'off' })),
      h(Field, { label: 'About', hint: `${[...draft.bio].length} of ${MAX_BIO}. Formatting as in messages.` },
        h(Textarea, { value: draft.bio, onChange: set('bio'), rows: 5, 'aria-label': 'About' })),
      problem ? h('p', { role: 'alert', style: { margin: 0, fontSize: 13, color: 'var(--color-destructive)' } }, problem) : null,
      h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !changed || !!problem }, 'Save'))),
    h(SettingRow, { label: 'Username', description: 'It comes from the directory and stays as it is.' }, h('span', { 'data-testid': 'username', style: { fontSize: 14 } }, `@${me.login}`)));
}

function Account({ server, services, me }) {
  const [mail, setMail] = useState(null);                 // null: being read; false: couldn't be
  useEffect(() => {
    let live = true;
    services.account.listVerifiedEmails(server.viewerId).then((list) => { if (live) setMail(list); }).catch(() => { if (live) setMail(false); });
    return () => { live = false; };
  }, []);
  const copy = () => Promise.resolve(window.navigator.clipboard?.writeText(server.viewerId) ?? Promise.reject(new Error('no clipboard')))
    .then(() => getApi().toast.success('User ID copied.')).catch(() => getApi().toast.error('The ID couldn’t be copied.'));
  const addresses = mail === null ? 'Reading…' : mail === false ? 'Couldn’t be read' : mail.map((m) => m.email).join(', ') || 'None';
  return h(Section, { title: 'Account', description: 'You sign in with your konbi account. Your password, address and access are looked after there, not in Chat.' },
    h(DetailList, null,
      h(DetailRow, { label: 'Name' }, me.displayName),
      h(DetailRow, { label: 'Username' }, `@${me.login}`),
      h(DetailRow, { label: 'E-mail' }, addresses),
      h(DetailRow, { label: 'User ID' }, server.viewerId)),
    h('div', null, h(Button, { variant: 'secondary', icon: 'copy', onClick: copy }, 'Copy user ID')));
}

function Writing({ services }) {
  const value = useSubscription(services.composer, () => services.composer.get());
  const set = (send) => services.composer.set({ send }).catch(() => getApi().toast.error('That couldn’t be saved.'));
  return h(Section, { title: 'Writing', description: 'Kept in this browser.' },
    h(SettingRow, { label: 'Send a message with', htmlFor: 'send-with', description: value.send === 'enter' ? 'Shift + Enter starts a new line.' : 'Enter starts a new line.' },
      h(Select, { id: 'send-with', value: value.send, options: SEND_MODES, onChange: set })),
    note('On a phone, Enter starts a new line either way.'));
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
      .catch((error) => failed('That couldn’t be saved.', error))
      .finally(() => setBusy(false));
  };
  return h(Section, { title: 'Time', description: 'These choices follow you to every device.' },
    h(SettingRow, { label: 'Time zone', htmlFor: 'zone', description: `Now: ${dateTimeLabel(new Date())}` },
      h(Select, { id: 'zone', value: settings.timezone ?? '', disabled: busy, onChange: (zone) => save({ timezone: zone || null }),
        options: [{ value: '', label: `This device’s (${deviceZone()})` }, ...all.map((zone) => ({ value: zone, label: zone }))] })),
    h(SettingRow, { label: 'Time format', htmlFor: 'format' },
      h(Select, { id: 'format', value: String(settings.timeFormat > 1 ? settings.timeFormat : 1), disabled: busy, options: TIME_FORMATS, onChange: (format) => save({ timeFormat: Number(format) }) })),
    settings.shareTimezone === undefined ? null
      : h(SettingRow, { label: 'Show your local time', htmlFor: 'share', description: settings.timezone ? 'Others see it, and your time zone, on your profile.' : 'Choose a time zone first.' },
        h(Switch, { id: 'share', label: 'Show your local time', checked: !!settings.shareTimezone, disabled: busy || (!settings.timezone && !settings.shareTimezone), onChange: (on) => save({ shareTimezone: on }) })));
}

/**
 * `route.tab` is one of SETTINGS; `all`: the menu's rooms, for the notification rules.
 * `onDevices`: opens the webmail's voice and video settings, where it has calls.
 */
export function Settings({ server, services, route, all, narrow, onMenu, show, onDevices }) {
  const me = useReactive(() => {
    const user = server.viewerUser;
    return user && { ...user, settings: user.settings && { ...user.settings } };
  }, [server]);
  const offered = SETTINGS.filter((id) => id !== 'voice' || onDevices);
  const tab = offered.includes(route.tab) ? route.tab : 'profile';
  const tabs = h('div', { style: { flex: 'none', padding: '0 8px' } }, h(Tabs, { label: 'Settings', value: tab, tabs: offered.map((id) => ({ id, label: LABELS[id] })), onChange: (to) => show(settingsPath(to)) }));
  const pages = {
    profile: () => [h(Picture, { key: 'picture', server, services, me }), h(Details, { key: 'details', server, services, me })],
    account: () => h(Account, { server, services, me }),
    notifications: () => h(Rules, { server, route, all, show }),
    composer: () => h(Writing, { services }),
    time: () => h(Time, { server, services, me }),
    voice: () => h(VoiceSettings, { onOpen: onDevices }),
  };
  return h(Screen, { title: 'Settings', narrow, onMenu, toolbar: tabs },
    h('div', { 'data-settings': tab, style: { maxWidth: 640, padding: '20px 16px 32px', display: 'flex', flexDirection: 'column', gap: 28 } },
      me ? pages[tab]() : h(Loading, { label: 'Reading your settings' })));
}
