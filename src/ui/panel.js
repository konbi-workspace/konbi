// The panel: the open mail's tags (in Mail), then every tag, unfolding to its files and mails.
import { createElement as h, useCallback, useEffect, useState } from 'react';
import { Button, Icon, Input, Loading } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { COLORS, keywordOf, mailsOf, setOnMail } from '../lib/mail.js';
import { tagService } from '../lib/service.js';

const muted = 'var(--color-muted-foreground)';
const row = { display: 'flex', alignItems: 'center', gap: 10, width: '100%', boxSizing: 'border-box', border: 0, background: 'none', cursor: 'pointer', textAlign: 'start', font: 'inherit', fontSize: 14, color: 'inherit', padding: '6px 12px' };
const clip = { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const mark = (color, name = 'tag') => h('span', { style: { display: 'flex', color } }, h(Icon, { name, size: 'sm' }));

/** A Drive path as a page path of Drive: a folder opens, a file is previewed. */
export const driveTarget = (item) => (item.dir ? '' : '~view/') + item.path.replace(/^\/+/, '');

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
  return { mail, keywords, reread };
}

function TagItems({ api, service, tag, changed }) {
  const t = api.i18n.t;
  const [found, setFound] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.all([
      service.items(tag.id).then((r) => r.items, () => []),
      mailsOf(api, tag).catch(() => []),
    ]).then(([files, mails]) => { if (live) setFound({ files, mails }); });
    return () => { live = false; };
  }, [tag.id, changed]);
  if (!found) return h('div', { style: { padding: '4px 34px' } }, h(Loading, { label: t('panel.loading') }));
  const line = (key, icon, label, onClick) => h('button', { key, type: 'button', onClick, title: label, style: { ...row, padding: '4px 12px 4px 34px', fontSize: 13 } }, mark(muted, icon), h('span', { style: clip }, label));
  return h('div', { 'data-testid': 'tag-items' },
    found.files.map((f) => line(f.path, f.dir ? 'folder' : 'file', f.name, () => void api.ui.openAppPage('drive', 'files', driveTarget(f)))),
    found.mails.map((m) => line(m.id, 'mail', m.subject || t('panel.noSubject'), () => void api.ui.openEmail({ id: m.id, accountId: m.accountId }))),
    !found.files.length && !found.mails.length ? h('div', { style: { padding: '2px 34px 6px', fontSize: 12.5, color: muted } }, t('panel.nothing')) : null);
}

export function TagsPanel({ view } = {}) {
  const api = getApi();
  const t = api.i18n.t;
  const [service, setService] = useState(undefined);
  const [tags, setTags] = useState(null);
  const [unfolded, setUnfolded] = useState(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#2563eb');
  const [changed, setChanged] = useState(0);
  const { mail, keywords, reread } = useOpenMail(api, !view);       // the other apps give their view's name
  const read = useCallback(async (s) => setTags((await s.list()).tags), []);
  useEffect(() => { void tagService(api).then((s) => { setService(s); if (s) read(s).catch(() => setTags(false)); }); }, [api, read]);

  const failed = () => api.toast.error(t('panel.failed'));
  const toggle = async (tag) => {
    try {
      await setOnMail(api, mail.id, tag, !keywords.includes(keywordOf(tag)), mail.accountId);
      reread(); setChanged((n) => n + 1);
    } catch { failed(); }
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
    mail && tags.length ? h('section', { 'data-testid': 'open-mail', style: { padding: '8px 12px 12px', borderBottom: '1px solid var(--color-border)' } },
      h('div', { style: { fontSize: 12, color: muted } }, t('panel.openMail')),
      h('div', { style: { ...clip, fontWeight: 500, marginBottom: 8 } }, mail.subject || t('panel.noSubject')),
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6 } }, tags.map((tag) => {
        const on = keywords.includes(keywordOf(tag));
        return h('button', { key: tag.id, type: 'button', 'aria-pressed': on, onClick: () => void toggle(tag),
          style: { display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 9px', borderRadius: 12, cursor: 'pointer', font: 'inherit', fontSize: 12.5, color: 'inherit', border: `1px solid ${on ? tag.color : 'var(--color-border)'}`, background: on ? `color-mix(in srgb, ${tag.color} 18%, transparent)` : 'transparent' } },
        mark(tag.color, on ? 'check' : 'tag'), tag.name);
      }))) : null,
    h('div', { style: { padding: '6px 0' } },
      tags.map((tag) => h('div', { key: tag.id },
        h('button', { type: 'button', 'aria-expanded': unfolded === tag.id, onClick: () => setUnfolded(unfolded === tag.id ? null : tag.id), style: row },
          mark(tag.color), h('span', { style: clip }, tag.name, tag.group ? h('span', { style: { color: muted, fontSize: 12 } }, ` · ${tag.group}`) : null),
          h(Icon, { name: unfolded === tag.id ? 'chevron-down' : 'chevron-right', size: 'xs' })),
        unfolded === tag.id ? h(TagItems, { api, service, tag, changed }) : null)),
      !tags.length ? h('p', { style: { padding: '0 12px', color: muted, fontSize: 13 } }, t('panel.none')) : null),
    h('form', { onSubmit: add, style: { padding: 12, borderTop: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: 8 } },
      h('div', { role: 'radiogroup', 'aria-label': t('panel.color'), style: { display: 'flex', gap: 6 } }, Object.entries(COLORS).map(([hex, word]) =>
        h('button', { key: hex, type: 'button', role: 'radio', 'aria-checked': color === hex, 'aria-label': word, onClick: () => setColor(hex), style: { width: 18, height: 18, borderRadius: 9, border: 0, padding: 0, cursor: 'pointer', background: hex, outline: color === hex ? '2px solid var(--color-foreground)' : 'none', outlineOffset: 2 } }))),
      h('div', { style: { display: 'flex', gap: 6 } },
        h('div', { style: { flex: 1 } }, h(Input, { value: name, 'aria-label': t('panel.new'), placeholder: t('panel.new'), onChange: (e) => setName(e.target.value) })),
        h(Button, { type: 'submit', variant: 'secondary', icon: 'plus', disabled: !name.trim() }, t('panel.add')))));
}
