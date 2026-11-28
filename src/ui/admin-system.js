// The server's state (SPEC 8, M5): the dashboard of checks and counts, then the
// message store's streams, the views of the data and the background workers.
import { createElement as h } from 'react';
import { Button, DetailList, DetailRow, EmptyState, Icon, List, ListRow, Loading, Section } from '@plugin-host/ui';
import { health, size, words } from '../lib/admin-server.js';
import { bar, barText, useRead } from './admin-form.js';
import { line } from './parts.js';

const count = (n) => n.toLocaleString();

function Limit({ limit }) {
  const show = limit.bytes ? size : count;
  return h(DetailRow, { label: limit.label }, limit.most > 0 ? `${show(limit.used)} of ${show(limit.most)}` : `${show(limit.used)}, no limit`);
}

// The rows keep the page's own margins, as the checks above do.
const rows = (title, list) => h('section', { key: title, 'aria-label': title },
  h('h3', { style: { margin: 0, padding: '26px 16px 10px', fontSize: 18, fontWeight: 500, borderBottom: line } }, title),
  h(List, { label: title }, list));

export function SystemPage({ services }) {
  const read = useRead(() => services.admin.system(), 'system');
  if (read.error) return h(EmptyState, { icon: 'alert-triangle', title: 'The server’s state couldn’t be read', actions: h(Button, { icon: 'refresh', onClick: read.reload }, 'Retry') });
  const system = read.value;
  if (!system) return h(Loading, { label: 'Reading the server’s state' });
  const checks = health(system);
  const wrong = checks.filter((c) => !c.ok).length;
  return h('div', { style: { paddingBottom: 32 } },
    bar(barText(wrong ? `${wrong} ${wrong === 1 ? 'check needs' : 'checks need'} a look.` : 'Everything checked is well.'),
      h(Button, { key: 'again', size: 'sm', variant: 'secondary', icon: 'refresh', onClick: read.reload }, 'Read again')),
    h(List, { label: 'Checks' }, checks.map((c) => h(ListRow, { key: c.id, icon: h('span', { style: { color: c.ok ? 'var(--color-success)' : 'var(--color-destructive)' } }, h(Icon, { name: c.ok ? 'circle-check' : 'alert-triangle' })), title: c.label, subtitle: c.text }))),
    h('div', { style: { padding: '18px 16px 0' } },
      h(Section, { title: 'In numbers' }, h(DetailList, null,
        h(DetailRow, { label: 'Store version' }, system.version),
        h(DetailRow, { label: 'Accounts' }, count(system.users)),
        h(DetailRow, { label: 'Rooms' }, count(system.rooms)),
        h(DetailRow, { label: 'Direct messages' }, count(system.directs)),
        h(DetailRow, { label: 'Stored entries' }, `${count(system.events)} (${size(system.bytes)})`),
        system.limits.map((limit) => h(Limit, { key: limit.label, limit }))))),
    system.workers.length ? rows('Background workers', system.workers.map((w) => h(ListRow, { key: w.key, title: words(w.key), subtitle: `${w.health} · ${count(w.pending)} waiting` }))) : null,
    system.projections?.length ? rows('Views of the data', system.projections.map((p) => h(ListRow, { key: p.key, title: words(p.name),
      subtitle: [p.failed ? `broken: ${p.failure}` : p.stalled ? 'stalled' : p.lag ? `${count(p.lag)} behind` : 'up to date', `${count(p.entries)} entries`, size(p.bytes)].join(' · ') }))) : null,
    system.streams.length ? rows('Streams', system.streams.map((s) => h(ListRow, { key: s.name, title: s.name, subtitle: `${count(s.messages)} messages · ${size(s.bytes)} · ${s.storage}` }))) : null);
}
