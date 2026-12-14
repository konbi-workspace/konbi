// The Feed app: the news, all or those of a tag, or the sources.
import { useShellEvents } from '../lib/shell-header.js';
import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { EmptyState, Loading, Page, ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { newsClient } from '../lib/news.js';
import { actionOf } from '../lib/keys.js';
import { showCount } from '../lib/badge.js';
import { marked, order, step } from '../lib/read.js';
import { parseRoute, routePath } from '../lib/route.js';
import { reveal } from './scroll.js';
import { Help } from './shortcuts.js';
import { Notice } from './common.js';
import { Stories } from './stories.js';
import { Sources } from './sources.js';
import { Shell, useNarrow } from './shell.js';
import { ArticlePane } from './reader.js';

export function NewsPage({ active = true, path = '', headerPress, menuTick }) {
  useShellEvents(headerPress, menuTick);
  const api = getApi();
  const t = api.i18n.t;
  const locale = api.i18n.locale || undefined;
  const holder = useRef(null);
  if (!holder.current) holder.current = newsClient(api);
  const client = holder.current;
  // Where the page stands is in the address; shown at once, then the address follows.
  const [at, setAt] = useState(path);
  useEffect(() => { setAt(path); }, [path]);
  const { view, tag, selected } = parseRoute(at);       // selected: the article read beside the list
  const opened = useRef(false);                        // the article was opened from here: Back closes it
  const go = useCallback((next, replace = false) => {
    const to = routePath(next);
    setAt(to);
    void api.ui.openPage?.('news', to, replace ? { replace: true } : undefined);
  }, [api]);
  const single = useNarrow('(max-width: 1000px)');      // not room for the list and an article
  const [data, setData] = useState(null);
  const [sources, setSources] = useState(null);
  const [failed, setFailed] = useState(null);
  const [notice, setNotice] = useState(null);
  const [adding, setAdding] = useState(false);
  const [late, setLate] = useState(0);       // looks again for pictures that were still being made
  const asked = useRef(0);
  const answeredFor = useRef('');                    // the list the server has answered for
  const acting = useRef(0);                          // actions sent, not yet answered
  const [showRead, setShowRead] = useState(false);   // else only what is left to read
  const since = useRef(null);                        // this visit's start: what is read after stays listed
  const [help, setHelp] = useState(false);
  const root = useRef(null);

  const load = useCallback(async () => {
    if (acting.current) return;                      // the answer would still show what is being changed
    const mine = ++asked.current;
    try {
      // The news come along with the sources: the menu's tags stay right.
      const [found, followed] = await Promise.all([client.news(tag, !showRead, since.current), view === 'sources' ? client.sources() : null]);
      if (mine !== asked.current) return;
      since.current ??= found.since ?? null;
      answeredFor.current = `${tag}|${showRead}`;
      setData(found);
      if (followed) setSources(followed);
      setFailed(null);
    } catch (e) {
      if (mine === asked.current) setFailed(e.status === 403 ? 'app.none' : 'app.unreachable');
    }
  }, [client, view, tag, showRead]);

  useEffect(() => {
    if (!active) return;
    since.current = null; setLate(0);
    // What was shown last time is there at once; the server's answer replaces it.
    answeredFor.current = '';
    if (view === 'news') {
      const wanted = `${tag}|${showRead}`;
      void client.lastNews(tag, !showRead).then((kept) => { if (kept && answeredFor.current !== wanted) setData(kept); });
    }
    void load();
  }, [active, load]);

  const shown = view === 'sources' ? sources : data;
  // What is read here leaves the icon's number at once.
  useEffect(() => { if (data?.ready) void showCount(api, data.total); }, [api, data?.ready, data?.total]);
  const working = Boolean(shown) && (shown.busy || shown.ready === false);
  const unpictured = view === 'news' && Boolean(data?.items.some((s) => !s.image));
  const translating = view === 'news' && Boolean(data?.translating);
  useEffect(() => {
    if (!active) return undefined;
    // While the server works, every few seconds; then twice more for the pictures; then now and then.
    // The headlines' pictures are fetched first: they are looked for a little longer.
    const headless = view === 'news' && Boolean(data?.top.some((s) => !s.image));
    const wait = working ? 4000 : translating ? 2500 : (unpictured && late < 2) || (headless && late < 6) ? 6000 : 5 * 60 * 1000;
    const timer = setTimeout(() => { if (!working && !translating) setLate((n) => n + 1); void load(); }, wait);
    return () => clearTimeout(timer);
  }, [active, working, translating, unpictured, late, shown, load]);

  // What is clicked shows at once (`now` changes the sources shown); the server's answer then
  // replaces it, and puts it back if the action failed.
  const act = async (work, text, now) => {
    acting.current += 1;
    asked.current += 1;                              // an answer on its way is out of date
    setNotice({ busy: true, text: t('app.working') });
    if (now) setSources((s) => (s ? now(s) : s));
    let said = null;
    try {
      said = await work();
      setNotice(typeof text === 'function' ? text(said) : { text });
    } catch (e) {
      setNotice({ failed: true, text: t(e.code === 'last tag' ? 'tags.last' : 'app.failed') });
    }
    acting.current -= 1;
    await load();
    return said;
  };
  const without = (part, gone) => (s) => ({ ...s, groups: s.groups.map((g) => ({ ...g, [part]: g[part].filter((x) => !gone(x)) })) });
  const added = (said) => ({ failed: said.result !== 'added' && said.result !== 'ignored', text: t(`result.${said.result}`, { share: said.share ?? 0 }) });

  const addTag = (name) => act(() => client.addTag(name), (said) => {
    if (said.state !== 'refused') go({ tag: said.name });
    return { failed: said.state === 'refused', text: t(`tags.${said.state}`, { name: said.name }) };
  });
  const removeTag = (name) => { if (tag === name) go({ view }, true); return act(() => client.removeTag(name), t('tags.removed', { name }), (s) => ({ ...s, themes: s.themes.filter((x) => x !== name) })); };
  const addSource = async (url, theme, selector) => {
    setAdding(true);
    const adds = act(() => client.addSource(url, theme, selector), added);
    setNotice({ busy: true, text: t('add.looking') });
    const said = await adds;
    setAdding(false);
    return said?.result === 'added';
  };

  // The language read in: kept by the server, which translates into it.
  const setLanguage = async (choice) => {
    setData((d) => (d ? { ...d, language: { ...d.language, choice } } : d));
    try { await client.setLanguage(choice); await load(); } catch { setNotice({ failed: true, text: t('app.failed') }); }
  };

  // Read and unread: shown at once, told to the server behind.
  const mark = (url, read) => {
    setData((d) => marked(d, url, read));
    void client.mark([url], read).catch(() => setNotice({ failed: true, text: t('app.failed') }));
  };
  // Opening an article adds one step to the history; reading on from it replaces that step, and
  // closing it goes back over it.
  const close = () => {
    if (!selected) return;
    if (opened.current && api.ui.goBack) { opened.current = false; setAt(routePath({ view, tag })); void api.ui.goBack(); } else go({ view, tag }, true);
  };
  const openArticle = (url) => {
    if (!url) { close(); return; }
    if (url !== selected) {
      if (!selected) opened.current = true;
      go({ view, tag, selected: url }, Boolean(selected));
    }
    if (url && order(data).read.has(url) === false) mark(url, true);
  };
  const markAll = () => act(async () => { const said = await client.markAll(tag); since.current = null; return said; }, (said) => ({ text: t('read.all', { count: said.count }) }));
  const refresh = () => act(async () => { await client.refresh(); since.current = null; }, t('settings.refreshing'));

  // The keys, heard once the page has the focus (a click, or arriving on it).
  const keys = useRef(null);
  keys.current = (event) => {
    const what = actionOf(event);
    if (!what) return;
    if (help) { if (what === 'close' || what === 'help') { event.preventDefault(); setHelp(false); } return; }
    const { urls, read } = order(data);
    const move = (url) => {
      openArticle(url);
      requestAnimationFrame(() => reveal(root.current?.querySelector('[data-selected=true]'), url === urls[0]));
    };
    if (what === 'help') setHelp(true);
    else if (view !== 'news') return;
    else if (what === 'next' || what === 'previous') { if (urls.length) move(step(urls, selected, what === 'next' ? 1 : -1)); }
    else if (what === 'open') { if (!selected && urls.length) move(urls[0]); }
    else if (what === 'close') close();
    else if (what === 'scroll') {
      const box = root.current?.querySelector('[data-testid=article]')?.parentElement;
      box?.scrollBy?.({ top: (event.shiftKey ? -0.8 : 0.8) * box.clientHeight, behavior: 'smooth' });
    } else if (what === 'site') { if (selected && /^https?:\/\//i.test(selected)) void api.ui.openExternalUrl(selected); }
    else if (what === 'toggle') { if (selected) mark(selected, !read.has(selected)); }
    else if (what === 'all') void markAll();
    else if (what === 'unread') setShowRead((v) => !v);
    else if (what === 'refresh') void refresh();
    event.preventDefault();
  };
  useEffect(() => {
    if (!active) return undefined;
    const on = (e) => keys.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [active]);
  useEffect(() => { if (active) { window.focus?.(); root.current?.focus?.({ preventScroll: true }); } }, [active, Boolean(data)]);

  const show = (next, value) => { setNotice(null); opened.current = false; go(next === 'news' ? { tag: value } : { view: next }); };
  if (failed) return h(Page, null, h(EmptyState, { icon: 'rss', title: t(failed) }));
  const actions = view === 'news' ? [
    h(ToolbarButton, { key: 'read', icon: showRead ? 'eye' : 'eye-off', label: t(showRead ? 'read.onlyUnread' : 'read.showAll'), compact: true, active: showRead, onClick: () => setShowRead(!showRead) }),
    h(ToolbarButton, { key: 'all', icon: 'checks', label: t('read.markAll'), compact: true, onClick: () => void markAll() }),
  ] : null;
  const pane = view === 'news' ? h(ArticlePane, { api, client, url: selected, language: data?.language?.to ?? null, locale, single, onClose: close, read: selected ? order(data).read.has(selected) : false, onToggle: (r) => mark(selected, r) }) : null;
  return h('div', { ref: root, tabIndex: -1, style: { display: 'flex', flex: 1, height: '100%', minHeight: 0, outline: 'none' } },
    help ? h(Help, { api, onClose: () => setHelp(false) }) : null,
    h(Shell, { api, actions, language: data?.language?.choice, onLanguage: (v) => void setLanguage(v), view, tag, tags: data?.tags ?? [], total: showRead ? data?.listed ?? data?.total : data?.total /* the menu counts what is listed */, pane, reading: Boolean(selected), single, onPick: (v) => show('news', v), onSources: () => show('sources'), onAddTag: addTag },
    h(Notice, { notice: notice && { ...notice, busy: notice.busy || (!notice.failed && working), more: notice.busy ? '' : t('app.updating') } }),
    !shown ? h(Loading, { label: t('app.loading') })
      : view === 'news' ? h(Stories, { api, client, data, locale, showRead, selected, onOpen: openArticle })
        : h(Sources, {
          api, client, onSaved: () => act(async () => {}, t('feed.saved')), data: sources, busy: adding, onAdd: addSource, onRemoveTag: removeTag,
          onRemove: (s) => act(() => client.removeSource(s), t('source.removed', { name: s.name }),
            without('followed', (x) => x.feed === s.feed && x.page === s.page)),
          onOffer: (o, what) => {
            void act(() => client.offer(o.feed, what), added, without('offers', (x) => x.feed === o.feed));
            if (what === 'add') setNotice({ busy: true, text: t('add.looking') });
          },
        })));
}
