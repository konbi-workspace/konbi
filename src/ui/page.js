// The Tags app: the tags on the left, and the chosen one's things, app by app. Its address is
// /apps/tags, then tag/<id>; on a phone the two sides are two screens.
import { ShellBar, useShellEvents } from '../lib/shell-header.js';
import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { Button, Icon, Input, Loading, ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { tagService } from '../lib/service.js';
import { hashtags } from '../lib/memos.js';
import { offerInMail } from '../lib/mail.js';
import { offerInPhotos, thumbnail } from '../lib/photos.js';
import { feedTags } from '../lib/news.js';
import { gather, openArticle, openChat, openEvent, openFile, openMail, openMemo, openPhotos } from '../lib/items.js';
import { Dots, Edit } from './panel.js';

const muted = 'var(--color-muted-foreground)';
const line = '1px solid var(--color-border)';
const clip = { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const plain = { border: 0, background: 'none', cursor: 'pointer', font: 'inherit', color: 'inherit', textAlign: 'start', boxSizing: 'border-box' };
const header = { display: 'flex', alignItems: 'center', gap: 8, minHeight: 56, flex: 'none', padding: '0 14px', borderBottom: line, fontWeight: 600, fontSize: 15 };
const mark = (color, name = 'tag', size = 'sm') => h('span', { style: { display: 'flex', color } }, h(Icon, { name, size }));

function useNarrow() {
  const query = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 760px)') : null;
  const [narrow, setNarrow] = useState(() => query?.matches ?? false);
  useEffect(() => {
    const on = () => setNarrow(query.matches);
    query?.addEventListener?.('change', on);
    return () => query?.removeEventListener?.('change', on);
  }, []);
  return narrow;
}

const day = (time, locale) => { const d = new Date(time); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }); };

function Section({ id, title, icon, color, rows }) {
  if (!rows.length) return null;
  return h('section', { 'data-testid': `of-${id}`, style: { border: line, borderRadius: 14, overflow: 'hidden', flex: 'none' } },
    h('h2', { style: { display: 'flex', alignItems: 'center', gap: 8, margin: 0, padding: '10px 14px', fontSize: 13.5, fontWeight: 600, borderBottom: line } },
      mark(color, icon), title, h('span', { style: { color: muted, fontWeight: 400 } }, rows.length)),
    rows.map((r) => h('button', { key: r.key, type: 'button', onClick: r.open, title: r.name, 'aria-label': r.name, style: { ...plain, display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '8px 14px', fontSize: 14 } },
      mark(muted, r.icon), h('span', { style: { ...clip, flex: 1 } }, r.name), r.detail ? h('span', { style: { ...clip, maxWidth: '45%', fontSize: 12.5, color: muted } }, r.detail) : null)));
}

function Photo({ api, photo, open }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true; let made = null;
    void thumbnail(api, photo.id).then((u) => { made = u; if (live) setUrl(u); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [photo.id]);
  return h('button', { type: 'button', onClick: open, title: photo.name, 'aria-label': photo.name, style: { ...plain, width: 96, height: 96, padding: 0, borderRadius: 8, overflow: 'hidden', background: 'var(--color-muted)' } },
    url ? h('img', { src: url, alt: '', style: { width: '100%', height: '100%', objectFit: 'cover' } }) : null);
}

function PhotoSection({ api, title, photos }) {
  if (!photos.length) return null;
  return h('section', { 'data-testid': 'of-photos', style: { border: line, borderRadius: 14, overflow: 'hidden', flex: 'none' } },
    h('h2', { style: { display: 'flex', alignItems: 'center', gap: 8, margin: 0, padding: '10px 14px', fontSize: 13.5, fontWeight: 600, borderBottom: line } },
      mark('var(--color-chart-3, #ea580c)', 'photo'), title, h('span', { style: { color: muted, fontWeight: 400 } }, photos.length)),
    h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, padding: 12 } }, photos.map((p) => h(Photo, { key: p.id, api, photo: p, open: () => openPhotos(api, p) }))));
}

export function TagsPage({ path = '', active = true, headerPress, menuTick } = {}) {
  useShellEvents(headerPress, menuTick);
  const api = getApi();
  const t = api.i18n.t;
  const locale = api.i18n.locale || undefined;
  const narrow = useNarrow();
  const [at, setAt] = useState(path);
  useEffect(() => { setAt(path); }, [path]);
  const [service, setService] = useState(undefined);
  const [tags, setTags] = useState(null);
  const [found, setFound] = useState(null);
  const [themes, setThemes] = useState([]);              // Feed's own tags
  const [name, setName] = useState('');
  const [color, setColor] = useState('#2563eb');
  const [editing, setEditing] = useState(false);
  const pushed = useRef(false);                     // the tag was opened from the list: Back returns to it

  const read = useCallback(async (s) => {
    const found = (await s.list()).tags;
    await offerInMail(api, found);
    void offerInPhotos(api, found);
    setTags(found);
  }, [api]);
  useEffect(() => {
    if (!active) return;
    void tagService(api).then((s) => { setService(s); if (s) read(s).catch(() => setTags(false)); else setTags(false); });
  }, [active, api, read]);

  useEffect(() => { if (active) void feedTags(api).then(setThemes, () => {}); }, [active, api]);

  // Feed's tags that no konbi tag already names: listed apart, with their articles only.
  const feeds = themes.filter((n) => !tags?.some?.((x) => x.name.trim().toLocaleLowerCase() === n.trim().toLocaleLowerCase()))
    .map((n) => ({ id: `feed:${encodeURIComponent(n)}`, name: n, color: 'var(--color-muted-foreground)', feed: true }));
  const wanted = /^tag\/(.+)$/.exec(at)?.[1];
  const tag = tags ? [...tags, ...feeds].find((x) => x.id === wanted) ?? (narrow ? null : tags[0] ?? feeds[0] ?? null) : null;
  useEffect(() => {
    setEditing(false);
    if (!active || !tag || !service) return undefined;
    let live = true;
    setFound((f) => (f?.id === tag.id ? f : null));
    void gather(api, service, tag).then((f) => { if (live) setFound({ id: tag.id, ...f }); });
    return () => { live = false; };
  }, [active, service, tag?.id, tag?.name]);

  const go = (to, replace) => { setAt(to); void api.ui.openPage?.('tags', to, replace ? { replace: true } : undefined); };
  const pick = (id) => { if (narrow) pushed.current = true; go(`tag/${id}`); };
  const back = () => {
    if (pushed.current && api.ui.goBack) { pushed.current = false; setAt(''); void api.ui.goBack(); } else go('', true);
  };
  const failed = (err) => api.toast.error(t(err?.message === 'exists' ? 'panel.exists' : 'panel.failed'));
  const add = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    try { await service.create(name.trim(), color); setName(''); await read(service); } catch (err) { failed(err); }
  };
  const save = async (patch) => { try { await service.change(tag.id, patch); setEditing(false); await read(service); } catch (err) { failed(err); } };
  const remove = async () => { try { await service.remove(tag.id); setEditing(false); go('', true); await read(service); } catch (err) { failed(err); } };

  if (tags === false) return h('p', { style: { padding: 16, color: muted } }, t('panel.unavailable'));
  if (!tags) return h(Loading, { label: t('panel.loading') });

  const row = (x) => h('button', { key: x.id, type: 'button', 'data-testid': 'nav-tag', 'aria-current': tag?.id === x.id ? 'page' : undefined, onClick: () => pick(x.id),
    style: { ...plain, display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '7px 14px', fontSize: 14, ...(tag?.id === x.id ? { fontWeight: 500, background: 'color-mix(in srgb, var(--color-primary) 12%, transparent)' } : {}) } },
  mark(x.color, x.feed ? 'rss' : 'tag', 'md'), h('span', { style: { ...clip, flex: 1 } }, x.name), x.group ? h('span', { style: { fontSize: 12, color: muted } }, x.group) : null);

  const list = !narrow || !tag ? h('nav', { 'aria-label': t('panel.title'), style: { display: 'flex', flexDirection: 'column', width: narrow ? '100%' : 256, flex: narrow ? 1 : '0 0 256px', minWidth: 0, borderInlineEnd: narrow ? 0 : line, background: 'var(--color-secondary, var(--color-background))' } },
    h(ShellBar, { on: narrow, title: t('panel.title'), lead: 'none', bar: 'div', barProps: { style: header } }, t('panel.title')),
    h('div', { style: { flex: 1, overflowY: 'auto', padding: '6px 0' } },
      tags.map(row),
      feeds.length ? h('div', { style: { padding: '10px 14px 4px', fontSize: 12, fontWeight: 600, color: muted } }, t('page.feed')) : null,
      feeds.map(row),
      !tags.length ? h('p', { style: { padding: '0 14px', color: muted, fontSize: 13 } }, t('panel.none')) : null),
    h('form', { onSubmit: add, style: { padding: 12, borderTop: line, display: 'flex', flexDirection: 'column', gap: 8 } },
      h(Dots, { t, value: color, pick: setColor }),
      h('div', { style: { display: 'flex', gap: 6 } },
        h('div', { style: { flex: 1 } }, h(Input, { value: name, 'aria-label': t('panel.new'), placeholder: t('panel.new'), onChange: (e) => setName(e.target.value) })),
        h(Button, { type: 'submit', variant: 'secondary', icon: 'plus', disabled: !name.trim() }, t('panel.add'))))) : null;

  const things = found && tag && found.id === tag.id ? found : null;
  const sections = things ? [
    { id: 'articles', title: t('page.articles'), icon: 'rss', color: 'var(--color-chart-4, #ea580c)', rows: things.articles.map((a) => ({ key: a.url, icon: 'rss', name: a.title, detail: [a.source, day(a.at, locale)].filter(Boolean).join(' · '), open: () => openArticle(api, a) })) },
    { id: 'files', title: t('page.files'), icon: 'folder', color: 'var(--color-chart-1, #2563eb)', rows: things.files.map((f) => ({ key: f.path, icon: f.dir ? 'folder' : 'file', name: f.name, detail: f.path.split('/').slice(0, -1).join('/') || '/', open: () => openFile(api, f) })) },
    { id: 'mails', title: t('page.mails'), icon: 'mail', color: 'var(--color-chart-2, #16a34a)', rows: things.mails.map((m) => ({ key: m.id, icon: 'mail', name: m.subject || t('panel.noSubject'), detail: [m.from?.[0]?.name || m.from?.[0]?.email, day(m.receivedAt, locale)].filter(Boolean).join(' · '), open: () => openMail(api, m) })) },
    { id: 'events', title: t('page.events'), icon: 'calendar', color: 'var(--color-chart-4, #ca8a04)', rows: things.events.map((e) => ({ key: e.id, icon: 'calendar', name: e.title || t('panel.noTitle'), detail: day(e.start, locale), open: () => openEvent(api, e) })) },
    { id: 'chats', title: t('page.chats'), icon: 'message', color: 'var(--color-chart-2, #16a34a)', rows: things.chats.map((c) => ({ key: c.id, icon: 'message', name: c.text, detail: [c.who, c.room ? `#${c.room}` : '', day(c.at, locale)].filter(Boolean).join(' · '), open: () => openChat(api, c) })) },
    { id: 'memos', title: t('page.memos'), icon: 'edit', color: 'var(--color-chart-5, #7c3aed)', rows: things.memos.map((m) => ({ key: m.name, icon: 'edit', name: m.text, open: () => openMemo(api, m) })) },
  ] : [];

  const view = tag ? h('main', { style: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 } },
    h(ShellBar, { on: narrow, title: tag.name, lead: 'back', onBack: back, bar: 'div', barProps: { style: header }, actions: tag.feed ? null : h(ToolbarButton, { icon: 'pencil', label: t('panel.edit', { name: tag.name }), onClick: () => setEditing(!editing) }) },
      narrow ? h(ToolbarButton, { icon: 'arrow-left', label: t('page.back'), compact: true, onClick: back }) : null,
      mark(tag.color, 'tag', 'md'), h('h1', { 'data-testid': 'title', style: { ...clip, flex: 1, margin: 0, fontSize: 15, fontWeight: 600 } }, tag.name),
      tag.feed ? null : h(ToolbarButton, { icon: 'pencil', label: t('panel.edit', { name: tag.name }), compact: true, onClick: () => setEditing(!editing) })),
    h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } },
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12, padding: 14, maxWidth: 920, margin: '0 auto' } },
        editing && !tag.feed ? h(Edit, { key: tag.id, t, tag, save, remove, close: () => setEditing(false) }) : null,
        !things ? h(Loading, { label: t('panel.loading') }) : sections.map((s) => h(Section, { key: s.id, ...s })),
        things ? h(PhotoSection, { api, title: t('page.photos'), photos: things.photos }) : null,
        things && !things.photos.length && sections.every((s) => !s.rows.length) ? h('p', { style: { color: muted, textAlign: 'center', marginTop: 32 } }, t('panel.nothing')) : null,
        things && !tag.feed ? h('p', { style: { color: muted, fontSize: 12.5, margin: 0 } }, t('page.hint', { tag: `#${hashtags(tag)[0]}` })) : null))) : null;

  return h('div', { style: { display: 'flex', flex: 1, height: '100%', minHeight: 0, color: 'var(--color-foreground)', background: 'var(--color-background)' } }, list, view);
}
