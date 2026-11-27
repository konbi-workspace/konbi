// Collection views of the Photos app: albums (F3), people (F4), places (F6) and my
// shared links (F9). Each is a grid of cards with a cover picture through the proxy.

import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Loading, Text } from '@plugin-host/ui';
import { linkUrl } from '../lib/format.js';
import { Header } from './header.js';
import { AskName, Confirm } from './dialogs.js';

/** A cover image (an asset thumbnail or a person's face), loaded when visible. */
function Cover({ thumbs, load, cacheKey, round, size = 160 }) {
  const ref = useRef(null);
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!cacheKey) return undefined;
    let live = true;
    const io = new IntersectionObserver((es) => {
      if (es[0].isIntersecting) thumbs.get(cacheKey, async () => ({ bytes: await load(), type: 'image/jpeg' })).then((u) => { if (live) setUrl(u); }, () => {});
    }, { rootMargin: '300px 0px' });
    io.observe(ref.current);
    return () => { live = false; io.disconnect(); };
  }, [cacheKey]);
  return h('div', { ref, style: { width: '100%', aspectRatio: '1', borderRadius: round ? '50%' : 8, overflow: 'hidden', background: 'var(--color-muted)', maxWidth: round ? size : undefined, margin: round ? '0 auto' : undefined } },
    url ? h('img', { src: url, alt: '', style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' } }) : null);
}

function Cards({ children, min = 170 }) {
  return h('div', { style: { flex: 1, overflowY: 'auto', padding: 16, minHeight: 0 } },
    h('div', { style: { display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))`, gap: 16 } }, children));
}

function Card({ cover, title, sub, onClick, testid }) {
  return h('button', { type: 'button', onClick, 'data-testid': testid, style: { display: 'flex', flexDirection: 'column', gap: 6, border: 0, padding: 0, background: 'none', color: 'inherit', cursor: 'pointer', textAlign: 'start', font: 'inherit', minWidth: 0 } },
    cover,
    h('div', { style: { fontWeight: 500, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, title),
    sub ? h('div', { style: { fontSize: 12, color: 'var(--color-muted-foreground)' } }, sub) : null);
}

function useLoad(fn, onError, api) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    setError(null);
    try { setData(await fn()); } catch (err) { if (!onError(err)) setError(err); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const t = api.i18n.t;
  const fallback = error ? h('div', { style: { padding: 16 } }, h(Alert, { tone: 'danger' }, t('app.error', { message: error.message })), h(Button, { onClick: () => void load() }, t('app.retry')))
    : data === null ? h('div', { style: { padding: 16 } }, h(Loading, { label: t('app.loading') })) : null;
  return { data, load, fallback };
}

/** An album konbi keeps for a team group (sftpgo-hooks/group_albums.py). */
export const isGroupAlbum = (a) => /\(konbi group album\)/.test(a?.description || '');

export function AlbumsView({ api, immich, thumbs, go, onError, narrow, openMenu }) {
  const t = api.i18n.t;
  const [filter, setFilter] = useState('all');
  const [naming, setNaming] = useState(false);
  const { data, fallback } = useLoad(() => immich.albums(), onError, api);
  const locale = api.i18n.getLocale?.() || undefined;
  const list = (data || []).filter((a) => (filter === 'mine' ? a.shared !== true || a.isOwner !== false : filter === 'shared' ? a.shared : true));
  const tab = (v) => h(Button, { key: v, size: 'sm', variant: filter === v ? 'secondary' : 'ghost', onClick: () => setFilter(v) }, t(`albums.${v}`));
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    h(Header, { api, title: t('nav.albums'), sub: data ? t('albums.count', { count: data.length }) : null, narrow, openMenu },
      tab('all'), tab('shared'),
      h(Button, { size: 'sm', icon: 'plus', onClick: () => setNaming(true), 'data-testid': 'album-new' }, t('album.new'))),
    fallback || (list.length === 0 ? h('div', { style: { padding: 48, textAlign: 'center' } }, h(Text, { tone: 'muted' }, t('albums.none')))
      : h(Cards, null, list.map((a) => h(Card, {
          key: a.id, testid: 'album-card', onClick: () => go('album', a.id), title: a.albumName,
          sub: [t('app.count', { count: a.assetCount }), isGroupAlbum(a) ? t('albums.groupMark') : a.shared ? t('albums.sharedMark') : null, a.startDate ? new Date(a.startDate).toLocaleDateString(locale, { year: 'numeric', month: 'short' }) : null].filter(Boolean).join(' · '),
          cover: h(Cover, { thumbs, cacheKey: a.albumThumbnailAssetId, load: () => immich.thumbnail(a.albumThumbnailAssetId) }),
        })))),
    naming ? h(AskName, { api, title: t('album.new'), label: t('album.name'), confirmLabel: t('album.create'), onDone: async (name) => {
      setNaming(false);
      if (!name) return;
      try { const a = await immich.createAlbum(name); go('album', a.id); } catch (e) { api.toast.error(e.message); }
    } }) : null);
}

export function PeopleView({ api, immich, thumbs, go, onError, narrow, openMenu }) {
  const t = api.i18n.t;
  const { data, fallback } = useLoad(() => immich.people(), onError, api);
  const people = data?.people || [];
  const named = people.filter((p) => p.name);
  const unnamed = people.filter((p) => !p.name);
  const card = (p) => h(Card, {
    key: p.id, testid: 'person-card', onClick: () => go('person', p.id), title: p.name || t('people.unnamed'),
    cover: h(Cover, { thumbs, round: true, cacheKey: `person:${p.id}:${p.updatedAt || ''}`, load: () => immich.personThumb(p.id) }),
  });
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    h(Header, { api, title: t('nav.people'), sub: data ? t('people.count', { count: people.length }) : null, narrow, openMenu }),
    fallback || (people.length === 0
      ? h('div', { style: { padding: 48, textAlign: 'center' } }, h(Text, { tone: 'muted' }, t('people.none')))
      : h(Cards, { min: 130 }, [...named, ...unnamed].map(card))));
}

export function PlacesView({ api, immich, thumbs, go, onError, narrow, openMenu }) {
  const t = api.i18n.t;
  const { data, fallback } = useLoad(() => immich.cities(), onError, api);
  const places = (data || []).filter((a) => a.exifInfo?.city);
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    h(Header, { api, title: t('nav.places'), sub: data ? t('places.count', { count: places.length }) : null, narrow, openMenu }),
    fallback || (places.length === 0
      ? h('div', { style: { padding: 48, textAlign: 'center' } }, h(Text, { tone: 'muted' }, t('places.none')))
      : h(Cards, null, places.map((a) => h(Card, {
          key: a.id, testid: 'place-card', onClick: () => go('place', a.exifInfo.city), title: a.exifInfo.city, sub: a.exifInfo.country,
          cover: h(Cover, { thumbs, cacheKey: a.id, load: () => immich.thumbnail(a.id) }),
        })))));
}

export function LinksView({ api, immich, origin, onError, narrow, openMenu }) {
  const t = api.i18n.t;
  const { data, load, fallback } = useLoad(() => immich.links(), onError, api);
  const [confirm, setConfirm] = useState(null);
  const locale = api.i18n.getLocale?.() || undefined;
  const copy = async (url) => { try { await navigator.clipboard.writeText(url); api.toast.success(t('link.copied')); } catch { api.toast.success(url); } };
  const links = data || [];
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    h(Header, { api, title: t('nav.links'), sub: data ? t('links.count', { count: links.length }) : null, narrow, openMenu }),
    fallback || (links.length === 0
      ? h('div', { style: { padding: 48, textAlign: 'center' } }, h(Text, { tone: 'muted' }, t('links.none')))
      : h('div', { style: { flex: 1, overflowY: 'auto', padding: '8px 16px' } }, links.map((l) => {
          const url = linkUrl(origin, l);
          const what = l.album ? l.album.albumName : t('links.photos', { count: l.assets?.length || 0 });
          const expired = l.expiresAt && new Date(l.expiresAt) < new Date();
          const until = l.expiresAt ? t(expired ? 'links.expired' : 'links.until', { date: new Date(l.expiresAt).toLocaleDateString(locale, { dateStyle: 'medium' }) }) : t('links.never');
          return h('div', { key: l.id, 'data-testid': 'link-row', style: { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--color-border)', flexWrap: 'wrap' } },
            h('div', { style: { flex: 1, minWidth: 200 } },
              h('div', { style: { fontWeight: 500 } }, what),
              h('div', { style: { fontSize: 12, color: 'var(--color-muted-foreground)' } }, [until, l.password ? t('links.password') : null, l.allowDownload ? t('links.download') : null].filter(Boolean).join(' · ')),
              h('div', { style: { fontSize: 12, color: 'var(--color-muted-foreground)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, url)),
            h(Button, { size: 'sm', variant: 'secondary', onClick: () => void copy(url) }, t('link.copy')),
            h(Button, { size: 'sm', variant: 'ghost', onClick: () => void api.ui.openExternalUrl(url) }, t('links.open')),
            h(Button, { size: 'sm', variant: 'ghost', onClick: () => setConfirm(l), 'data-testid': 'link-revoke' }, t('links.revoke')));
        }))),
    confirm ? h(Confirm, { api, title: t('links.revokeTitle'), text: t('links.revokeText'), danger: true, confirmLabel: t('links.revoke'), onDone: async (ok) => {
      const l = confirm; setConfirm(null);
      if (!ok) return;
      try { await immich.deleteLink(l.id); api.toast.success(t('links.revoked')); void load(); } catch (e) { api.toast.error(e.message); }
    } }) : null);
}
