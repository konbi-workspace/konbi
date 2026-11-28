// The event log and the background jobs (SPEC 8, M5): lists read page by page, filtered,
// and beside them one entry.
import { createElement as h, useEffect, useState } from 'react';
import { Badge, Button, DetailList, DetailRow, EmptyState, List, ListRow, Loading, Select } from '@plugin-host/ui';
import { JOB_FILTERS, pretty, words } from '../lib/admin-server.js';
import { getApi } from '../lib/host.js';
import { adminPath } from '../lib/route.js';
import { Finder, bar, barText, body, failed, note, problemLine, useRead, when } from './admin-form.js';
import { useSubscription } from './hooks.js';
import { Panel } from './panel.js';
import { useWho } from './room.js';
import { line, mix } from './parts.js';

const JOBS_AGAIN_MS = 5000;

/** The names behind account ids; the server's own writers keep theirs. */
function useNames(services, ids) {
  const people = [...new Set(ids.filter((id) => id && !id.startsWith('system')))].slice(0, 100);
  const read = useRead(() => (people.length ? services.profile.batchGetUsers(people) : Promise.resolve([])), people.join(' '));
  const [kept, setKept] = useState({});
  useEffect(() => { if (read.value) setKept((k) => ({ ...k, ...Object.fromEntries(read.value.map((u) => [u.id, u.displayName])) })); }, [read.value]);
  return (id) => kept[id] ?? (id || 'The server');
}

/** A paged list's states, and "Older" at its end. */
function Paged({ store, state, empty, what, label, row }) {
  if (!state.items) {
    return state.error ? h(EmptyState, { icon: 'alert-triangle', title: `The ${what} couldn’t be read`, actions: h(Button, { icon: 'refresh', onClick: () => store.refresh() }, 'Retry') })
      : h(Loading, { label: `Reading the ${what}` });
  }
  return h('div', null,
    state.items.length ? h(List, { label }, state.items.map(row)) : h(EmptyState, empty),
    state.cursor ? h('div', { style: { display: 'flex', justifyContent: 'center', padding: 12 } }, h(Button, { variant: 'ghost', size: 'sm', onClick: () => store.more() }, 'Show more')) : null,
    state.limited ? h('p', { style: { margin: 0, padding: '10px 16px' } }, note('Only the newest part of the log was searched; older entries may match too.')) : null);
}

// ---- the event log ----
export function EventList({ server, services, route, narrow, show }) {
  const store = services.adminEvents;
  const who = useWho(server, services);
  const state = useSubscription(store, store.get);
  const types = useRead(() => services.admin.eventTypes(), 'types');
  const [choosing, setChoosing] = useState(false);
  useEffect(() => { void store.refresh(); }, [store]);
  const nameOf = useNames(services, (state.items ?? []).map((e) => e.actor));
  const { type = '', actor } = state.filter;
  const options = [{ value: '', label: 'All events' }, ...(types.value ?? []).map((t) => ({ value: t, label: words(t) }))];
  const top = bar(
    h(Select, { key: 'type', 'aria-label': 'Kind of event', value: type, options, onChange: (t) => store.filter({ ...store.get().filter, type: t }) }),
    barText(actor ? `By ${actor.name}` : ''),
    actor ? h(Button, { key: 'anyone', size: 'sm', variant: 'ghost', icon: 'x', onClick: () => store.filter({ type }) }, 'By anyone')
      : h(Button, { key: 'who', size: 'sm', variant: 'secondary', icon: 'user', onClick: () => setChoosing(!choosing) }, 'By one person'),
    h(Button, { key: 'again', size: 'sm', variant: 'secondary', icon: 'refresh', onClick: () => store.refresh() }, 'Read again'));
  const finder = choosing && !actor ? h('div', { style: { padding: '10px 16px', borderBottom: line } },
    h(Finder, { server, services, label: 'Who did it', button: 'Choose', bots: true, onPick: (m) => { setChoosing(false); void store.filter({ type, actor: { id: m.id, name: who(m.id, m).name } }); } })) : null;
  return h('div', { style: { paddingBottom: 24 } }, top, finder,
    h(Paged, { store, state, what: 'event log', label: 'Events', empty: { icon: 'list-search', title: 'No such events' },
      row: (e) => h(ListRow, { key: e.sequence, title: words(e.type), subtitle: [nameOf(e.actor), when(e.at)].filter(Boolean).join(' · '),
        selected: route.edit?.id === e.sequence, onClick: () => show(adminPath('event', e.sequence)) }) }));
}

function Event({ services, sequence }) {
  const read = useRead(() => services.admin.event(sequence), sequence);
  const nameOf = useNames(services, [read.value?.actor ?? '']);
  if (read.error) return body(problemLine('The event couldn’t be read.'));
  const e = read.value;
  if (e === undefined) return h(Loading, { label: 'Reading the event' });
  if (!e) return h(EmptyState, { icon: 'list-search', title: 'No such event' });
  return body(
    h(DetailList, { key: 'details' },
      h(DetailRow, { label: 'Event' }, e.type),
      h(DetailRow, { label: 'When' }, when(e.at)),
      h(DetailRow, { label: 'By' }, nameOf(e.actor)),
      e.about ? h(DetailRow, { label: 'About' }, e.about) : null,
      h(DetailRow, { label: 'Number' }, e.sequence)),
    h('pre', { key: 'payload', 'data-testid': 'payload', tabIndex: 0, 'aria-label': 'Content', style: { margin: 0, padding: 12, borderRadius: 8, background: mix('--color-muted', 70), fontSize: 12, overflow: 'auto', maxHeight: 420 } }, pretty(e.payload)));
}

export function EventsPanel({ services, route, access, narrow, show }) {
  return h(Panel, { title: 'Event', narrow, onClose: () => show(adminPath('events')) },
    access.events ? h(Event, { key: route.edit.id, services, sequence: route.edit.id }) : h(EmptyState, { icon: 'lock', title: 'Administrator powers are needed' }));
}

// ---- jobs ----
const TONES = { queued: 'info', running: 'info', succeeded: 'success', failed: 'danger' };
const attempts = (j) => (j.most ? `attempt ${j.attempts} of ${j.most}` : `${j.attempts} ${j.attempts === 1 ? 'attempt' : 'attempts'}`);

export function JobList({ services, route, narrow, show }) {
  const store = services.adminJobs;
  const state = useSubscription(store, store.get);
  useEffect(() => {
    void store.refresh();
    const timer = setInterval(() => { void store.refresh(); }, JOBS_AGAIN_MS);
    return () => clearInterval(timer);
  }, [store]);
  return h('div', { style: { paddingBottom: 24 } },
    bar(barText('What the server does in the background.'),
      h(Select, { key: 'status', 'aria-label': 'Which jobs', value: state.filter.status, options: JOB_FILTERS, onChange: (status) => store.filter({ status }) })),
    h(Paged, { store, state, what: 'jobs', label: 'Jobs', empty: { icon: 'circle-check', title: state.filter.status === '0' ? 'No jobs' : 'No such jobs' },
      row: (j) => h(ListRow, { key: j.id, title: words(j.type), subtitle: [narrow ? j.status : null, attempts(j), when(j.updatedAt), j.failure].filter(Boolean).join(' · '),
        selected: route.edit?.id === j.id, onClick: () => show(adminPath('job', j.id)),
        actions: narrow ? [] : [h(Badge, { key: 'status', tone: TONES[j.status] }, j.status)] }) }));
}

function Job({ services, jobId, close }) {
  const read = useRead(() => services.admin.job(jobId), jobId);
  const [busy, setBusy] = useState(false);
  const run = (work, wrong) => {
    setBusy(true);
    return work().catch((error) => failed(wrong, error)).finally(() => { read.reload(); void services.adminJobs.refresh(); setBusy(false); });
  };
  if (read.error) return body(problemLine('The job couldn’t be read. It may be gone.'));
  const job = read.value;
  if (job === undefined) return h(Loading, { label: 'Reading the job' });
  if (!job) return h(EmptyState, { icon: 'circle-check', title: 'No such job' });
  const remove = async () => {
    const sure = await getApi().ui.confirm({ title: 'Delete this failed job?', message: 'Its work is given up and can’t be tried again.', confirmLabel: 'Delete', danger: true });
    if (sure) run(async () => { await services.admin.deleteJob(job); close(); }, 'The job couldn’t be deleted.');
  };
  return body(
    h(DetailList, { key: 'details' },
      h(DetailRow, { label: 'Job' }, words(job.type)),
      h(DetailRow, { label: 'State' }, job.status),
      h(DetailRow, { label: 'Tries' }, attempts(job)),
      h(DetailRow, { label: 'Since' }, when(job.createdAt)),
      h(DetailRow, { label: 'Changed' }, when(job.updatedAt)),
      job.nextAt ? h(DetailRow, { label: 'Next try' }, when(job.nextAt)) : null,
      job.failure ? h(DetailRow, { label: 'Failure' }, job.failure) : null),
    job.status === 'failed' ? h('div', { key: 'actions', style: { display: 'flex', gap: 8, flexWrap: 'wrap' } },
      job.mayRetry ? h(Button, { icon: 'refresh', busy, disabled: busy, onClick: () => run(() => services.admin.retryJob(job), 'The job couldn’t be tried again.') }, 'Try again') : null,
      h(Button, { variant: 'destructive', icon: 'trash', disabled: busy, onClick: remove }, 'Delete')) : null);
}

export function JobsPanel({ services, route, access, narrow, show }) {
  const close = () => show(adminPath('jobs'));
  return h(Panel, { title: 'Job', narrow, onClose: close },
    access.jobs ? h(Job, { key: route.edit.id, services, jobId: route.edit.id, close }) : h(EmptyState, { icon: 'lock', title: 'Administrator powers are needed' }));
}
