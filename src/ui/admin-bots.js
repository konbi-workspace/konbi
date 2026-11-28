// Bots (SPEC 8, M5): the list, and beside it one bot: its owner, its keys, its webhooks
// and what it may do. A key or webhook secret is shown once, when it is made.
import { createElement as h, useEffect, useState } from 'react';
import { Badge, Button, DetailList, DetailRow, EmptyState, Field, Input, List, ListRow, Loading, RowAction, Section, Switch } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { adminPath } from '../lib/route.js';
import { Finder, Person, Secret, bar, barText, body, clip, failed, fields, note, panelTabs, problemLine, useDraft, useRead, when } from './admin-form.js';
import { Permissions } from './admin-permissions.js';
import { useSubscription } from './hooks.js';
import { Panel } from './panel.js';
import { useWho } from './room.js';
import { Face, line, muted } from './parts.js';

const asUser = (bot) => ({ id: bot.id, login: bot.login, displayName: bot.displayName, avatarUrl: bot.avatarUrl, isBot: true });
const sure = (title, message, confirmLabel) => getApi().ui.confirm({ title, message, confirmLabel, danger: true });
const keys = (n) => `${n} ${n === 1 ? 'key' : 'keys'}`;

export function BotList({ server, services, access, route, narrow, show }) {
  const store = services.adminBots;
  const who = useWho(server, services);
  const { found, error } = useSubscription(store, store.get);
  useEffect(() => { void store.refresh(); }, [store, access.manageBots]);
  const top = bar(barText('Bots act through keys and webhooks.'),
    access.createBots ? h(Button, { key: 'new', size: 'sm', variant: 'secondary', icon: 'plus', onClick: () => show(adminPath('new-bot')) }, 'New bot') : null);
  const list = () => {
    if (!found) {
      return error ? h(EmptyState, { icon: 'alert-triangle', title: 'The bots couldn’t be read', actions: h(Button, { icon: 'refresh', onClick: () => store.refresh() }, 'Retry') })
        : h(Loading, { label: 'Reading the bots' });
    }
    if (!found.bots.length) return h(EmptyState, { icon: 'robot', title: 'No bots yet' });
    return h(List, { label: 'Bots' }, found.bots.map((bot) => {
      const person = who(bot.id, asUser(bot));
      return h(ListRow, {
        key: bot.id, icon: h(Face, { person, size: 'sm' }), title: person.name, subtitle: `@${bot.login}`,
        selected: route.edit?.id === bot.id, onClick: () => show(adminPath('bot', bot.id)),
        actions: narrow ? [] : [h(Badge, { key: 'keys', tone: 'neutral' }, keys(bot.apiKeys.length))],
      });
    }));
  };
  return h('div', { style: { paddingBottom: 24 } }, top, list(),
    found?.hasMore ? h('p', { style: { margin: 0, padding: '10px 16px' } }, note(`The first ${found.bots.length} of ${found.totalCount} are shown.`)) : null);
}

function NewBot({ services, show }) {
  const { draft, set, busy, run } = useDraft({ displayName: '', login: '' });
  const [made, setMade] = useState(null);
  const ready = draft.displayName.trim() && draft.login.trim();
  const create = (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    run(async () => {
      setMade(await services.bots.createBot({ displayName: draft.displayName.trim(), login: draft.login.trim(), apiKeyName: 'default' }));
      void services.adminBots.refresh();
    }, 'The bot couldn’t be created.');
  };
  if (made) {
    return body(
      note(`@${made.bot.login} is made. It may do nothing until it is given permissions and added to rooms.`),
      h(Secret, { key: 'key', label: 'API key', value: made.apiKey, hint: 'Copy it now: it isn’t shown again.' }),
      h('div', { key: 'open' }, h(Button, { onClick: () => show(adminPath('bot', made.bot.id)) }, 'Open the bot')));
  }
  return body(h('form', { key: 'form', onSubmit: create, style: fields },
    h(Field, { label: 'Name' }, h(Input, { value: draft.displayName, onChange: set('displayName'), 'aria-label': 'Name', autoComplete: 'off', autoFocus: true })),
    h(Field, { label: 'Username', hint: 'How it is mentioned. Different from every other account’s.' }, h(Input, { value: draft.login, onChange: set('login'), 'aria-label': 'Username', autoComplete: 'off', autoCapitalize: 'none' })),
    h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !ready }, 'Create bot'))));
}

function Details({ server, services, access, bot, reload, close }) {
  const owner = useRead(() => services.profile.batchGetUsers([bot.ownerUserId]).then((list) => list[0] ?? null), bot.ownerUserId);
  const { draft, set, busy, run } = useDraft({ displayName: bot.displayName });
  const changed = draft.displayName.trim() && draft.displayName.trim() !== bot.displayName;
  const save = (e) => {
    e.preventDefault();
    if (!changed || busy) return;
    run(async () => {
      await services.profile.updateUserProfile(bot.id, { displayName: draft.displayName.trim() });
      void services.adminBots.refresh(); getApi().toast.success('Bot saved.'); reload();
    }, 'The bot couldn’t be saved.');
  };
  const give = async (person) => {
    if (!await sure(`Give @${bot.login} to ${person.displayName}?`, 'They become its owner: it may do at most what they may.', 'Make owner')) return false;
    await run(async () => { await services.bots.reassignBotOwner(bot.id, person.id); reload(); }, 'The owner couldn’t be changed.');
    return true;
  };
  const remove = async () => {
    if (!await sure(`Delete @${bot.login}?`, 'Its account, keys and webhooks go. This can’t be undone.', 'Delete')) return;
    run(async () => { await services.bots.deleteBot(bot.id); await services.adminBots.refresh(); close(); }, 'The bot couldn’t be deleted.');
  };
  return body(
    h(DetailList, { key: 'details' },
      h(DetailRow, { label: 'Owner' }, owner.value ? owner.value.displayName : owner.value === null ? 'Unknown' : '…'),
      bot.createdAt ? h(DetailRow, { label: 'Made' }, when(bot.createdAt)) : null),
    h('form', { key: 'form', onSubmit: save, style: fields },
      h(Field, { label: 'Name' }, h(Input, { value: draft.displayName, onChange: set('displayName'), 'aria-label': 'Name', autoComplete: 'off' })),
      h('div', null, h(Button, { type: 'submit', busy, disabled: busy || !changed }, 'Save'))),
    note('Add it to a room in that room’s settings, under Members.'),
    access.manageBots ? h(Section, { key: 'owner', title: 'Owner' },
      h(Finder, { server, services, label: 'New owner', button: 'Make owner', except: new Set([bot.ownerUserId]), busy: busy ? 'owner' : null, onPick: give })) : null,
    h(Section, { key: 'delete', title: 'Delete' }, h('div', null, h(Button, { variant: 'destructive', icon: 'trash', disabled: busy, onClick: remove }, 'Delete bot'))));
}

const used = (c) => (c.lastUsedState === 'recorded' && c.lastUsedAt ? `last used ${when(c.lastUsedAt)}` : c.lastUsedState === 'no_use_recorded' ? 'not used yet' : null);

/** A bot's keys, or its incoming webhooks: the same list, form and one-time secret. */
function Credentials({ title, description, items, kind, create, revoke, secretLabel }) {
  const { draft, set, busy, run } = useDraft({ name: '' });
  const [secret, setSecret] = useState(null);
  const add = (e) => {
    e.preventDefault();
    if (!draft.name.trim() || busy) return;
    run(async () => { setSecret(await create(draft.name.trim())); set('name')(''); }, `The ${kind} couldn’t be created.`);
  };
  const drop = async (c) => {
    if (!await sure(`Revoke the ${kind} “${c.name}”?`, 'Whatever uses it stops working.', 'Revoke')) return;
    run(() => revoke(c.id), `The ${kind} couldn’t be revoked.`);
  };
  return h(Section, { title, description },
    h('div', { 'data-testid': `${kind}s` }, items.map((c) => h('div', { key: c.id, 'data-credential': c.name, style: { display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: line } },
      h('span', { style: { flex: 1, minWidth: 0 } },
        h('span', { style: { display: 'block', fontSize: 14, ...clip } }, c.name),
        h('span', { style: { display: 'block', fontSize: 12, color: muted } }, [c.createdAt ? `Made ${when(c.createdAt)}` : null, used(c)].filter(Boolean).join(' · '))),
      h(RowAction, { icon: 'trash', label: `Revoke ${c.name}`, danger: true, onClick: () => drop(c) }))),
    items.length ? null : note('None yet.')),
    secret ? h(Secret, { label: secretLabel, value: secret, hint: 'Copy it now: it isn’t shown again.' }) : null,
    h('form', { onSubmit: add, style: { display: 'flex', gap: 8, alignItems: 'flex-end' } },
      h('div', { style: { flex: 1, minWidth: 0 } }, h(Field, { label: `New ${kind}` }, h(Input, { value: draft.name, onChange: set('name'), 'aria-label': `New ${kind}`, placeholder: 'What it is for', autoComplete: 'off' }))),
      h(Button, { type: 'submit', variant: 'secondary', busy, disabled: busy || !draft.name.trim() }, 'Create')));
}

function Keys({ services, bot, reload }) {
  return body(h(Credentials, {
    key: 'keys', title: 'API keys', kind: 'key', secretLabel: 'API key', items: bot.apiKeys, description: 'With a key a program signs in as this bot.',
    create: async (name) => { const r = await services.bots.createBotAPIKey(bot.id, name); void services.adminBots.refresh(); reload(); return r.apiKey; },
    revoke: async (id) => { await services.bots.revokeBotAPIKey(bot.id, id); void services.adminBots.refresh(); reload(); },
  }));
}

const failureLine = (f) => [f.reason, f.httpStatus ? `answer ${f.httpStatus}` : null, f.attempts ? `${f.attempts} attempts` : null, when(f.completedAt?.toDate?.().toISOString())].filter(Boolean).join(' · ');

function Outgoing({ services, bot }) {
  const hooks = useRead(() => services.bots.listOutboundWebhooks(bot.id), bot.id);
  const { draft, set, busy, run } = useDraft({ name: '', url: '', authorization: '' });
  const [secret, setSecret] = useState(null);
  const [last, setLast] = useState(null);
  const [failures, setFailures] = useState({});
  useEffect(() => { if (hooks.value) setLast(hooks.value); }, [hooks.value]);
  const list = hooks.value ?? last;
  const ready = draft.name.trim() && /^https?:\/\/\S+$/.test(draft.url.trim());
  const add = (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    run(async () => {
      const r = await services.bots.createOutboundWebhook({ botUserId: bot.id, name: draft.name.trim(), url: draft.url.trim(), authorization: draft.authorization, enabled: true });
      setSecret(r.signingSecret); ['name', 'url', 'authorization'].forEach((f) => set(f)('')); hooks.reload();
    }, 'The webhook couldn’t be created.');
  };
  const change = (work, wrong) => run(async () => { try { await work(); } finally { hooks.reload(); } }, wrong);
  const drop = async (w) => {
    if (!await sure(`Remove the webhook “${w.name || w.url}”?`, 'Nothing more is sent there.', 'Remove')) return;
    change(() => services.bots.revokeOutboundWebhook(bot.id, w.id), 'The webhook couldn’t be removed.');
  };
  const read = (w) => services.bots.listWebhookFailures(bot.id, w.id)
    .then((r) => setFailures((f) => ({ ...f, [w.id]: r.failures }))).catch((error) => failed('The failures couldn’t be read.', error));
  return h(Section, { title: 'Outgoing webhooks', description: 'Chat calls an address of yours when something concerns the bot.' },
    hooks.error ? problemLine('The webhooks couldn’t be read.') : !list ? h(Loading, { label: 'Reading webhooks' })
      : h('div', { 'data-testid': 'outgoing' }, list.map((w) => h('div', { key: w.id, 'data-credential': w.name, style: { padding: '6px 0', borderBottom: line } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10 } },
          h('span', { style: { flex: 1, minWidth: 0 } },
            h('span', { style: { display: 'block', fontSize: 14, ...clip } }, w.name || w.url),
            h('span', { style: { display: 'block', fontSize: 12, color: muted, ...clip } }, [w.url, w.hasAuthorization ? 'with authorization' : null].filter(Boolean).join(' · '))),
          h(Switch, { id: `hook-${w.id}`, label: `Send to ${w.name || w.url}`, checked: w.enabled, disabled: busy, onChange: (enabled) => change(() => services.bots.updateOutboundWebhook(bot.id, w.id, { enabled }), 'The webhook couldn’t be changed.') }),
          h(RowAction, { icon: 'trash', label: `Remove ${w.name || w.url}`, danger: true, onClick: () => drop(w) })),
        w.latestFailure ? h('div', { style: { fontSize: 12, color: 'var(--color-destructive)', marginTop: 4 } }, `Last failure: ${failureLine(w.latestFailure)}`) : null,
        w.latestFailure ? (failures[w.id] ? h('ul', { style: { margin: '4px 0 0', paddingInlineStart: 18, fontSize: 12, color: muted } }, failures[w.id].map((f) => h('li', { key: f.id }, failureLine(f))))
          : h(Button, { size: 'sm', variant: 'ghost', onClick: () => read(w) }, 'Show failures')) : null)),
      list.length ? null : note('None yet.')),
    secret ? h(Secret, { label: 'Signing secret', value: secret, hint: 'To check that a call came from Chat. It isn’t shown again.' }) : null,
    h('form', { onSubmit: add, style: fields },
      h(Field, { label: 'New outgoing webhook' }, h(Input, { value: draft.name, onChange: set('name'), 'aria-label': 'Webhook name', placeholder: 'What it is for', autoComplete: 'off' })),
      h(Field, { label: 'Address to call' }, h(Input, { value: draft.url, onChange: set('url'), 'aria-label': 'Address to call', placeholder: 'https://…', autoComplete: 'off', inputMode: 'url' })),
      h(Field, { label: 'Authorization', hint: 'Sent as the Authorization header, if your service asks for one.' }, h(Input, { type: 'password', value: draft.authorization, onChange: set('authorization'), 'aria-label': 'Webhook authorization', autoComplete: 'new-password' })),
      h('div', null, h(Button, { type: 'submit', variant: 'secondary', busy, disabled: busy || !ready }, 'Add webhook'))));
}

function Webhooks({ services, bot, reload }) {
  return body(
    h(Credentials, {
      key: 'incoming', title: 'Incoming webhooks', kind: 'webhook', secretLabel: 'Webhook address', items: bot.incomingWebhooks, description: 'An address that posts as the bot. Whoever has it can post.',
      create: async (name) => { const r = await services.bots.createBotIncomingWebhook(bot.id, name); reload(); return r.webhookUrl; },
      revoke: async (id) => { await services.bots.revokeBotIncomingWebhook(bot.id, id); reload(); },
    }),
    h(Outgoing, { key: 'outgoing', services, bot }));
}

function Bot({ server, services, access, botId, narrow, close }) {
  const who = useWho(server, services);
  const read = useRead(() => services.bots.getBot(botId), `${botId} ${access.manageBots}`);
  const [last, setLast] = useState(null);                  // shown while it is read again
  const [tab, setTab] = useState('bot');
  const [version, setVersion] = useState(0);
  useEffect(() => { if (read.value) setLast(read.value); }, [read.value]);
  const bot = read.value ?? last;
  const reload = () => { read.reload(); };
  const saved = () => { read.reload(); setVersion((n) => n + 1); };
  const tabs = [{ id: 'bot', label: 'Bot' }, { id: 'keys', label: 'Keys' }, { id: 'webhooks', label: 'Webhooks' }, access.permit ? { id: 'permissions', label: 'Permissions' } : null].filter(Boolean);
  const content = read.error ? h(EmptyState, { icon: 'alert-triangle', title: 'The bot couldn’t be read', actions: h(Button, { icon: 'refresh', onClick: read.reload }, 'Retry') })
    : !bot ? h(Loading, { label: 'Reading the bot' })
      : h('div', null,
        h('div', { style: { padding: '12px 14px 0' } }, h(Person, { person: who(bot.id, asUser(bot)) })),
        tab === 'keys' ? h(Keys, { services, bot, reload })
          : tab === 'webhooks' ? h(Webhooks, { services, bot, reload })
            : tab === 'permissions' ? h(Permissions, {
              subjectKey: bot.id, who: 'person',
              read: () => services.permissions.getUserPermissionMatrix(bot.id),
              write: (scope, permission, state) => services.permissions.setUserPermission({ userId: bot.id, scope, permission, state }),
            }) : h(Details, { key: `${version} ${bot.displayName} ${bot.ownerUserId}`, server, services, access, bot, reload: saved, close }));
  return h(Panel, { title: 'Bot', narrow, onClose: close, toolbar: bot ? panelTabs('Bot', tabs, tab, setTab) : null }, content);
}

export function BotsPanel({ server, services, route, access, narrow, show }) {
  const close = () => show(adminPath('bots'));
  const { what, id } = route.edit;
  if (!access.bots) return h(Panel, { title: 'Bot', narrow, onClose: close }, h(EmptyState, { icon: 'lock', title: 'Administrator powers are needed' }));
  if (what === 'new-bot') return h(Panel, { title: 'New bot', narrow, onClose: close }, h(NewBot, { services, show }));
  return h(Bot, { key: id, server, services, access, botId: id, narrow, close });
}
