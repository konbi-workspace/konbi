// The server's state (SPEC 8, M5): the dashboard of checks and counts, then the
// message store's streams, the views of the data and the background workers.
import { createElement as h } from 'react';
import { Button, DetailList, DetailRow, EmptyState, Icon, List, ListRow, Loading, Section } from '@plugin-host/ui';
import { health, size, words } from '../lib/admin-server.js';
import { bar, barText, useRead } from './admin-form.js';
import { line } from './parts.js';
import { appLocale, tr } from '../lib/i18n.js';

const count = (n) => n.toLocaleString(appLocale());

function Limit({ limit }) {
  const show = limit.bytes ? size : count;
  return h(DetailRow, { label: limit.label }, limit.most > 0 ? tr('{0} of {1}', show(limit.used), show(limit.most)) : tr('{0}, no limit', show(limit.used)));
}

// The rows keep the page's own margins, as the checks above do.
const rows = (title, list) => h('section', { key: title, 'aria-label': title },
  h('h3', { style: { margin: 0, padding: '26px 16px 10px', fontSize: 18, fontWeight: 500, borderBottom: line } }, title),
  h(List, { label: title }, list));

export function SystemPage({ services }) {
  const read = useRead(() => services.admin.system(), 'system');
  if (read.error) return h(EmptyState, { icon: 'alert-triangle', title: tr('The server’s state couldn’t be read'), actions: h(Button, { icon: 'refresh', onClick: read.reload }, tr('Retry')) });
  const system = read.value;
  if (!system) return h(Loading, { label: tr('Reading the server’s state') });
  const checks = health(system);
  const wrong = checks.filter((c) => !c.ok).length;
  return h('div', { style: { paddingBottom: 32 } },
    bar(barText(wrong ? tr('{0} {1} a look.', wrong, wrong === 1 ? tr('check needs') : tr('checks need')) : tr('Everything checked is well.')),
      h(Button, { key: 'again', size: 'sm', variant: 'secondary', icon: 'refresh', onClick: read.reload }, tr('Read again'))),
    h(List, { label: tr('Checks') }, checks.map((c) => h(ListRow, { key: c.id, icon: h('span', { style: { color: c.ok ? 'var(--color-success)' : 'var(--color-destructive)' } }, h(Icon, { name: c.ok ? 'circle-check' : 'alert-triangle' })), title: c.label, subtitle: c.text }))),
    h('div', { style: { padding: '18px 16px 0' } },
      h(Section, { title: tr('In numbers') }, h(DetailList, null,
        h(DetailRow, { label: tr('Store version') }, system.version),
        h(DetailRow, { label: tr('Accounts') }, count(system.users)),
        h(DetailRow, { label: tr('Rooms') }, count(system.rooms)),
        h(DetailRow, { label: tr('Direct messages') }, count(system.directs)),
        h(DetailRow, { label: tr('Stored entries') }, `${count(system.events)} (${size(system.bytes)})`),
        system.limits.map((limit) => h(Limit, { key: limit.label, limit }))))),
    system.workers.length ? rows(tr('Background workers'), system.workers.map((w) => h(ListRow, { key: w.key, title: words(w.key), subtitle: tr('{0} · {1} waiting', w.health, count(w.pending)) }))) : null,
    system.projections?.length ? rows(tr('Views of the data'), system.projections.map((p) => h(ListRow, { key: p.key, title: words(p.name),
      subtitle: [p.failed ? `broken: ${p.failure}` : p.stalled ? 'stalled' : p.lag ? tr('{0} behind', count(p.lag)) : tr('up to date'), tr('{0} entries', count(p.entries)), size(p.bytes)].join(' · ') }))) : null,
    system.streams.length ? rows(tr('Streams'), system.streams.map((s) => h(ListRow, { key: s.name, title: s.name, subtitle: tr('{0} messages · {1} · {2}', count(s.messages), size(s.bytes), s.storage) }))) : null);
}
