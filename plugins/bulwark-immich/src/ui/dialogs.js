// Dialogs inside the Photos app (overlays in its own frame): pick an album, make a
// shared link, share an album with members, confirm, ask for a name.

import { createElement as h, useEffect, useState } from 'react';
import { Button, Checkbox, Field, Icon, Input, Loading, Select, Text } from '@plugin-host/ui';
import { expiryDate, linkUrl } from '../lib/format.js';
import { carried, setTag, tagsForPhotos } from '../lib/tags.js';

export function Modal({ title, children, onClose, width = 460, testid }) {
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  return h('div', {
    style: { position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 },
    onMouseDown: (e) => { if (e.target === e.currentTarget) onClose(); },
  },
    h('div', {
      role: 'dialog', 'aria-modal': 'true', 'aria-label': title, 'data-testid': testid,
      style: { width, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', background: 'var(--color-background)', color: 'var(--color-foreground)', borderRadius: 12, border: '1px solid var(--color-border)', boxShadow: '0 12px 40px rgba(0,0,0,.3)', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 },
    },
      h('div', { style: { fontWeight: 600, fontSize: 16 } }, title),
      children));
}

const footer = (...buttons) => h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 } }, ...buttons);

export function Confirm({ api, title, text, danger, confirmLabel, onDone }) {
  const t = api.i18n.t;
  return h(Modal, { title, onClose: () => onDone(false), testid: 'photos-confirm' },
    text ? h(Text, { tone: 'muted' }, text) : null,
    footer(h(Button, { variant: 'secondary', onClick: () => onDone(false) }, t('common.cancel')),
      h(Button, { variant: danger ? 'destructive' : 'primary', onClick: () => onDone(true) }, confirmLabel || t('common.ok'))));
}

export function AskName({ api, title, label, initial = '', confirmLabel, onDone }) {
  const t = api.i18n.t;
  const [name, setName] = useState(initial);
  const ok = () => { if (name.trim()) onDone(name.trim()); };
  return h(Modal, { title, onClose: () => onDone(null), testid: 'photos-name' },
    h(Input, { value: name, autoFocus: true, 'aria-label': label, placeholder: label, onChange: (e) => setName(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') ok(); } }),
    footer(h(Button, { variant: 'secondary', onClick: () => onDone(null) }, t('common.cancel')), h(Button, { onClick: ok, disabled: !name.trim() }, confirmLabel || t('common.ok'))));
}

const digits = (v) => String(v).replace(/[^\d]/g, '');

/** The size and quality of lighter copies. Resolves onDone(options|null). */
export function ReduceDialog({ api, count, defaults, onDone }) {
  const t = api.i18n.t;
  const [options, setOptions] = useState(() => ({ ...defaults }));
  const set = (key) => (e) => { const v = digits(e.target.value); setOptions((o) => ({ ...o, [key]: v })); };
  return h(Modal, { title: t('reduce.title', { count }), onClose: () => onDone(null), testid: 'photos-reduce' },
    h(Text, { tone: 'muted', size: 'sm' }, t('reduce.about')),
    h(Field, { label: t('reduce.maxSide'), hint: t('reduce.maxSideHint') }, h(Input, { type: 'number', min: 0, value: options.max, onChange: set('max') })),
    h(Field, { label: t('reduce.quality'), hint: t('reduce.qualityHint') }, h(Input, { type: 'number', min: 1, max: 100, value: options.quality, onChange: set('quality') })),
    footer(h(Button, { variant: 'secondary', onClick: () => onDone(null) }, t('common.cancel')),
      h(Button, { onClick: () => onDone(options), 'data-testid': 'reduce-go' }, t('sel.download'))));
}

/** Pick an album for `ids`, or make a new one. Resolves onDone(albumId|null). */
export function AlbumPicker({ api, immich, ids, onDone }) {
  const t = api.i18n.t;
  const [albums, setAlbums] = useState(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { immich.albums().then((a) => setAlbums(a.filter((x) => x.isOwner !== false || x.albumUsers))).catch((e) => { api.toast.error(e.message); setAlbums([]); }); }, []);
  const add = async (album) => {
    setBusy(true);
    try {
      const res = await immich.addToAlbum(album.id, ids);
      const n = Array.isArray(res) ? res.filter((r) => r.success).length : ids.length;
      api.toast.success(t('album.added', { count: n, name: album.albumName }));
      onDone(album.id);
    } catch (e) { api.toast.error(e.message); setBusy(false); }
  };
  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const a = await immich.createAlbum(name.trim(), ids);
      api.toast.success(t('album.created', { name: a.albumName }));
      onDone(a.id);
    } catch (e) { api.toast.error(e.message); setBusy(false); }
  };
  return h(Modal, { title: t('sel.addToAlbumCount', { count: ids.length }), onClose: () => onDone(null), testid: 'album-picker' },
    h('div', { style: { display: 'flex', gap: 8 } },
      h('div', { style: { flex: 1 } }, h(Input, { value: name, placeholder: t('album.newName'), 'aria-label': t('album.newName'), onChange: (e) => setName(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') void create(); } })),
      h(Button, { onClick: () => void create(), disabled: busy || !name.trim() }, t('album.create'))),
    albums === null ? h(Loading, {}) : h('div', { style: { display: 'flex', flexDirection: 'column', maxHeight: 320, overflowY: 'auto' } },
      albums.length === 0 ? h(Text, { tone: 'muted' }, t('albums.none')) : null,
      albums.map((a) => h('button', {
        key: a.id, type: 'button', disabled: busy, onClick: () => void add(a), 'data-testid': 'album-choice',
        style: { display: 'flex', justifyContent: 'space-between', gap: 8, padding: '9px 10px', border: 0, borderRadius: 6, background: 'transparent', color: 'inherit', cursor: 'pointer', font: 'inherit', textAlign: 'start' },
        onMouseEnter: (e) => { e.currentTarget.style.background = 'var(--color-muted)'; }, onMouseLeave: (e) => { e.currentTarget.style.background = 'transparent'; },
      }, h('span', null, a.albumName), h('span', { style: { color: 'var(--color-muted-foreground)', fontSize: 12 } }, a.assetCount)))),
    footer(h(Button, { variant: 'secondary', onClick: () => onDone(null) }, t('common.cancel'))));
}

/**
 * A public link to photos (ids) or an album (albumId), on Immich's share page.
 * Location and camera details stay hidden unless asked (SPEC F9).
 */
export function LinkDialog({ api, immich, origin, ids, albumId, onDone }) {
  const t = api.i18n.t;
  const [expiry, setExpiry] = useState('7d');
  const [download, setDownload] = useState(true);
  const [meta, setMeta] = useState(false);
  const [password, setPassword] = useState('');
  const [link, setLink] = useState(null);
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try {
      const body = albumId ? { type: 'ALBUM', albumId } : { type: 'INDIVIDUAL', assetIds: ids };
      const res = await immich.createLink({ ...body, expiresAt: expiryDate(expiry), allowDownload: download, showMetadata: meta, allowUpload: false, ...(password ? { password } : {}) });
      setLink(linkUrl(origin, res));
    } catch (e) { api.toast.error(e.message); }
    setBusy(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); api.toast.success(t('link.copied')); }
    catch { api.toast.info?.(link) ?? api.toast.success(link); }
  };
  return h(Modal, { title: albumId ? t('link.titleAlbum') : t('link.title', { count: ids.length }), onClose: () => onDone(link), testid: 'link-dialog' },
    link
      ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          h(Text, { tone: 'muted' }, t('link.ready')),
          h(Input, { value: link, readOnly: true, 'aria-label': t('link.address'), 'data-testid': 'link-url', onFocus: (e) => e.target.select() }),
          footer(h(Button, { variant: 'secondary', onClick: () => onDone(link) }, t('common.close')), h(Button, { onClick: () => void copy() }, t('link.copy'))))
      : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
          h('label', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 } }, h('span', null, t('link.expiry')),
            h(Select, { value: expiry, 'aria-label': t('link.expiry'), onChange: (e) => setExpiry(e?.target ? e.target.value : e), options: ['1d', '7d', '30d', 'never'].map((v) => ({ value: v, label: t(`link.expiry.${v}`) })) })),
          h(Checkbox, { checked: download, onChange: (v) => setDownload(v?.target ? v.target.checked : !!v), label: t('link.allowDownload') }),
          h(Checkbox, { checked: meta, onChange: (v) => setMeta(v?.target ? v.target.checked : !!v), label: t('link.showMetadata') }),
          h(Input, { value: password, type: 'password', placeholder: t('link.password'), 'aria-label': t('link.password'), onChange: (e) => setPassword(e.target.value) }),
          footer(h(Button, { variant: 'secondary', onClick: () => onDone(null) }, t('common.cancel')), h(Button, { onClick: () => void make(), disabled: busy, 'data-testid': 'link-create' }, t('link.create')))));
}

/** Share an album with konbi members (Immich users), as viewer or editor. */
export function ShareAlbumDialog({ api, immich, album, onDone }) {
  const t = api.i18n.t;
  const [users, setUsers] = useState(null);
  const [role, setRole] = useState('viewer');
  const [busy, setBusy] = useState(false);
  const [current, setCurrent] = useState(album.albumUsers || []);
  useEffect(() => { immich.users().then(setUsers).catch((e) => { api.toast.error(e.message); setUsers([]); }); }, []);
  const shared = new Set(current.map((u) => u.user?.id));
  const owner = album.ownerId || album.owner?.id;
  const add = async (u) => {
    setBusy(true);
    try { const a = await immich.shareAlbum(album.id, [{ userId: u.id, role }]); setCurrent(a.albumUsers || []); api.toast.success(t('albumShare.added', { name: u.name })); }
    catch (e) { api.toast.error(e.message); }
    setBusy(false);
  };
  const remove = async (u) => {
    setBusy(true);
    try { await immich.unshareAlbum(album.id, u.id); setCurrent((c) => c.filter((x) => x.user?.id !== u.id)); }
    catch (e) { api.toast.error(e.message); }
    setBusy(false);
  };
  return h(Modal, { title: t('albumShare.title', { name: album.albumName }), onClose: () => onDone(true), testid: 'album-share' },
    h('label', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 } }, h('span', null, t('albumShare.role')),
      h(Select, { value: role, 'aria-label': t('albumShare.role'), onChange: (e) => setRole(e?.target ? e.target.value : e), options: [{ value: 'viewer', label: t('albumShare.viewer') }, { value: 'editor', label: t('albumShare.editor') }] })),
    users === null ? h(Loading, {}) : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 340, overflowY: 'auto' } },
      users.filter((u) => u.id !== owner).map((u) => {
        const on = shared.has(u.id);
        const r = current.find((x) => x.user?.id === u.id)?.role;
        return h('div', { key: u.id, style: { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 4px' } },
          h('div', { style: { flex: 1, minWidth: 0 } }, h('div', null, u.name), h('div', { style: { fontSize: 12, color: 'var(--color-muted-foreground)' } }, u.email, on ? ` · ${t(`albumShare.${r || 'viewer'}`)}` : '')),
          on ? h(Button, { variant: 'ghost', size: 'sm', disabled: busy, onClick: () => void remove(u) }, t('albumShare.remove'))
            : h(Button, { variant: 'secondary', size: 'sm', disabled: busy, onClick: () => void add(u), 'data-testid': 'album-share-add' }, t('albumShare.add')));
      })),
    footer(h(Button, { onClick: () => onDone(true) }, t('common.done'))));
}

/** The person's tags on the chosen photos: ticked where all of them carry it; a tick applies at once. */
export function TagPicker({ api, ids, onDone }) {
  const t = api.i18n.t;
  const [tags, setTags] = useState(null);
  const [on, setOn] = useState({});
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const found = await tagsForPhotos(api);
        const sets = await Promise.all(found.map((x) => carried(api, x.photoId)));
        if (!live) return;
        setOn(Object.fromEntries(found.map((x, i) => [x.id, ids.every((id) => sets[i].has(id))])));
        setTags(found);
      } catch { if (live) { setTags([]); api.toast.error(t('tags.failed')); } }
    })();
    return () => { live = false; };
  }, []);
  const toggle = async (tag) => {
    const next = !on[tag.id];
    setOn((now) => ({ ...now, [tag.id]: next }));
    try { await setTag(api, tag.photoId, ids, next); } catch { setOn((now) => ({ ...now, [tag.id]: !next })); api.toast.error(t('tags.failed')); }
  };
  return h(Modal, { title: t('tags.title', { count: ids.length }), onClose: () => onDone(), testid: 'photos-tags' },
    !tags ? h(Loading, { label: t('app.loading') })
      : !tags.length ? h(Text, null, t('tags.none'))
        : h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } }, tags.map((tag) => h('button', { key: tag.id, type: 'button', 'aria-pressed': !!on[tag.id], onClick: () => void toggle(tag),
          style: { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 12px', borderRadius: 14, cursor: 'pointer', font: 'inherit', fontSize: 13.5, color: 'inherit', border: `1px solid ${on[tag.id] ? tag.color : 'var(--color-border)'}`, background: on[tag.id] ? `color-mix(in srgb, ${tag.color} 22%, transparent)` : 'transparent' } },
        h('span', { style: { display: 'flex', color: tag.color } }, h(Icon, { name: 'tag', size: 'sm' })), tag.name, on[tag.id] ? ' ✓' : ''))),
    footer(h(Button, { key: 'ok', onClick: () => onDone() }, t('tags.close'))));
}
