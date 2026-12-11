// Explore: a directory of sites and podcasts to follow, in categories and sub-categories, filtered by
// language, kind and whether they can be read here. "Follow" adds the source (or the show) as
// in Sources. The directory is the server's (explore.py): nothing is fetched from here.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, Input, Loading, Select } from '@plugin-host/ui';
import { Flag, languageName } from './flags.js';
import { Out, line, muted, plain } from './common.js';

const chip = (on) => ({ ...plain, padding: '3px 10px', borderRadius: 999, fontSize: 13, border: line, color: on ? 'var(--color-primary)' : 'var(--color-foreground)', background: on ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent' });

export function Explore({ api, client, tags, onFollowed, notify, pending = null }) {
  const t = api.i18n.t;
  const locale = api.i18n.locale || undefined;
  const [kind, setKind] = useState('site');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [sub, setSub] = useState('');
  const [lang, setLang] = useState('');
  const [readable, setReadable] = useState(false);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(null);
  const [opened, setOpened] = useState(() => new Set());     // the categories unfolded
  // A click unfolds a category and filters on it; another click folds it and lets the filter go.
  const toggle = (name) => {
    const open = opened.has(name);
    setOpened((o) => { const next = new Set(o); if (open) next.delete(name); else next.add(name); return next; });
    if (open) { if (cat === name) { setCat(''); setSub(''); } } else { setCat(name); setSub(''); }
  };
  const asked = useRef(0);

  useEffect(() => {
    const mine = ++asked.current;
    // A typed word waits a moment; a click does not.
    const timer = setTimeout(async () => {
      try {
        const found = await client.explore({ kind, q, cat, sub, lang, readable: readable ? '1' : null });
        if (mine === asked.current) { setData(found); setFailed(false); }
      } catch { if (mine === asked.current) setFailed(true); }
    }, q ? 350 : 0);
    return () => clearTimeout(timer);
  }, [client, kind, q, cat, sub, lang, readable, pending]);

  const follow = async (item) => {
    setBusy(item.id);
    try {
      const said = await client.follow(item.url, item.kind, item.cat);
      const good = ['added', 'known'].includes(said.result);
      notify({ failed: !good, text: t(item.kind === 'podcast' ? `pod.result.${said.result}` : `result.${said.result}`, { name: item.name }) });
      if (good) { setData((d) => d && { ...d, items: d.items.map((x) => (x.id === item.id ? { ...x, followed: true } : x)) }); onFollowed?.(item); }
    } catch { notify({ failed: true, text: t('app.failed') }); }
    setBusy(null);
  };

  const languages = [{ value: '', label: t('explore.anyLanguage') }, ...(kind === 'podcast' ? ['fr', 'en', 'de', 'es', 'it', 'pt', 'nl', 'ja'] : data?.languages ?? []).map((l) => ({ value: l, label: languageName(l, locale) }))];
  return h('div', { 'data-testid': 'explore', style: { display: 'flex', flexDirection: 'column', gap: 12 } },
    h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } },
      h('div', { style: { flex: '1 1 220px' } }, h(Input, { value: q, maxLength: 100, placeholder: t(kind === 'podcast' ? 'explore.searchPodcasts' : 'explore.search'), 'aria-label': t('explore.search'), onChange: (e) => setQ(e.target.value) })),
      h('button', { type: 'button', style: chip(kind === 'site'), 'aria-pressed': kind === 'site', onClick: () => { setKind('site'); setLang(''); } }, t('explore.sites')),
      h('button', { type: 'button', style: chip(kind === 'podcast'), 'aria-pressed': kind === 'podcast', onClick: () => { setKind('podcast'); setLang(''); } }, t('explore.podcasts')),
      h(Select, { value: lang, 'aria-label': t('explore.language'), onChange: setLang, options: languages }),
      kind === 'site' ? h('button', { type: 'button', style: chip(readable), 'aria-pressed': readable, title: t('explore.readableHint'), onClick: () => setReadable(!readable) }, t('explore.readable')) : null),
    kind === 'site' && data ? h('div', { 'data-testid': 'categories', style: { border: line, borderRadius: 8, overflow: 'hidden' } },
      data.categories.map((c) => {
        const open = opened.has(c.name);
        const on = cat === c.name;
        return h('div', { key: c.name, 'data-testid': 'category' },
          h('button', {
            type: 'button', 'aria-expanded': open, 'aria-pressed': on, onClick: () => toggle(c.name),
            style: { ...plain, display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '7px 12px', boxSizing: 'border-box', borderBottom: line, fontWeight: on ? 600 : 400,
              color: on ? 'var(--color-primary)' : 'var(--color-foreground)', background: on ? 'color-mix(in srgb, var(--color-primary) 10%, transparent)' : 'transparent' },
          }, h('span', { 'aria-hidden': 'true', style: { width: 12, color: 'var(--color-muted-foreground)' } }, c.subs.length ? (open ? '▾' : '▸') : ''),
          h('span', { style: { flex: 1, minWidth: 0 } }, c.name), h('span', { style: muted }, c.count)),
          open && c.subs.length ? h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 6, padding: '8px 12px 8px 32px', borderBottom: line } },
            h('button', { type: 'button', style: chip(on && !sub), onClick: () => { setCat(c.name); setSub(''); } }, t('explore.all')),
            c.subs.map((x) => h('button', { key: x.name, type: 'button', style: chip(on && sub === x.name), onClick: () => { setCat(c.name); setSub(x.name); } }, `${x.name} · ${x.count}`))) : null);
      })) : null,
    kind === 'site' && data?.checking ? h('p', { style: muted }, t('explore.checking', { count: data.checking })) : null,
    failed ? h('p', { style: muted }, t('app.unreachable'))
      : !data ? h(Loading, { label: t('app.loading') })
        : kind === 'podcast' && !q.trim() ? h('p', { style: muted }, t('explore.podcastHint'))
          : data.items.length === 0 ? h('p', { style: muted }, t('explore.none'))
            : data.items.map((item) => h('div', { key: item.id, 'data-testid': 'explored', style: { display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderBottom: line } },
              h('div', { style: { flex: 1, minWidth: 0 } },
                h('div', null, h(Flag, { lang: item.lang, locale }), h(Out, { api, url: item.kind === 'site' ? item.url : item.url, style: { fontWeight: 600 } }, item.name)),
                h('div', { style: muted }, [item.about, item.kind === 'site' ? [item.cat, item.sub].filter(Boolean).join(' › ') : null, item.readable === false ? t('explore.notReadable') : null].filter(Boolean).join(' · '))),
              item.followed ? h('span', { style: muted }, `✓ ${t('explore.followed')}`)
                : h(Button, { variant: 'secondary', size: 'sm', busy: busy === item.id, onClick: () => void follow(item) }, t('explore.follow')))));
}
