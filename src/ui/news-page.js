// The News app: the news and their tags, or the sources.
import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { EmptyState, Loading, Page, PageHeader, Segmented } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { newsClient } from '../lib/news.js';
import { Notice } from './common.js';
import { Stories } from './stories.js';
import { Sources } from './sources.js';

export function NewsPage({ active = true }) {
  const api = getApi();
  const t = api.i18n.t;
  const locale = api.i18n.locale || undefined;
  const holder = useRef(null);
  if (!holder.current) holder.current = newsClient(api);
  const client = holder.current;
  const [view, setView] = useState('news');
  const [tag, setTag] = useState(null);
  const [data, setData] = useState(null);
  const [sources, setSources] = useState(null);
  const [failed, setFailed] = useState(null);
  const [notice, setNotice] = useState(null);
  const [adding, setAdding] = useState(false);
  const [late, setLate] = useState(0);       // looks again for pictures that were still being made
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const found = view === 'news' ? await client.news(tag) : await client.sources();
      if (mine !== asked.current) return;
      (view === 'news' ? setData : setSources)(found);
      setFailed(null);
    } catch (e) {
      if (mine === asked.current) setFailed(e.status === 403 ? 'app.none' : 'app.unreachable');
    }
  }, [client, view, tag]);

  useEffect(() => { if (active) { setLate(0); void load(); } }, [active, load]);

  const shown = view === 'news' ? data : sources;
  const working = Boolean(shown) && (shown.busy || shown.ready === false);
  const unpictured = view === 'news' && Boolean(data?.items.some((s) => !s.image));
  useEffect(() => {
    if (!active) return undefined;
    // While the server works, every few seconds; then twice more for the pictures; then now and then.
    const wait = working ? 4000 : unpictured && late < 2 ? 8000 : 5 * 60 * 1000;
    const timer = setTimeout(() => { if (!working) setLate((n) => n + 1); void load(); }, wait);
    return () => clearTimeout(timer);
  }, [active, working, unpictured, late, shown, load]);

  const act = async (work, text) => {
    try {
      const said = await work();
      setNotice(typeof text === 'function' ? text(said) : { text });
      await load();
      return said;
    } catch (e) {
      setNotice({ failed: true, text: t(e.code === 'last tag' ? 'tags.last' : 'app.failed') });
      return null;
    }
  };
  const added = (said) => ({ failed: said.result !== 'added' && said.result !== 'ignored', text: t(`result.${said.result}`, { share: said.share ?? 0 }) });

  const addTag = (name) => act(() => client.addTag(name), (said) => {
    if (said.state !== 'refused') setTag(said.name);
    return { failed: said.state === 'refused', text: t(`tags.${said.state}`, { name: said.name }) };
  });
  const removeTag = (name) => { if (tag === name) setTag(null); return act(() => client.removeTag(name), t('tags.removed', { name })); };
  const addSource = async (url, theme, selector) => {
    setAdding(true);
    setNotice({ busy: true, text: t('add.looking') });
    const said = await act(() => client.addSource(url, theme, selector), added);
    setAdding(false);
    return said?.result === 'added';
  };

  if (failed) return h(Page, null, h(EmptyState, { icon: 'rss', title: t(failed) }));
  return h(Page, { wide: true },
    h(PageHeader, { title: t('page.title'), description: t('page.hint'), icon: 'rss' }),
    h(Segmented, { label: t('page.title'), value: view, onChange: (v) => { setNotice(null); setView(v); }, options: [{ value: 'news', label: t('view.news') }, { value: 'sources', label: t('view.sources') }] }),
    h(Notice, { notice: notice && { ...notice, busy: notice.busy || (!notice.failed && working), more: t('app.updating') } }),
    !shown ? h(Loading, { label: t('app.loading') })
      : view === 'news' ? h(Stories, { api, client, data, tag, locale, onPick: (v) => { setNotice(null); setTag(v); }, onAdd: addTag })
        : h(Sources, {
          api, data: sources, busy: adding, onAdd: addSource, onRemoveTag: removeTag,
          onRemove: (s) => act(() => client.removeSource(s), t('source.removed', { name: s.name })),
          onOffer: (o, what) => act(() => client.offer(o.feed, what), added),
        }));
}
