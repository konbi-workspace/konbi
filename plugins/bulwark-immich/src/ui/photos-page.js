// The Photos app (SPEC §4): a left menu like Drive's (Photos, Albums, Places,
// Favorites, Archive, Trash, Shared links) and the view on the right.
// Each person's own Immich key comes from konbi's provisioning service; "Connect Photos"
// only shows where Bulwark has none.

import { ShellBar, useShellEvents } from '../lib/shell-header.js';
import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Icon, Loading, Page, Text, ToolbarButton } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { createImmich, supportedVersion, toItem } from '../lib/immich.js';
import { connect, getConnection, serverOf, hasSite } from '../lib/connection.js';
import { createThumbs } from '../lib/thumbs.js';
import { ASSET_VIEWS, openRoute, parseRoute } from '../lib/routes.js';
import { fileName } from '../lib/format.js';
import { uploadFiles } from '../lib/upload.js';
import { PhoneUploadButton, UPLOAD_BUTTON_ROOM } from './phone-upload.js';
import { ListGrid, TimelineGrid, useSelection } from './grid.js';
import { Viewer } from './viewer.js';
import { AlbumPicker, AskName, Confirm, LinkDialog, ReduceDialog, ShareAlbumDialog, TagPicker } from './dialogs.js';
import { DEFAULTS as REDUCE_DEFAULTS, MAX_PICTURES, reducePhotos } from '../lib/reduce.js';
import { hasTags, setTag, tagName, tagsForPhotos } from '../lib/tags.js';
import { droppedIds, isPhotoDrag } from '../lib/drag.js';
import { AlbumsView, LinksView, PeopleView, PlacesView } from './collections.js';
import { Header } from './header.js';
import { Memories } from './memories.js';
import { hasMemos, publishPhotos } from '../lib/memo.js';
import { AppsView } from './apps-view.js';
import { WHILE_OPEN, markSeen } from '../lib/badge.js';
import { PhotosStatus, PhotosUsage, STATUS_HEIGHT, usePhotosFigures } from './status-bar.js';

export function PhotosPage({ path = '', menuTick, headerPress }) {
  useShellEvents(headerPress, menuTick);
  const api = getApi();
  const t = api.i18n.t;
  const [state, setState] = useState({ status: 'loading' });
  const flow = useRef(null);
  const refresh = useCallback(async () => {
    const server = await serverOf(api);
    if (!server) return setState({ status: 'notSet' });
    const conn = await getConnection(api, server);
    setState(conn ? { status: 'connected', server, conn } : { status: 'disconnected', server });
  }, []);
  useEffect(() => { void refresh(); return () => flow.current?.abort(); }, [refresh]);
  const start = useCallback(async () => {
    const controller = new AbortController();
    flow.current = controller;
    setState((s) => ({ ...s, status: 'approving' }));
    try {
      await connect(api, state.server, { signal: controller.signal, onCode: (c) => setState((s) => ({ ...s, status: 'waiting', ...c })) });
    } catch (err) {
      if (err?.code !== 'cancelled') api.toast?.error?.(t(`connect.error.${err?.code || 'unreachable'}`));
    }
    await refresh();
  }, [state.server, refresh]);

  if (state.status === 'loading') return h(Page, null, h(Loading, { label: t('app.loading') }));
  if (state.status === 'notSet') return h(Page, null, h(Alert, { tone: 'warning' }, t('app.notSet')));
  if (state.status === 'connected') return h(App, { api, origin: state.conn.origin, user: state.conn.username, path, onExpired: () => setState({ status: 'expired', server: state.server }) });
  const waiting = state.status === 'waiting';
  return h(Page, null, h('div', { style: { maxWidth: 480, margin: '12vh auto', display: 'flex', flexDirection: 'column', gap: 16 }, 'data-testid': 'photos-connect' },
    h(Text, { size: 'lg', weight: 'semibold' }, t(waiting ? 'connect.waitingTitle' : state.status === 'expired' ? 'connect.expiredTitle' : 'connect.title')),
    h(Text, { tone: 'muted' }, waiting ? t('connect.waiting', { code: state.code }) : t('connect.intro')),
    waiting
      ? h('div', { style: { display: 'flex', gap: 8 } },
          h(Button, { variant: 'secondary', onClick: () => void api.ui.openExternalUrl(state.loginUrl) }, t('connect.reopen')),
          h(Button, { variant: 'ghost', onClick: () => flow.current?.abort() }, t('connect.cancel')))
      : h('div', null, h(Button, { onClick: () => void start(), disabled: state.status === 'approving' }, t('connect.button')))));
}

const NAV = [
  { kind: 'photos', icon: 'photo', color: '--color-chart-1' },
  { kind: 'albums', icon: 'folder', color: '--color-warning' },
  { kind: 'places', icon: 'map-pin', color: '--color-chart-3' },
  { kind: 'people', icon: 'users', color: '--color-chart-2' },
  null,
  { kind: 'favorites', icon: 'heart', color: '--color-destructive' },
  { kind: 'archive', icon: 'archive', color: '--color-info' },
  { kind: 'links', icon: 'link', color: '--color-chart-4' },
  { kind: 'trash', icon: 'trash', color: '--color-muted-foreground' },
  null,
  { kind: 'apps', icon: 'device-mobile', color: '--color-chart-1' },
];
const NAV_FOR = { album: 'albums', place: 'places', person: 'people' };

function App({ api, origin, user, path, onExpired }) {
  const t = api.i18n.t;
  const site = hasSite(origin);
  // Shared links and the phone app need a site of their own (lib/connection.js).
  const nav = site ? NAV : NAV.filter((n, i) => !(n && ['links', 'apps'].includes(n.kind)) && !(n === null && NAV[i + 1]?.kind === 'apps'));
  const thumbs = useMemo(() => createThumbs(async (x) => x), []);
  const immich = useMemo(() => createImmich(api, origin, { onWait: () => thumbs.noteWait() }), [origin]);
  const route = parseRoute(path);
  const [version, setVersion] = useState(null);
  const [narrow, setNarrow] = useState(false);
  const [menu, setMenu] = useState(false);
  const [listed, setListed] = useState(null);       // what the view lists, for the status bar
  const figures = usePhotosFigures(immich, `${path} ${listed?.version ?? ''}`);
  useEffect(() => { immich.version().then(setVersion, () => setVersion({})); }, [immich]);
  useEffect(() => {
    const f = () => setNarrow(window.innerWidth < 760);
    f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f);
  }, []);
  useEffect(() => { setMenu(false); }, [path]);
  // Photos is open: the badge goes, and what arrives meanwhile is seen too.
  useEffect(() => {
    const seen = () => { if (!document.hidden) void markSeen(api).catch(() => {}); };
    seen();
    const timer = setInterval(seen, WHILE_OPEN);
    return () => { clearInterval(timer); seen(); };
  }, [api]);
  const go = (kind, id) => void openRoute(api, kind, id);
  // Upload (menu header, like Drive): into the open timeline or album, else the timeline.
  const uploadRef = useRef(null);
  const fileRef = useRef(null);
  const [pendingFiles, setPendingFiles] = useState(null);
  const pickFiles = (e) => {
    const f = [...e.target.files]; e.target.value = '';
    if (!f.length) return;
    if (uploadRef.current) uploadRef.current(f);
    else { setPendingFiles(f); go('photos'); }
    setMenu(false);
  };
  const onError = useCallback((err) => { if (err?.code === 'auth' || err?.code === 'no_credential') { onExpired(); return true; } return false; }, [onExpired]);

  if (version && version.major !== undefined && !supportedVersion(version)) {
    return h(Page, null, h(Alert, { tone: 'warning' }, t('app.version', { version: `${version.major}.${version.minor}.${version.patch}` })));
  }
  const active = NAV_FOR[route.kind] || route.kind;
  const side = h('nav', {
    'aria-label': t('app.title'), 'data-testid': 'photos-nav',
    style: { width: 256, flex: '0 0 256px', display: 'flex', flexDirection: 'column', borderInlineEnd: '1px solid var(--color-border)', background: 'var(--color-secondary, var(--color-background))', height: '100%', ...(narrow ? { position: 'fixed', inset: 0, zIndex: 40, width: '100%' } : {}) },
  },
    h('input', { ref: fileRef, type: 'file', multiple: true, accept: 'image/*,video/*', hidden: true, 'data-testid': 'photos-upload-input', onChange: pickFiles }),
    h(ShellBar, { on: narrow, title: t('app.title'), lead: 'back', onBack: () => setMenu(false), actions: h(ToolbarButton, { icon: 'upload', label: t('upload.button'), onClick: () => fileRef.current?.click() }), keepStyle: { display: 'contents' }, bar: 'div', barProps: { style: { display: 'flex', alignItems: 'center', gap: 8, height: 56, padding: '0 12px 0 14px', borderBottom: '1px solid var(--color-border)', fontWeight: 600, fontSize: 15 } } },
      h('span', { style: { flex: 1 } }, t('app.title')),
      h(ToolbarButton, { icon: 'upload', label: t('upload.button'), compact: true, onClick: () => fileRef.current?.click(), 'data-testid': 'photos-upload' }),
      narrow ? h('button', { type: 'button', onClick: () => setMenu(false), 'aria-label': t('viewer.close'), style: { border: 0, background: 'none', fontSize: 20, cursor: 'pointer', color: 'inherit' } }, '×') : null),
    h('div', { style: { flex: 1, overflowY: 'auto', padding: '6px 0' } }, nav.map((n, i) => (n
      ? n.kind === 'albums'
        ? h(AlbumsNav, { key: n.kind, api, immich, go, route, refresh: `${path} ${listed?.version ?? ''}`, color: `color-mix(in srgb, var(${n.color}) 80%, transparent)`, icon: n.icon, active: active === n.kind })
        : [h(NavRow, { key: n.kind, icon: n.icon, color: `color-mix(in srgb, var(${n.color}) 80%, transparent)`, label: t(`nav.${n.kind}`), active: active === n.kind, onClick: () => go(n.kind) }),
          n.kind === 'favorites' ? h(TagsNav, { key: 'tags', api, go, route, refresh: `${path} ${listed?.version ?? ''}` }) : null]
      : h('div', { key: `sep${i}`, style: { height: 1, background: 'var(--color-border)', margin: '6px 14px' } })))),
    h(PhotosUsage, { api, usage: figures.usage }));

  let view;
  const common = { api, immich, thumbs, origin, go, onError, narrow, openMenu: () => setMenu(true), uploadRef, pendingFiles, setPendingFiles, onListed: setListed };
  if (ASSET_VIEWS.includes(route.kind)) view = h(AssetsView, { key: `${route.kind}/${route.id || ''}`, ...common, route });
  else if (route.kind === 'albums') view = h(AlbumsView, common);
  else if (route.kind === 'places') view = h(PlacesView, common);
  else if (route.kind === 'people') view = h(PeopleView, common);
  else if (route.kind === 'links' && site) view = h(LinksView, common);
  else if (route.kind === 'apps' && site) view = h(AppsView, common);
  else view = h(AssetsView, { key: 'photos/', ...common, route: { kind: 'photos' } });

  return h('div', { style: { display: 'flex', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)' } },
    !narrow || menu ? side : null,
    h('main', { style: { flex: 1, minWidth: 0, height: '100%', display: 'flex', flexDirection: 'column' } },
      // The view scrolls above the status bar, which stays in sight (F18).
      h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto' } }, view),
      h(PhotosStatus, { api, stats: figures.stats, listed })));
}

const ALBUMS_OPEN = 'albumsOpen';

/** "Albums" in the menu, with the albums under it, unfolded or not as the person left them. */
function AlbumsNav({ api, immich, go, route, refresh, icon, color, active }) {
  const t = api.i18n.t;
  const [open, setOpen] = useState(false);
  const [albums, setAlbums] = useState([]);
  useEffect(() => { void Promise.resolve(api.storage.get(ALBUMS_OPEN)).then((v) => setOpen(v === true), () => {}); }, [api]);
  // A list that cannot be read leaves the menu as it was: the Albums page says why.
  useEffect(() => {
    if (open) immich.albums().then((list) => setAlbums([...list].sort((a, b) => a.albumName.localeCompare(b.albumName))), () => {});
  }, [open, refresh, immich]);
  const toggle = () => {
    setOpen(!open);
    void api.storage.set(ALBUMS_OPEN, !open, { sync: true });
  };
  const current = route.kind === 'album' ? route.id : null;
  const listed = open && albums.some((a) => a.id === current);
  return h('div', null,
    h('div', { style: { display: 'flex', alignItems: 'center' } },
      h('div', { style: { flex: 1, minWidth: 0 } }, h(NavRow, { icon, color, label: t('nav.albums'), active: active && !listed, onClick: () => go('albums') })),
      h('button', {
        type: 'button', onClick: toggle, 'aria-expanded': open, 'aria-label': t(open ? 'albums.fold' : 'albums.unfold'), title: t(open ? 'albums.fold' : 'albums.unfold'),
        'data-testid': 'albums-toggle', style: { display: 'flex', border: 0, background: 'none', cursor: 'pointer', padding: '7px 12px', color: 'var(--color-muted-foreground)' },
      }, h(Icon, { name: open ? 'chevron-down' : 'chevron-right', size: 'sm' }))),
    open ? h('div', { 'data-testid': 'albums-list' }, albums.map((a) => h('button', {
      key: a.id, type: 'button', title: a.albumName, onClick: () => go('album', a.id), 'aria-current': current === a.id ? 'page' : undefined,
      style: { display: 'block', width: '100%', border: 0, cursor: 'pointer', textAlign: 'start', padding: '5px 14px 5px 40px', font: 'inherit', fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        color: current === a.id ? 'var(--color-primary)' : 'var(--color-foreground)', background: current === a.id ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent', fontWeight: current === a.id ? 500 : 400 },
    }, a.albumName))) : null);
}

const TAGS_FOLDED = 'tagsFolded';

/** "Tags" in the menu, under Favorites: the person's own tags, each with its photos. */
export function TagsNav({ api, go, route, refresh }) {
  const t = api.i18n.t;
  const [open, setOpen] = useState(true);
  const [tags, setTags] = useState(null);                    // null: no tags here, or not read yet
  const [over, setOver] = useState(null);                    // the tag photos are held over
  useEffect(() => { void Promise.resolve(api.storage.get(TAGS_FOLDED)).then((v) => setOpen(v !== true), () => {}); }, [api]);
  useEffect(() => {
    let live = true;
    void hasTags(api).then((has) => (has ? tagsForPhotos(api) : null)).then((list) => { if (live) setTags(list); }, () => {});
    return () => { live = false; };
  }, [api, refresh]);
  if (!tags?.length) return null;
  const toggle = () => { setOpen(!open); void api.storage.set(TAGS_FOLDED, open, { sync: true }); };
  const current = route.kind === 'tag' ? route.id : null;
  // Photos dragged onto a tag take it.
  const drop = (tag) => ({
    onDragOver: (e) => { if (!isPhotoDrag(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(tag.id); },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null); },
    onDrop: async (e) => {
      if (!isPhotoDrag(e)) return;
      e.preventDefault(); setOver(null);
      const ids = droppedIds(e);
      if (!ids.length) return;
      try { await setTag(api, tag.photoId, ids, true); api.toast.success(t('tags.added', { count: ids.length, name: tag.name })); }
      catch { api.toast.error(t('tags.failed')); }
    },
  });
  return h('div', null,
    h('div', { style: { display: 'flex', alignItems: 'center' } },
      h('div', { style: { flex: 1, minWidth: 0 } }, h(NavRow, { icon: 'tags', color: 'color-mix(in srgb, var(--color-chart-5) 80%, transparent)', label: t('sel.tag'), active: !!current && !open, onClick: toggle })),
      h('button', {
        type: 'button', onClick: toggle, 'aria-expanded': open, 'aria-label': t(open ? 'tags.fold' : 'tags.unfold'), title: t(open ? 'tags.fold' : 'tags.unfold'),
        'data-testid': 'tags-toggle', style: { display: 'flex', border: 0, background: 'none', cursor: 'pointer', padding: '7px 12px', color: 'var(--color-muted-foreground)' },
      }, h(Icon, { name: open ? 'chevron-down' : 'chevron-right', size: 'sm' }))),
    open ? h('div', { 'data-testid': 'tags-list' }, tags.map((tag) => h('button', {
      key: tag.id, type: 'button', title: tag.name, onClick: () => go('tag', tag.photoId), ...drop(tag), 'aria-current': current === tag.photoId ? 'page' : undefined,
      style: { display: 'flex', alignItems: 'center', gap: 8, width: '100%', border: 0, cursor: 'pointer', textAlign: 'start', padding: '5px 14px 5px 40px', font: 'inherit', fontSize: 13.5,
        color: current === tag.photoId ? 'var(--color-primary)' : 'var(--color-foreground)', background: current === tag.photoId ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent', fontWeight: current === tag.photoId ? 500 : 400, ...(over === tag.id ? { outline: '2px solid var(--color-primary)', outlineOffset: -2 } : {}) },
    }, h('span', { style: { display: 'flex', flex: 'none', color: tag.color } }, h(Icon, { name: 'tag', size: 'sm' })), h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, tag.name)))) : null);
}

function NavRow({ icon, label, active, color, onClick }) {
  return h('button', {
    type: 'button', onClick, 'aria-current': active ? 'page' : undefined,
    style: { display: 'flex', alignItems: 'center', gap: 10, width: '100%', border: 0, cursor: 'pointer', textAlign: 'start', padding: '7px 14px', fontSize: 14, font: 'inherit',
      color: active ? 'var(--color-primary)' : 'var(--color-foreground)', background: active ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent', fontWeight: active ? 500 : 400 },
  }, h('span', { style: { display: 'flex', width: 16, color: active ? 'var(--color-primary)' : color } }, h(Icon, { name: icon, size: 'md' })), h('span', null, label));
}

/**
 * Photos of one kind: the timeline, favorites, archive, trash, an album (Immich's
 * timeline), or a place (a list). Selection toolbar, upload (timeline and albums), viewer.
 */
function AssetsView({ api, immich, thumbs, origin, route, go, onError, narrow, openMenu, uploadRef, pendingFiles, setPendingFiles, onListed }) {
  const t = api.i18n.t;
  const selection = useSelection();
  const [reload, setReload] = useState(0);
  const [open, setOpen] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [total, setTotal] = useState(null);
  const [subject, setSubject] = useState(null);     // the album
  const [list, setList] = useState(null);           // a place's photos
  const [upload, setUpload] = useState(null);       // { done, total, name }
  const [dragging, setDragging] = useState(false);
  const kind = route.kind;
  const flat = kind === 'place' || kind === 'tag' || kind === 'person' || kind === 'search';
  const opts = kind === 'album' ? { albumId: route.id } : { view: kind };
  const changed = () => { selection.clear(); setReload((n) => n + 1); if (flat) void loadList(); };

  const loadSubject = useCallback(async () => {
    try {
      if (kind === 'album') setSubject(await immich.album(route.id));
    } catch (err) { if (!onError(err)) api.toast.error(err.message); }
  }, [kind, route.id]);
  useEffect(() => { void loadSubject(); }, [loadSubject]);

  const loadList = useCallback(async () => {
    if (!flat) return;
    setList(null);
    try {
      const res = kind === 'search' ? await immich.smartSearch({ query: route.id, withExif: true })
        : await immich.metadataSearch(kind === 'tag' ? { tagIds: [route.id], withExif: true } : kind === 'person' ? { personIds: [route.id], withExif: true } : { city: route.id, withExif: true });
      if (kind === 'tag') setSubject({ tagName: await tagName(api, route.id).catch(() => '') });
      if (kind === 'person') setSubject({ personName: (await immich.person(route.id).catch(() => null))?.name || '' });
      const items = (res?.assets?.items || []).map(toItem);
      setList(items); setTotal(items.length);
    } catch (err) { if (!onError(err)) { api.toast.error(err.message); setList([]); } }
  }, [kind, route.id]);
  useEffect(() => { void loadList(); }, [loadList]);

  const ids = [...selection.selected];
  // The status bar: how many here, or selected; `version` changes when files may have.
  useEffect(() => {
    onListed?.(ids.length || total != null ? { count: ids.length || total, picked: ids.length > 0, version: `${reload}:${total}` } : null);
  }, [ids.length, total, reload]);
  useEffect(() => () => onListed?.(null), []);
  const doUpload = async (files) => {
    const arr = [...files];
    if (!arr.length) return;
    setUpload({ done: 0, total: arr.length, name: '' });
    try {
      const res = await uploadFiles(immich, arr, { albumId: kind === 'album' ? route.id : undefined, onProgress: setUpload });
      const parts = [t('upload.done', { count: res.uploaded.length })];
      if (res.duplicates) parts.push(t('upload.duplicates', { count: res.duplicates }));
      const big = res.skipped.filter((s) => s.reason === 'size').length;
      const other = res.skipped.length - big;
      if (big) parts.push(t('upload.tooBig', { count: big }));
      if (other) parts.push(t('upload.failed', { count: other }));
      (res.skipped.length ? api.toast.error : api.toast.success)(parts.join(' · '));
    } catch (err) { api.toast.error(err.message); }
    setUpload(null); changed();
  };

  const download = async (assetIds) => {
    try {
      if (assetIds.length === 1) {
        const a = await immich.asset(assetIds[0]);
        const bytes = await immich.original(assetIds[0]);
        await api.ui.downloadFile({ content: bytes, filename: a.originalFileName || 'photo', contentType: a.originalMimeType || 'application/octet-stream' });
      } else {
        api.toast.success(t('sel.preparingZip', { count: assetIds.length }));
        const bytes = await immich.archive(assetIds);
        await api.ui.downloadFile({ content: bytes, filename: fileName(subject?.albumName || t('app.title'), 'zip'), contentType: 'application/zip' });
      }
    } catch (err) { api.toast.error(err.status === 413 || /large|too_large/i.test(err.message) ? t('sel.tooLargeDownload') : err.message); }
  };
  // Lighter copies to download (F20). The photos themselves stay as they are.
  const [reducing, setReducing] = useState(false);
  const reduce = async (assetIds) => {
    if (assetIds.length > MAX_PICTURES) { api.toast.error(t('reduce.tooMany', { max: MAX_PICTURES })); return; }
    const options = await new Promise((resolve) => setDialog({ type: 'reduce', count: assetIds.length, done: resolve }));
    if (!options) return;
    setReducing(true);
    let note;
    try { note = await api.toast.progress(t('reduce.working', { count: assetIds.length })); } catch { /* the button says it too */ }
    try {
      const res = await reducePhotos(immich, assetIds, options, { zipName: fileName(subject?.albumName || t('app.title'), 'zip') });
      if (res.file) await api.ui.downloadFile(res.file);
      const parts = [t('reduce.done', { count: res.made })];
      if (res.preview) parts.push(t('reduce.preview', { count: res.preview }));
      if (res.kept) parts.push(t('reduce.kept', { count: res.kept }));
      if (res.skipped) parts.push(t('reduce.skipped', { count: res.skipped }));
      if (res.failed) parts.push(t('reduce.failed', { count: res.failed }));
      (res.failed || !res.made ? api.toast.error : api.toast.success)(parts.join(' · '));
    } catch (err) { if (!onError(err)) api.toast.error(err.message); }
    finally { setReducing(false); if (note) void api.toast.dismiss(note); }
  };
  const [memos, setMemos] = useState(false);
  useEffect(() => { let live = true; void hasMemos(api).then((has) => { if (live) setMemos(has); }); return () => { live = false; }; }, [api]);
  // The upload takes seconds: the button and a progress note say so, then that it is done.
  const [publishing, setPublishing] = useState(null);          // { key: the pictures, done }
  const sending = useRef(false);
  const memoState = (assetIds) => (publishing?.key !== assetIds.join(',') ? null : publishing.done ? 'done' : 'busy');
  const memo = async (assetIds) => {
    if (sending.current || memoState(assetIds)) return;
    sending.current = true;
    const key = assetIds.join(',');
    setPublishing({ key, done: false });
    let note;
    try { note = await api.toast.progress(t('memo.publishing')); } catch { /* the button says it too */ }
    try {
      const count = await publishPhotos(api, immich, assetIds);
      setPublishing({ key, done: true });
      api.toast.success(t(assetIds.length > count ? 'memo.first' : 'memo.published', { count }));
    } catch { setPublishing(null); api.toast.error(t('memo.failed')); }
    finally { sending.current = false; if (note) void api.toast.dismiss(note); }
  };
  const [tagging, setTagging] = useState(false);
  useEffect(() => { let live = true; void hasTags(api).then((has) => { if (live) setTagging(has); }); return () => { live = false; }; }, [api]);
  const actions = {
    tag: tagging ? (assetIds) => setDialog({ type: 'tags', ids: assetIds }) : undefined,
    memo: memos ? memo : undefined,
    memoState,
    origin: hasSite(origin) ? origin : null,
    changed,
    albumId: kind === 'album' ? route.id : undefined,   // an edited copy goes there too
    addToAlbum: (assetIds) => setDialog({ type: 'album', ids: assetIds }),
    share: hasSite(origin) ? (assetIds) => setDialog({ type: 'link', ids: assetIds }) : undefined,
    download,
  };

  const bulk = async (fn, msg) => { try { await fn(); api.toast.success(t(msg, { count: ids.length })); } catch (err) { api.toast.error(err.message); } changed(); };
  const ask = (conf) => new Promise((resolve) => setDialog({ type: 'confirm', ...conf, done: resolve }));
  const askName = (conf) => new Promise((resolve) => setDialog({ type: 'name', ...conf, done: resolve }));

  const trash = kind === 'trash';
  const selBar = ids.length ? h('div', { 'data-testid': 'selection-bar', style: { display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderBottom: '1px solid var(--color-border)', background: 'color-mix(in srgb, var(--color-primary) 8%, var(--color-background))', flexWrap: 'wrap', flex: 'none' } },
    h(Button, { variant: 'ghost', size: 'sm', onClick: selection.clear, 'aria-label': t('sel.clear') }, '×'),
    h(Text, { weight: 'semibold' }, t('sel.count', { count: ids.length })),
    h('div', { style: { flex: 1 } }),
    trash
      ? [h(Button, { key: 'r', size: 'sm', variant: 'secondary', onClick: () => void bulk(() => immich.restore(ids), 'sel.restored') }, t('sel.restore')),
         h(Button, { key: 'd', size: 'sm', variant: 'destructive', onClick: async () => { if (await ask({ title: t('sel.deleteForever', { count: ids.length }), text: t('sel.deleteForeverText'), danger: true, confirmLabel: t('sel.deleteForeverButton') })) void bulk(() => immich.remove(ids, true), 'sel.deletedForever'); } }, t('sel.deleteForeverButton'))]
      : [
          h(Button, { key: 'fav', size: 'sm', variant: 'secondary', onClick: () => void bulk(() => immich.update(ids, { isFavorite: kind !== 'favorites' }), kind === 'favorites' ? 'sel.unfavorited' : 'sel.favorited'), 'data-testid': 'sel-favorite' }, kind === 'favorites' ? t('sel.unfavorite') : t('sel.favorite')),
          h(Button, { key: 'alb', size: 'sm', variant: 'secondary', onClick: () => actions.addToAlbum(ids), 'data-testid': 'sel-album' }, t('sel.addToAlbum')),
          kind === 'album' && subject?.isOwner !== false ? h(Button, { key: 'rm', size: 'sm', variant: 'secondary', onClick: () => void bulk(() => immich.removeFromAlbum(route.id, ids), 'sel.removedFromAlbum') }, t('sel.removeFromAlbum')) : null,
          actions.tag ? h(Button, { key: 'tags', size: 'sm', variant: 'secondary', onClick: () => actions.tag(ids), 'data-testid': 'sel-tags' }, t('sel.tag')) : null,
          actions.share ? h(Button, { key: 'link', size: 'sm', variant: 'secondary', onClick: () => actions.share(ids), 'data-testid': 'sel-share' }, t('sel.share')) : null,
          h(Button, { key: 'dl', size: 'sm', variant: 'secondary', onClick: () => void download(ids) }, t('sel.download')),
          h(Button, { key: 'small', size: 'sm', variant: 'secondary', busy: reducing, onClick: () => void reduce(ids), 'data-testid': 'sel-reduce' }, t('sel.reduce')),
          actions.memo ? h(Button, { key: 'memo', size: 'sm', variant: 'secondary', busy: memoState(ids) === 'busy', icon: memoState(ids) === 'done' ? 'check' : undefined, disabled: memoState(ids) === 'done', onClick: () => void memo(ids), 'data-testid': 'sel-memo' },
            memoState(ids) ? null : h(Icon, { name: 'edit', size: 'sm' }), t(memoState(ids) === 'busy' ? 'memo.publishing' : memoState(ids) === 'done' ? 'memo.done' : 'memo.publish')) : null,
          h(Button, { key: 'arc', size: 'sm', variant: 'secondary', onClick: () => void bulk(() => immich.update(ids, { visibility: kind === 'archive' ? 'timeline' : 'archive' }), kind === 'archive' ? 'sel.unarchived' : 'sel.archived'), 'data-testid': 'sel-archive' }, kind === 'archive' ? t('sel.unarchive') : t('sel.archive')),
          h(Button, { key: 'del', size: 'sm', variant: 'destructive', onClick: () => void bulk(() => immich.remove(ids), 'sel.deleted'), 'data-testid': 'sel-delete' }, t('sel.delete')),
        ]) : null;

  const title = kind === 'album' ? (subject?.albumName ?? '…')
    : kind === 'place' ? route.id
    : kind === 'tag' ? `#${subject?.tagName || '…'}`
    : kind === 'person' ? (subject ? subject.personName || t('people.unnamed') : '…')
    : kind === 'search' ? t('search.title', { query: route.id })
    : t(`nav.${kind}`);
  const canUpload = kind === 'photos' || (kind === 'album' && subject && subject.isOwner !== false);
  const uploadTo = useRef(null); uploadTo.current = doUpload;
  // Phones: upload from the bottom right, unless pictures are selected.
  const phoneUpload = narrow && canUpload && !ids.length;
  const phoneFiles = useRef(null);
  const room = phoneUpload ? UPLOAD_BUTTON_ROOM : 0;
  useEffect(() => {
    if (!uploadRef) return undefined;
    uploadRef.current = canUpload ? (f) => uploadTo.current(f) : null;
    return () => { uploadRef.current = null; };
  }, [canUpload]);
  useEffect(() => {
    if (canUpload && pendingFiles?.length) { const f = pendingFiles; setPendingFiles(null); void doUpload(f); }
  }, [canUpload, pendingFiles]);
  const albumButtons = kind === 'album' && subject ? [
    h(Button, { key: 'share', size: 'sm', variant: 'secondary', onClick: () => setDialog({ type: 'albumShare', album: subject }), 'data-testid': 'album-share-button' }, t('album.share')),
    hasSite(origin) ? h(Button, { key: 'link', size: 'sm', variant: 'secondary', onClick: () => setDialog({ type: 'link', albumId: subject.id }) }, t('album.link')) : null,
    subject.isOwner !== false ? h(Button, { key: 'ren', size: 'sm', variant: 'ghost', onClick: async () => { const n = await askName({ title: t('album.rename'), label: t('album.name'), initial: subject.albumName }); if (n) { try { await immich.updateAlbum(subject.id, { albumName: n }); void loadSubject(); } catch (e) { api.toast.error(e.message); } } } }, t('album.rename')) : null,
    subject.isOwner !== false ? h(Button, { key: 'del', size: 'sm', variant: 'ghost', onClick: async () => { if (await ask({ title: t('album.deleteTitle', { name: subject.albumName }), text: t('album.deleteText'), danger: true, confirmLabel: t('album.delete') })) { try { await immich.deleteAlbum(subject.id); go('albums'); } catch (e) { api.toast.error(e.message); } } } }, t('album.delete')) : null,
  ] : [];
  const personButtons = kind === 'person' && subject ? [
    h(Button, { key: 'name', size: 'sm', variant: 'secondary', onClick: async () => { const n = await askName({ title: t('people.name'), label: t('people.nameLabel'), initial: subject.personName, confirmLabel: t('people.rename') }); if (n) { try { await immich.updatePerson(route.id, { name: n }); setSubject({ personName: n }); } catch (e) { api.toast.error(e.message); } } }, 'data-testid': 'person-rename' }, t('people.rename')),
  ] : [];
  return h('div', {
    style: { position: 'relative', display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 },
    onDragOver: canUpload ? (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); setDragging(true); } } : undefined,
    onDragLeave: canUpload ? (e) => { if (e.currentTarget === e.target) setDragging(false); } : undefined,
    onDrop: canUpload ? (e) => { e.preventDefault(); setDragging(false); void doUpload(e.dataTransfer.files); } : undefined,
  },
    h(Header, { api, title, sub: total != null ? t('app.count', { count: total }) : null, narrow, openMenu },
      ...albumButtons, ...personButtons,
      trash && total ? h(Button, { size: 'sm', variant: 'secondary', onClick: async () => { if (await ask({ title: t('trash.emptyTitle'), text: t('trash.emptyText'), danger: true, confirmLabel: t('trash.empty') })) { try { await immich.emptyTrash(); api.toast.success(t('trash.emptied')); } catch (e) { api.toast.error(e.message); } changed(); } } }, t('trash.empty')) : null,
    ),
    trash ? h('div', { style: { padding: '8px 16px 0', fontSize: 13, color: 'var(--color-muted-foreground)' } }, t('trash.note')) : null,
    upload ? h('div', { 'data-testid': 'upload-progress', style: { padding: '8px 16px', fontSize: 13, borderBottom: '1px solid var(--color-border)' } }, t('upload.progress', { done: upload.done, total: upload.total, name: upload.name })) : null,
    selBar,
    kind === 'photos' && !ids.length ? h(Memories, { api, immich, thumbs, onOpen: (l, i) => setOpen({ list: [...l], index: i }) }) : null,
    flat
      ? (list === null ? h('div', { style: { padding: 16 } }, h(Loading, { label: t('app.loading') })) : h(ListGrid, { api, immich, thumbs, items: list, selection, room, emptyText: t(kind === 'search' ? 'search.none' : `empty.${kind}`), onOpen: (l, i) => setOpen({ list: l, index: i }) }))
      : h(TimelineGrid, { api, immich, thumbs, opts, selection, reload, room, onError, onLoaded: ({ total: n }) => setTotal(n), onOpen: (l, i) => setOpen({ list: [...l], index: i }), emptyText: t(`empty.${kind}`) }),
    dragging ? h('div', { style: { position: 'absolute', inset: 8, border: '2px dashed var(--color-primary)', borderRadius: 12, background: 'color-mix(in srgb, var(--color-primary) 10%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', fontWeight: 600 } }, t('upload.drop')) : null,
    phoneUpload && !open ? h(PhoneUploadButton, { testid: 'photos-upload-button', above: STATUS_HEIGHT, label: t('upload.button'), disabled: !!upload, onClick: () => phoneFiles.current?.click() }) : null,
    phoneUpload ? h('input', { ref: phoneFiles, type: 'file', multiple: true, accept: 'image/*,video/*', hidden: true, 'data-testid': 'photos-upload-button-input', onChange: (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) void doUpload(f); } }) : null,
    open ? h(Viewer, { api, immich, list: open.list, index: open.index, actions, onIndex: (i) => setOpen((o) => ({ ...o, index: i })), onClose: () => { setOpen(null); setReload((n) => n + 1); } }) : null,
    dialog?.type === 'tags' ? h(TagPicker, { api, ids: dialog.ids, onDone: () => { setDialog(null); if (kind === 'tag') void loadList(); } }) : null,
    dialog?.type === 'reduce' ? h(ReduceDialog, { api, count: dialog.count, defaults: REDUCE_DEFAULTS, onDone: (v) => { setDialog(null); dialog.done(v); } }) : null,
    dialog?.type === 'album' ? h(AlbumPicker, { api, immich, ids: dialog.ids, onDone: (id) => { setDialog(null); if (id) selection.clear(); } }) : null,
    dialog?.type === 'link' ? h(LinkDialog, { api, immich, origin, ids: dialog.ids, albumId: dialog.albumId, onDone: () => setDialog(null) }) : null,
    dialog?.type === 'albumShare' ? h(ShareAlbumDialog, { api, immich, album: dialog.album, onDone: () => { setDialog(null); void loadSubject(); } }) : null,
    dialog?.type === 'confirm' ? h(Confirm, { api, ...dialog, onDone: (v) => { setDialog(null); dialog.done(v); } }) : null,
    dialog?.type === 'name' ? h(AskName, { api, ...dialog, onDone: (v) => { setDialog(null); dialog.done(v); } }) : null);
}
