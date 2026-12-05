// Search by name across all of Drive (/~search, SPEC F28). konbi's Drive service walks the
// person's own and shared folders; network folders aren't searched.

import { createElement as h, useEffect, useState } from 'react';
import { EmptyState, List, ListRow, Loading, Page, SearchInput, Text, Toolbar } from '@plugin-host/ui';
import { formatDate, formatSize } from '../lib/format.js';
import { parentPath } from '../lib/paths.js';
import { projectsClient } from '../lib/projects.js';
import { paneAction } from '../lib/preview.js';
import { editPath, openRoute, pagePath, viewPath } from '../lib/routes.js';

const WAIT = 350;                                       // ms after the last key
let asked = '';                                         // kept while going to a result and back
export const askFor = (q) => { asked = String(q ?? ''); };

/** An answer's rows, those whose name starts with what was typed first. */
export function ranked(results, q) {
  const start = q.trim().toLowerCase();
  const rows = (Array.isArray(results) ? results : []).filter((r) => r && typeof r.path === 'string' && r.path.startsWith('/') && typeof r.name === 'string');
  const score = (r) => (r.name.toLowerCase().startsWith(start) ? 0 : 1);
  return [...rows].sort((a, b) => score(a) - score(b));
}

export function SearchView({ api, narrow = false, lead = null }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const [q, setQ] = useState(asked);
  const [state, setState] = useState({ status: 'idle', results: [], more: false });
  useEffect(() => {
    asked = q;
    const words = q.trim();
    if (words.length < 2) { setState({ status: 'idle', results: [], more: false }); return undefined; }
    let live = true;
    setState((s) => ({ ...s, status: 'loading' }));
    const timer = setTimeout(async () => {
      try {
        const service = await projectsClient(api);
        if (!service) throw new Error('no service');
        const answer = await service.search(words.slice(0, 100));
        if (live) setState({ status: 'ready', results: ranked(answer?.results, words), more: !!answer?.more });
      } catch {
        if (live) setState({ status: 'error', results: [], more: false });
      }
    }, WAIT);
    return () => { live = false; clearTimeout(timer); };
  }, [q]);

  // A file shows in its folder with the pane; without room for one, full size.
  const open = (r) => void openRoute(api, r.dir || !narrow ? pagePath(r.path) : (paneAction({ name: r.name }) === 'edit' ? editPath : viewPath)(r.path));
  const folderName = (path) => (path === '/' ? t('browser.home') : path.slice(1));
  let body;
  if (state.status === 'idle') body = h(EmptyState, { icon: 'search', title: t('search.start'), description: t('search.scope') });
  else if (state.status === 'error') body = h(EmptyState, { icon: 'alert-triangle', title: t('search.failed') });
  else if (state.status === 'loading' && !state.results.length) body = h(Loading, { label: t('browser.loading') });
  else if (!state.results.length) body = h(EmptyState, { icon: 'search', title: t('browser.noMatch'), description: state.more ? t('search.more') : t('search.scope') });
  else {
    body = h('div', null,
      h(List, { label: t('search.results') }, state.results.map((r) => h(ListRow, {
        key: r.path, title: r.name, icon: r.dir ? 'folder' : r.name, folder: r.dir, subtitle: folderName(parentPath(r.path)),
        meta: narrow || r.dir ? undefined : [formatSize(r.size, locale), formatDate(r.modified, locale)],
        onClick: () => open(r),
      }))),
      state.more ? h('div', { style: { padding: '8px 16px' } }, h(Text, { size: 'xs', tone: 'muted' }, t('search.more'))) : null);
  }
  return h(Page, { flush: true },
    h(Toolbar, null,
      lead,
      h('div', { style: { flex: 1, minWidth: 0, maxWidth: 520 } }, h(SearchInput, { value: q, onChange: setQ, placeholder: t('search.placeholder'), label: t('search.title') }))),
    body);
}
