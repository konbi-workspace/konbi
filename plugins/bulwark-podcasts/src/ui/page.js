// The Podcasts app: a left menu as konbi's other apps, one header, the view, and the player.
import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { Button, EmptyState, Icon, Loading, ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { podcastClient } from '../lib/client.js';
import { parseRoute, routePath } from '../lib/route.js';
import { forget, mark, setPlayerHost } from '../lib/player.js';
import { ShellBar, useShellEvents } from '../lib/shell-header.js';
import { HEADER, line, muted, plain, usePlayer } from './bits.js';
import { Bar, Playing } from './player-bar.js';
import { AddAddress, Directory, Episodes, Shows } from './views.js';

// Folded or not, kept with the account so a reload or another device finds it as left.
const SHOWS_FOLDED = 'showsFolded';
let foldedShows = false;

const tint = (token) => `color-mix(in srgb, var(${token}) 80%, transparent)`;

function useNarrow() {
  const query = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width: 760px)') : null;
  const [narrow, setNarrow] = useState(() => query?.matches ?? false);
  useEffect(() => {
    const on = () => setNarrow(query.matches);
    query?.addEventListener?.('change', on);
    return () => query?.removeEventListener?.('change', on);
  }, []);
  return narrow;
}

function Row({ icon, color, label, count, active, onClick }) {
  return h('button', { type: 'button', onClick, 'aria-current': active ? 'page' : undefined,
    style: { ...plain, display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 36, padding: '0 12px 0 14px', fontSize: 14, color: active ? 'var(--color-primary)' : 'var(--color-foreground)', background: active ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent' } },
  h('span', { style: { display: 'flex', width: 16, color: active ? 'var(--color-primary)' : color } }, h(Icon, { name: icon, size: 'md' })),
  h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label),
  count ? h('span', { style: muted }, count) : null);
}

export function PodcastsPage({ active = true, path = '', headerPress, menuTick }) {
  useShellEvents(headerPress, menuTick);
  const api = getApi();
  const t = api.i18n.t;
  const holder = useRef(null);
  if (!holder.current) holder.current = podcastClient(api);
  const client = holder.current;
  setPlayerHost(api, client);
  const state = usePlayer();
  const narrow = useNarrow();
  const [menu, setMenu] = useState(false);
  const [folded, setFolded] = useState(() => foldedShows);
  useEffect(() => {
    let live = true;
    void Promise.resolve(api.storage?.get(SHOWS_FOLDED)).then((v) => { if (live && typeof v === 'boolean') { foldedShows = v; setFolded(v); } }, () => {});
    return () => { live = false; };
  }, [api]);
  const fold = () => {
    foldedShows = !folded; setFolded(!folded);
    void Promise.resolve(api.storage?.set(SHOWS_FOLDED, !folded, { sync: true })).catch(() => {});
  };
  const [at, setAt] = useState(path);
  useEffect(() => { setAt(path); }, [path]);
  const route = parseRoute(at);
  // Once stopped, "Now playing" has nothing to show.
  const view = route.view === 'playing' && !state.episode ? 'latest' : route.view;
  const { arg } = route;
  const where = routePath({ view, arg });
  const go = useCallback((next) => {
    const to = routePath(next);
    setMenu(false);
    setAt(to);
    void api.ui.openPage?.('podcasts', to);
  }, [api]);
  const [data, setData] = useState(null);
  const [show, setShow] = useState(null);
  const [gone, setGone] = useState(null);       // the show that could not be read
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState(null);   // said on the view it is about only
  const asked = useRef(0);
  const busy = useRef(new Set());
  useEffect(() => { setNotice((n) => (n?.where === where ? n : null)); }, [where]);

  const load = useCallback(async () => {
    const mine = ++asked.current;               // only the latest answer counts
    const since = Date.now();
    try {
      const next = await client.shows();
      if (mine !== asked.current) return;
      forget(since);
      setData(next); setFailed(false);
    } catch { if (mine === asked.current) setFailed(true); return; }
    if (view !== 'show') return;
    try {
      const next = await client.show(arg);
      if (mine === asked.current) { setShow(next); setGone(null); }
    } catch { if (mine === asked.current) { setShow(null); setGone(arg); } }
  }, [client, view, arg]);
  useEffect(() => { if (active) void load(); }, [active, load]);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => void load(), 60_000);
    return () => clearInterval(timer);
  }, [active, load]);

  /** One request at a time for the same thing. */
  const once = async (key, work) => {
    if (busy.current.has(key)) return false;
    busy.current.add(key);
    try { return await work(); } finally { busy.current.delete(key); }
  };
  /** True when the show is followed, now or already. */
  const follow = (url) => once(url, async () => {
    setNotice(null);
    try {
      const said = await client.add(url);
      const good = ['added', 'known', 'moved'].includes(said.result);
      setNotice({ where, failed: !good, text: t(`result.${said.result}`) });
      if (good) await load();
      return good;
    } catch { setNotice({ where, failed: true, text: t('app.failed') }); return false; }
  });
  const remove = () => once(`remove ${show.id}`, async () => {
    try { await client.remove(show.id); setNotice({ where: 'shows', text: t('show.removed', { name: show.title }) }); go({ view: 'shows' }); }
    catch { setNotice({ where, failed: true, text: t('app.failed') }); }
  });

  const onMark = (episode, done) => once(`mark ${episode.id}`, async () => {
    try { await mark(episode, done); await load(); }
    catch { setNotice({ where, failed: true, text: t('app.failed') }); }
  });

  const shows = data?.shows ?? [];
  const titles = Object.fromEntries(shows.map((s) => [s.id, s.title]));
  const latest = data?.latest ?? [];
  const started = data?.started ?? latest.filter((e) => e.pos && !e.done);
  const none = (key, button) => h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 } },
    h(EmptyState, { icon: 'headphones', title: t(key) }),
    button ? h(Button, { onClick: () => go({ view: 'directory' }) }, t('open.directory')) : null);

  let body;
  if (view === 'directory') body = h(Directory, { api, client, cat: arg, onCat: (name) => go({ view: 'directory', arg: name }), onFollow: follow });
  else if (view === 'add') body = h(AddAddress, { api, onFollow: follow });
  else if (view === 'playing' && state.episode) body = h(Playing, { api, client, state });
  else if (failed && !data) body = h(EmptyState, { icon: 'headphones', title: t('app.unreachable') });
  else if (!data) body = h(Loading, { label: t('app.loading') });
  else if (view === 'shows') body = h(Shows, { api, client, shows, onShow: (id) => go({ view: 'show', arg: id }) });
  else if (view === 'show') {
    if (gone === arg) body = h(EmptyState, { icon: 'headphones', title: t('show.gone') });
    else body = String(show?.id) !== arg ? h(Loading, { label: t('app.loading') }) : h('div', { 'data-testid': 'show' },
      h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } },
        show.link ? h(Button, { variant: 'ghost', size: 'sm', onClick: () => void api.ui.openExternalUrl(show.link) }, t('show.site')) : null,
        h(Button, { variant: 'ghost', size: 'sm', onClick: () => void remove() }, t('show.remove'))),
      h(Episodes, { api, client, state, onMark, list: show.episodes.map((e) => ({ ...e, show: show.id, showTitle: show.title })), empty: h('p', { style: muted }, t('show.none')) }));
  } else {
    const list = (view === 'started' ? started : latest).map((e) => ({ ...e, showTitle: e.showTitle || titles[e.show] }));
    body = h(Episodes, { api, client, state, onMark, list, empty: view === 'started' ? none('empty.started') : none('empty.latest', true) });
  }

  const title = view === 'show' ? (String(show?.id) === arg ? show.title : null) ?? titles[Number(arg)] ?? t('view.shows') : t(`view.${view}`);
  const section = (label) => h('div', { style: { padding: '12px 14px 4px', fontSize: 14, fontWeight: 600 } }, label);
  const side = h('nav', { 'aria-label': t('nav.menu'), style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, borderInlineEnd: line, background: 'var(--color-secondary, var(--color-background))', ...(narrow ? { position: 'fixed', inset: 0, zIndex: 20, width: '100%' } : { width: 256, flex: '0 0 256px' }) } },
    h(ShellBar, { on: narrow, title: t('page.title'), lead: 'back', onBack: () => setMenu(false), bar: 'div', barProps: { style: HEADER } },
      narrow ? h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: () => setMenu(false) }) : null,
      h('span', { style: { flex: 1 } }, t('page.title'))),
    h('div', { 'data-testid': 'menu-scroll', style: { flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', padding: '4px 0' } },
      section(t('menu.listen')),
      h(Row, { icon: 'headphones', color: tint('--color-chart-1'), label: t('view.latest'), count: latest.length, active: view === 'latest', onClick: () => go({ view: 'latest' }) }),
      h(Row, { icon: 'clock', color: tint('--color-chart-3'), label: t('view.started'), count: started.length, active: view === 'started', onClick: () => go({ view: 'started' }) }),
      section(t('menu.find')),
      h(Row, { icon: 'compass', color: tint('--color-chart-2'), label: t('view.directory'), active: view === 'directory', onClick: () => go({ view: 'directory' }) }),
      h(Row, { icon: 'plus', color: tint('--color-chart-5'), label: t('view.add'), active: view === 'add', onClick: () => go({ view: 'add' }) }),
      h('button', { type: 'button', 'data-testid': 'fold-shows', 'aria-expanded': !folded, onClick: fold,
        style: { ...plain, display: 'flex', alignItems: 'center', gap: 6, width: '100%', minHeight: 36, padding: '8px 14px 4px', fontSize: 14, fontWeight: 600 } },
        h('span', { style: { display: 'inline-flex', color: 'var(--color-muted-foreground)' } }, h(Icon, { name: folded ? 'chevron-right' : 'chevron-down', size: 'xs' })),
        t('menu.shows')),
      folded ? null : shows.map((s) => h(Row, { key: s.id, icon: 'rss', color: tint('--color-chart-4'), label: s.title, count: s.unplayed, active: view === 'show' && arg === String(s.id), onClick: () => go({ view: 'show', arg: s.id }) }))));
  const add = h(ToolbarButton, { icon: 'plus', label: t('view.add'), compact: true, onClick: () => go({ view: 'add' }) });

  return h('div', { style: { display: 'flex', flex: 1, height: '100%', minHeight: 0, color: 'var(--color-foreground)', background: 'var(--color-background)' } },
    !narrow || menu ? side : null,
    h('main', { style: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, height: '100%' } },
      h(ShellBar, { on: narrow, title, lead: 'menu', onMenu: () => setMenu(true), actions: add, bar: 'header', barProps: { style: HEADER } },
        narrow ? h(ToolbarButton, { icon: 'menu-2', label: t('nav.menu'), compact: true, onClick: () => setMenu(true) }) : null,
        h('h1', { 'data-testid': 'title', style: { margin: 0, fontSize: 15, fontWeight: 600, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, title),
        add),
      // On a phone the main views are one touch away.
      narrow ? h('div', { style: { display: 'flex', gap: 4, padding: '6px 8px', borderBottom: line, flex: 'none' } }, ['latest', 'shows', 'directory'].map((v) => h('button', { key: v, type: 'button', onClick: () => go({ view: v }), 'aria-current': view === v ? 'page' : undefined,
        style: { ...plain, flex: 1, minHeight: 44, textAlign: 'center', borderRadius: 999, fontSize: 13, fontWeight: view === v ? 600 : 400, color: view === v ? 'var(--color-primary)' : 'var(--color-muted-foreground)', background: view === v ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent' } }, t(`view.${v}`)))) : null,
      h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto', padding: 16 } },
        notice ? h('div', { role: 'status', 'data-testid': 'notice', style: { fontSize: 13, padding: '8px 12px', marginBottom: 10, borderRadius: 8, border: line, background: 'var(--color-muted)' } }, `${notice.failed ? '⚠' : '✓'} ${notice.text}`) : null,
        h('div', { style: { maxWidth: 920, margin: '0 auto' } }, body)),
      view === 'playing' ? null : h(Bar, { api, client, state, narrow, onOpen: () => go({ view: 'playing' }) })));
}
