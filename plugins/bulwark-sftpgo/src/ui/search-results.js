// What the Drive page's search box finds (SPEC F28), in the list's place: the matches of the
// folder on screen at once, then the person's own and shared folders (konbi's Drive service),
// then their network folders (net-search.js).

import { createElement as h, useEffect, useState } from 'react';
import { EmptyState, List, ListRow, Loading, Text } from '@plugin-host/ui';
import { formatDate, formatSize } from '../lib/format.js';
import { networkIndex } from '../lib/net-search.js';
import { parentPath } from '../lib/paths.js';
import { paneAction } from '../lib/preview.js';
import { isInside, projectsClient } from '../lib/projects.js';
import { editPath, openRoute, pagePath, viewPath } from '../lib/routes.js';

const WAIT = 350;                                       // ms after the last key
const MOST = 200;
export const MIN_SEARCH = 2;                            // letters; fewer only filter the folder

const fold = (s) => String(s).normalize('NFC').toLowerCase();
export const matches = (name, q) => fold(q).split(/\s+/).filter(Boolean).every((w) => fold(name).includes(w));

/** One list of everything found, each path once: the folder on screen first, then names that
 * start with what was typed. */
export function ranked(groups, q, folder = '/') {
  const seen = new Map();
  for (const r of groups.flat()) {
    if (r && typeof r.path === 'string' && r.path.startsWith('/') && typeof r.name === 'string' && !seen.has(r.path)) seen.set(r.path, r);
  }
  const start = fold(q.trim());
  const score = (r) => (parentPath(r.path) === folder ? 0 : 2) + (fold(r.name).startsWith(start) ? 0 : 1);
  return [...seen.values()].map((r, i) => [score(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}

const IDLE = { status: 'loading', results: [], more: false };

function useFound(api, client, q) {
  const [server, setServer] = useState(IDLE);
  const [places, setPlaces] = useState({ shared: [], network: null });
  const [, redraw] = useState(0);
  useEffect(() => {
    let live = true;
    (async () => {
      const service = await projectsClient(api);
      const list = (p) => Promise.resolve(p).then((a) => (Array.isArray(a) ? a.map((x) => x?.path).filter(Boolean) : []), () => []);
      const [shared, network] = service ? await Promise.all([list(service.shared()), list(service.mounts())]) : [[], []];
      if (live) setPlaces({ shared, network });
    })();
    return () => { live = false; };
  }, [api]);
  useEffect(() => {
    let live = true;
    setServer((s) => ({ ...s, status: 'loading' }));
    const timer = setTimeout(async () => {
      try {
        const service = await projectsClient(api);
        if (!service) throw new Error('no service');
        const answer = await service.search(q.slice(0, 100));
        if (live) setServer({ status: 'ready', results: Array.isArray(answer?.results) ? answer.results : [], more: !!answer?.more });
      } catch {
        if (live) setServer({ status: 'error', results: [], more: false });
      }
    }, WAIT);
    return () => { live = false; clearTimeout(timer); };
  }, [q]);
  const index = places.network?.length ? networkIndex(client, places.network) : null;
  useEffect(() => {
    if (!index) return undefined;
    const fn = () => redraw((n) => n + 1);
    index.listeners.add(fn); fn();
    return () => { index.listeners.delete(fn); };
  }, [index]);
  return { server, places, index };
}

export function SearchResults({ api, client, query, folder, here = [], narrow = false, compact = false }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const q = query.trim();
  const { server, places, index } = useFound(api, client, q);

  const local = here.map((e) => ({ path: e.path, name: e.name, dir: e.isDir, size: e.size, modified: e.modified })).filter((r) => matches(r.name, q));
  const far = index ? index.entries.filter((r) => matches(r.name, q)) : [];
  const all = ranked([local, server.results.filter((r) => matches(r?.name ?? '', q)), far], q, folder);
  const rows = all.slice(0, MOST);
  const searching = server.status === 'loading' || places.network === null || (!!index && !index.done);

  // A file shows in its folder with the pane; without room for one, full size.
  const open = (r) => void openRoute(api, r.dir || !narrow ? pagePath(r.path) : (paneAction({ name: r.name }) === 'edit' ? editPath : viewPath)(r.path));
  const where = (r) => {
    const parent = parentPath(r.path);
    const kind = places.network?.some((p) => isInside(r.path, p)) ? t('search.network') : places.shared.some((p) => isInside(r.path, p)) ? t('search.shared') : '';
    return [kind, parent === '/' ? t('browser.home') : parent.slice(1)].filter(Boolean).join(' · ');
  };
  const note = (text, key) => h('div', { key, style: { padding: '8px 16px' } }, h(Text, { size: 'xs', tone: 'muted' }, text));
  const notes = [
    server.status === 'error' ? note(t('search.failed'), 'failed') : null,
    server.more || all.length > MOST ? note(t('search.more'), 'more') : null,
    index?.done && index.more ? note(t('search.networkPart'), 'part') : null,
    index?.failed.length ? note(t('search.unreachable', { names: index.failed.join(', ') }), 'unreachable') : null,
  ];
  let body;
  if (rows.length) {
    body = h(List, { label: t('search.results') }, rows.map((r) => h(ListRow, {
      key: r.path, title: r.name, icon: r.dir ? 'folder' : r.name, folder: r.dir, subtitle: where(r),
      meta: narrow || compact || r.dir ? undefined : [formatSize(r.size, locale), formatDate(r.modified, locale)],
      onClick: () => open(r),
    })));
  } else if (!searching) body = h(EmptyState, { icon: 'search', title: t('browser.noMatch'), description: t('search.scope') });
  return h('div', { 'data-testid': 'search-results' }, body, searching ? h(Loading, { key: 'busy', label: t('search.searching') }) : null, ...notes);
}
