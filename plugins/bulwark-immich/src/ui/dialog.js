// The plugin's dialog (api.ui.openDialog, slot "plugin-dialog"), opened from mail:
//   view 'attach'  pick photos for the message (F11): attach them (resized or original)
//                  or insert a link to them
//   view 'album'   pick an album to share in the message (F12)
// It resolves with onResult({ ... }); closing resolves null.

import { createElement as h, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Checkbox, Loading, Text } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { getConnection, serverOf, hasSite } from '../lib/connection.js';
import { createImmich } from '../lib/immich.js';
import { createThumbs } from '../lib/thumbs.js';
import { attachAssets, linkBlockHtml } from '../lib/mail.js';
import { expiryDate, linkUrl } from '../lib/format.js';
import { TimelineGrid, useSelection } from './grid.js';

export function PluginDialog(props) {
  const api = getApi();
  const t = api.i18n.t;
  const [conn, setConn] = useState(undefined);
  useEffect(() => { (async () => setConn(await getConnection(api, await serverOf(api))))(); }, []);
  const immich = useMemo(() => (conn ? createImmich(api, conn.origin) : null), [conn?.origin]);
  if (conn === undefined) return h(Loading, { label: t('app.loading') });
  if (!conn) return h('div', { style: { padding: 8 } }, h(Alert, { tone: 'warning' }, t('dialog.notConnected')),
    h(Button, { onClick: () => { void api.ui.openPage('photos', ''); props.onResult?.(null); } }, t('dialog.openPhotos')));
  if (props.view === 'attach') return h(AttachDialog, { ...props, api, immich, origin: conn.origin });
  if (props.view === 'album') return h(AlbumDialog, { ...props, api, immich, origin: conn.origin });
  return null;
}

function AttachDialog({ api, immich, origin, composerId, onResult }) {
  const t = api.i18n.t;
  const thumbs = useMemo(() => createThumbs(async (x) => x), []);
  const selection = useSelection();
  const [resized, setResized] = useState(true);
  const [busy, setBusy] = useState(null);
  const ids = [...selection.selected];
  const attach = async () => {
    setBusy({ done: 0, total: ids.length });
    try {
      const res = await attachAssets(api, immich, composerId, ids, { resized, onProgress: setBusy });
      onResult?.({ action: 'attached', attached: res.attached, tooLarge: res.tooLarge });
    } catch (err) { api.toast.error(err.message); setBusy(null); }
  };
  const link = async () => {
    setBusy({ done: 0, total: 1 });
    try {
      const expiresAt = expiryDate('30d');
      const res = await immich.createLink({ type: 'INDIVIDUAL', assetIds: ids, expiresAt, allowDownload: true, showMetadata: false });
      onResult?.({ action: 'link', html: linkBlockHtml(t, { title: t('mail.photosTitle', { count: ids.length }), url: linkUrl(origin, res), count: ids.length, expiresAt }, api.i18n.getLocale?.()) });
    } catch (err) { api.toast.error(err.message); setBusy(null); }
  };
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '70vh', minHeight: 360 }, 'data-testid': 'attach-dialog' },
    h(TimelineGrid, { api, immich, thumbs, opts: { view: 'photos' }, selection, onOpen: (l, i) => selection.click(l[i].id, l.map((a) => a.id), false) }),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, paddingTop: 10, borderTop: '1px solid var(--color-border)', flexWrap: 'wrap' } },
      h(Checkbox, { checked: resized, onChange: (v) => setResized(!!v), label: t('mail.resized') }),
      h('div', { style: { flex: 1 } }),
      busy ? h(Text, { tone: 'muted', size: 'sm' }, t('mail.attaching', { done: busy.done, total: busy.total })) : h(Text, { tone: 'muted', size: 'sm' }, t('sel.count', { count: ids.length })),
      h(Button, { variant: 'secondary', onClick: () => onResult?.(null) }, t('common.cancel')),
      hasSite(origin) ? h(Button, { variant: 'secondary', disabled: !ids.length || !!busy, onClick: () => void link(), 'data-testid': 'attach-link' }, t('mail.asLink')) : null,
      h(Button, { disabled: !ids.length || !!busy, onClick: () => void attach(), 'data-testid': 'attach-go' }, t('mail.attach'))));
}

function AlbumDialog({ api, immich, origin, onResult }) {
  const t = api.i18n.t;
  const [albums, setAlbums] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { immich.albums().then(setAlbums, (e) => { api.toast.error(e.message); setAlbums([]); }); }, []);
  const share = async (a) => {
    setBusy(true);
    try {
      const expiresAt = expiryDate('30d');
      const res = await immich.createLink({ type: 'ALBUM', albumId: a.id, expiresAt, allowDownload: true, showMetadata: false });
      onResult?.({ action: 'link', html: linkBlockHtml(t, { title: a.albumName, url: linkUrl(origin, res), count: a.assetCount, expiresAt }, api.i18n.getLocale?.()) });
    } catch (err) { api.toast.error(err.message); setBusy(false); }
  };
  if (albums === null) return h(Loading, { label: t('app.loading') });
  return h('div', { 'data-testid': 'album-dialog', style: { display: 'flex', flexDirection: 'column', gap: 8 } },
    h(Text, { tone: 'muted', size: 'sm' }, t('mail.albumHint')),
    albums.length === 0 ? h(Text, { tone: 'muted' }, t('albums.none')) : null,
    h('div', { style: { maxHeight: 360, overflowY: 'auto', display: 'flex', flexDirection: 'column' } }, albums.map((a) => h('button', {
      key: a.id, type: 'button', disabled: busy, onClick: () => void share(a), 'data-testid': 'album-choice',
      style: { display: 'flex', justifyContent: 'space-between', gap: 8, padding: '9px 10px', border: 0, borderRadius: 6, background: 'transparent', color: 'inherit', cursor: 'pointer', font: 'inherit', textAlign: 'start' },
      onMouseEnter: (e) => { e.currentTarget.style.background = 'var(--color-muted)'; }, onMouseLeave: (e) => { e.currentTarget.style.background = 'transparent'; },
    }, h('span', null, a.albumName), h('span', { style: { color: 'var(--color-muted-foreground)', fontSize: 12 } }, t('app.count', { count: a.assetCount }))))),
    h('div', { style: { display: 'flex', justifyContent: 'flex-end' } }, h(Button, { variant: 'secondary', onClick: () => onResult?.(null) }, t('common.cancel'))));
}
