// The panel: the open mail's tags (in Mail), then every tag, unfolding to its files and mails.
import { createElement as h, useCallback, useEffect, useState } from 'react';
import { Button, Icon, Input, Loading } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { COLORS, keywordsFor, labelsOf, offerInMail, setOnMail } from '../lib/mail.js';
import { tagService } from '../lib/service.js';
import { setOnEvent } from '../lib/events.js';
import { hashtags } from '../lib/memos.js';
import { driveTarget, gather, openChat, openEvent, openFile, openMail, openMemo, openPhotos } from '../lib/items.js';
import { offerInPhotos } from '../lib/photos.js';

export { driveTarget };

const muted = 'var(--color-muted-foreground)';
const row = { display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box', border: 0, background: 'none', cursor: 'pointer', textAlign: 'start', font: 'inherit', fontSize: 14, color: 'inherit', padding: '6px 12px' };
const clip = { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const mark = (color, name = 'tag') => h('span', { style: { display: 'flex', color } }, h(Icon, { name, size: 'sm' }));

/** Where the panel stands: the mail open in Mail, read again every second (nothing tells a frame). */
function useOpenMail(api, on) {
  const [mail, setMail] = useState(null);
  const [keywords, setKeywords] = useState([]);
  const read = useCallback(async () => {
    const open = on ? await api.storage.get('openMail') : null;
    setMail((now) => (now?.id === open?.id ? now : open || null));
  }, [api, on]);
  useEffect(() => {
    void read();
    const timer = setInterval(() => void read(), 1000);
    return () => clearInterval(timer);
  }, [read]);
  const reread = useCallback(() => {
    if (!mail) { setKeywords([]); return; }
    api.email.get(mail.id).then((full) => setKeywords(full?.keywords || []), () => setKeywords([]));
  }, [api, mail]);
  useEffect(reread, [reread]);
  useEffect(() => { const timer = setInterval(reread, 4000); return () => clearInterval(timer); }, [reread]);
  return { mail, keywords, reread };
}

function TagItems({ api, service, tag, changed }) {
  const t = api.i18n.t;
  const [found, setFound] = useState(null);
  useEffect(() => {
    let live = true;
    void gather(api, service, tag).then((f) => { if (live) setFound(f); });
    return () => { live = false; };
  }, [tag.id, changed]);
  if (!found) return h('div', { style: { padding: '4px 34px' } }, h(Loading, { label: t('panel.loading') }));
  const line = (key, icon, label, onClick) => h('button', { key, type: 'button', onClick, title: label, style: { ...row, padding: '4px 12px 4px 34px', fontSize: 13 } }, mark(muted, icon), h('span', { style: clip }, label));
  return h('div', { 'data-testid': 'tag-items' },
    found.files.map((f) => line(f.path, f.dir ? 'folder' : 'file', f.name, () => openFile(api, f))),
    found.mails.map((m) => line(m.id, 'mail', m.subject || t('panel.noSubject'), () => openMail(api, m))),
    found.events.map((e) => line(e.id, 'calendar', `${e.start.slice(0, 10)} · ${e.title || t('panel.noTitle')}`, () => openEvent(api, e))),
    found.memos.map((m) => line(m.name, 'edit', m.text, () => openMemo(api, m))),
    found.chats.map((c) => line(c.id, 'message', `${c.who}: ${c.text}`, () => openChat(api, c))),
    found.photos.length ? line('photos', 'photo', t('panel.photos', { count: found.photos.length }), () => openPhotos(api, found.photos[0])) : null,
    !found.files.length && !found.mails.length && !found.events.length && !found.memos.length && !found.chats.length && !found.photos.length ? h('div', { style: { padding: '2px 34px 6px', fontSize: 12.5, color: muted } }, t('panel.nothing')) : null,
    !found.memos.length ? h('div', { style: { padding: '0 12px 6px 34px', fontSize: 12, color: muted } }, t('panel.memoHint', { tag: `#${hashtags(tag)[0]}` })) : null);
}

/** The chips of what is open: pressed where it carries the tag. */
export function Chips({ testid, caption, title, tags, on, toggle }) {
  return h('section', { 'data-testid': testid, style: { padding: '8px 12px 12px', borderBottom: '1px solid var(--color-border)' } },
    h('div', { style: { fontSize: 12, color: muted } }, caption),
    title ? h('div', { style: { ...clip, fontWeight: 500 } }, title) : null,
    h('div', { style: { height: 8 } }),
    h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } }, tags.map((tag) => h('button', { key: tag.id, type: 'button', 'aria-pressed': on(tag), onClick: () => void toggle(tag),
      style: { display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 9px', borderRadius: 12, cursor: 'pointer', font: 'inherit', fontSize: 12.5, color: 'inherit', border: `1px solid ${on(tag) ? tag.color : 'var(--color-border)'}`, background: on(tag) ? `color-mix(in srgb, ${tag.color} 18%, transparent)` : 'transparent' } },
    mark(tag.color, on(tag) ? 'check' : 'tag'), tag.name))));
}

export const Dots = ({ t, value, pick }) => h('div', { role: 'radiogroup', 'aria-label': t('panel.color'), style: { display: 'flex', gap: 6 } }, Object.entries(COLORS).map(([hex, word]) =>
  h('button', { key: hex, type: 'button', role: 'radio', 'aria-checked': value === hex, 'aria-label': word, onClick: () => pick(hex), style: { width: 18, height: 18, borderRadius: 9, border: 0, padding: 0, cursor: 'pointer', background: hex, outline: value === hex ? '2px solid var(--color-foreground)' : 'none', outlineOffset: 2 } })));

/** A tag's name and colour, changed in place; deleting asks twice. */
export function Edit({ t, tag, save, remove, close }) {
  const [name, setName] = useState(tag.name);
  const [color, setColor] = useState(tag.color);
  const [sure, setSure] = useState(false);
  return h('form', { 'data-testid': 'tag-edit', onSubmit: (e) => { e.preventDefault(); if (name.trim()) void save({ name: name.trim(), color }); }, style: { display: 'flex', flexDirection: 'column', gap: 8, padding: '4px 12px 10px 34px' } },
    h(Input, { value: name, 'aria-label': t('panel.name'), onChange: (e) => setName(e.target.value) }),
    h(Dots, { t, value: color, pick: setColor }),
    h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } },
      h(Button, { type: 'submit', size: 'sm', disabled: !name.trim() }, t('panel.save')),
      h(Button, { type: 'button', size: 'sm', variant: 'secondary', onClick: close }, t('panel.cancel')),
      h(Button, { type: 'button', size: 'sm', variant: sure ? 'destructive' : 'ghost', icon: 'trash', onClick: () => (sure ? void remove() : setSure(true)) }, t(sure ? 'panel.sure' : 'panel.delete'))));
}

export function TagsPanel({ view, context } = {}) {
  const api = getApi();
  const t = api.i18n.t;
  const [service, setService] = useState(undefined);
  const [tags, setTags] = useState(null);
  const [unfolded, setUnfolded] = useState(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#89b4fa');
  const [changed, setChanged] = useState(0);
  const [editing, setEditing] = useState(null);
  const event = context?.event;                                    // the event open in the calendar
  const [eventKeys, setEventKeys] = useState(event?.keywords || []);
  useEffect(() => setEventKeys(event?.keywords || []), [event?.id]);
  const { mail, keywords, reread } = useOpenMail(api, !view);       // the other apps give their view's name
  const [labels, setLabels] = useState([]);
  const read = useCallback(async (s) => {
    const found = (await s.list()).tags;
    await offerInMail(api, found);
    void offerInPhotos(api, found);
    setLabels(await labelsOf(api));
    setTags(found);
  }, [api]);
  const onMail = (tag) => keywordsFor(labels, tag).some((w) => keywords.includes(w));
  useEffect(() => { void tagService(api).then((s) => { setService(s); if (s) read(s).catch(() => setTags(false)); }); }, [api, read]);

  const failed = () => api.toast.error(t('panel.failed'));
  const toggle = async (tag) => {
    try {
      await setOnMail(api, mail.id, tag, !onMail(tag), mail.accountId);
      reread(); setChanged((n) => n + 1);
    } catch { failed(); }
  };
  const toggleEvent = async (tag) => {
    const id = `tag-${tag.id}`;
    const on = !eventKeys.includes(id);
    try {
      await setOnEvent(api, event.id, tag, on);
      setEventKeys((now) => (on ? [...now, id] : now.filter((k) => k !== id))); setChanged((n) => n + 1);
    } catch { failed(); }
  };
  const save = async (tag, patch) => {
    try { await service.change(tag.id, patch); setEditing(null); await read(service); } catch (err) { api.toast.error(t(err.message === 'exists' ? 'panel.exists' : 'panel.failed')); }
  };
  const remove = async (tag) => {
    try { await service.remove(tag.id); setEditing(null); setUnfolded(null); await read(service); } catch { failed(); }
  };
  const add = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    try { await service.create(name.trim(), color); setName(''); await read(service); } catch (err) { api.toast.error(t(err.message === 'exists' ? 'panel.exists' : 'panel.failed')); }
  };

  if (service === null || tags === false) return h('p', { style: { padding: 12, color: muted, fontSize: 13 } }, t('panel.unavailable'));
  if (!tags) return h(Loading, { label: t('panel.loading') });
  return h('div', { 'data-testid': 'tags-panel', style: { display: 'flex', flexDirection: 'column', height: '100%', overflowY: 'auto', fontSize: 14, color: 'var(--color-foreground)' } },
    view ? h('h2', { style: { margin: 0, padding: '14px 12px 8px', fontSize: 15 } }, t('panel.title')) : null,
    mail && tags.length ? h(Chips, { testid: 'open-mail', caption: t('panel.openMail'), title: mail.subject || t('panel.noSubject'), tags, on: onMail, toggle }) : null,
    event?.id && tags.length ? h(Chips, { testid: 'open-event', caption: t('panel.openEvent'), title: event.title || t('panel.noTitle'), tags, on: (tag) => eventKeys.includes(`tag-${tag.id}`), toggle: toggleEvent }) : null,
    h('div', { style: { padding: '6px 0' } },
      tags.map((tag) => h('div', { key: tag.id },
        h('div', { style: { display: 'flex', alignItems: 'center' } },
          h('button', { type: 'button', 'aria-expanded': unfolded === tag.id, onClick: () => setUnfolded(unfolded === tag.id ? null : tag.id), style: { ...row, flex: 1, minWidth: 0 } },
            mark(tag.color), h('span', { style: clip }, tag.name, tag.group ? h('span', { style: { color: muted, fontSize: 12 } }, ` · ${tag.group}`) : null),
            h(Icon, { name: unfolded === tag.id ? 'chevron-down' : 'chevron-right', size: 'xs' })),
          h('button', { type: 'button', 'aria-label': t('panel.edit', { name: tag.name }), title: t('panel.edit', { name: tag.name }), onClick: () => setEditing(editing === tag.id ? null : tag.id), style: { ...row, width: 'auto', padding: '6px 10px', color: muted } }, h(Icon, { name: 'pencil', size: 'xs' }))),
        editing === tag.id ? h(Edit, { t, tag, save: (patch) => save(tag, patch), remove: () => remove(tag), close: () => setEditing(null) }) : null,
        unfolded === tag.id ? h(TagItems, { api, service, tag, changed }) : null)),
      !tags.length ? h('p', { style: { padding: '0 12px', color: muted, fontSize: 13 } }, t('panel.none')) : null),
    h('form', { onSubmit: add, style: { padding: 12, borderTop: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: 8 } },
      h(Dots, { t, value: color, pick: setColor }),
      h('div', { style: { display: 'flex', gap: 6 } },
        h('div', { style: { flex: 1 } }, h(Input, { value: name, 'aria-label': t('panel.new'), placeholder: t('panel.new'), onChange: (e) => setName(e.target.value) })),
        h(Button, { type: 'submit', variant: 'secondary', icon: 'plus', disabled: !name.trim() }, t('panel.add')))));
}
