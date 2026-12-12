// Explore: a directory in the style of the web's early directories: the front page lists the
// categories with their sub-categories as links, a category page lists its sub-categories and its
// sites (or podcasts), each with a line about it. "Follow" adds the source (or the show) as in
// Sources. The directory is the server's (explore.py): nothing is fetched from here.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, Input, Loading, Select } from '@plugin-host/ui';
import { Flag, languageName } from './flags.js';
import { Out, line, muted, plain } from './common.js';

const link = { ...plain, color: 'var(--color-primary)', textDecoration: 'underline', textUnderlineOffset: 2 };
const chip = (on) => ({ ...plain, padding: '3px 10px', borderRadius: 999, fontSize: 13, border: line, color: on ? 'var(--color-primary)' : 'var(--color-foreground)', background: on ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent' });

export function Explore({ api, client, tags, onFollowed, notify, pending = null }) {
  const t = api.i18n.t;
  const locale = api.i18n.locale || undefined;
  const [kind, setKind] = useState('site');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');                    // the words searched (after Search is pressed)
  const [within, setWithin] = useState(true);        // search in the category shown, else the whole directory
  const [cat, setCat] = useState('');
  const [sub, setSub] = useState('');
  const [lang, setLang] = useState('');
  const [readable, setReadable] = useState(false);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(null);
  const asked = useRef(0);

  const where = q && !within ? '' : cat;
  const inside = q && !within ? '' : sub;
  useEffect(() => {
    const mine = ++asked.current;
    (async () => {
      try {
        const found = await client.explore({ kind, q, cat: where, sub: inside, lang, readable: readable ? '1' : null });
        if (mine === asked.current) { setData(found); setFailed(false); }
      } catch { if (mine === asked.current) setFailed(true); }
    })();
  }, [client, kind, q, where, inside, lang, readable, pending]);

  const go = (c = '', s = '') => { setCat(c); setSub(s); setQ(''); setTyped(''); };
  const search = (e) => { e.preventDefault(); setQ(typed.trim()); };
  const choose = (k) => { setKind(k); setLang(''); go(); };

  const mark = (item) => (x) => (x.id === item.id ? { ...x, followed: true } : x);
  const follow = async (item) => {
    setBusy(item.id);
    try {
      const said = await client.follow(item.url, item.kind, item.cat);
      const good = ['added', 'known'].includes(said.result);
      notify({ failed: !good, text: t(item.kind === 'podcast' ? `pod.result.${said.result}` : `result.${said.result}`, { name: item.name }) });
      if (good) { setData((d) => d && { ...d, items: d.items.map(mark(item)), more: (d.more ?? []).map(mark(item)) }); onFollowed?.(item); }
    } catch { notify({ failed: true, text: t('app.failed') }); }
    setBusy(null);
  };

  const pod = kind === 'podcast';
  const languages = [{ value: '', label: t('explore.anyLanguage') }, ...(data?.languages ?? []).map((l) => ({ value: l, label: languageName(l, locale) }))];
  const top = data?.categories?.find((c) => c.name === cat);
  const front = !cat && !q;

  const entry = (item) => h('li', { key: item.id, 'data-testid': 'explored', style: { display: 'flex', alignItems: 'baseline', gap: 10, padding: '5px 0' } },
    h('div', { style: { flex: 1, minWidth: 0, overflowWrap: 'anywhere' } },
      h(Flag, { lang: item.lang, locale }),
      h(Out, { api, url: item.url, style: { fontWeight: 600 } }, item.name),
      item.kind === 'podcast' && item.author && item.author !== item.name ? h('span', { style: muted }, ` (${item.author})`) : null,
      item.about ? h('span', null, ` – ${item.about}`) : null,
      item.readable === false && !pod ? h('span', { style: muted }, ` · ${t('explore.notReadable')}`) : null,
      q && item.cat ? h('span', { style: muted }, ` · ${[item.cat, item.sub].filter(Boolean).join(' › ')}`) : null),
    item.followed ? h('span', { style: { ...muted, flex: 'none' } }, `✓ ${t('explore.followed')}`)
      : h(Button, { variant: 'secondary', size: 'sm', busy: busy === item.id, onClick: () => void follow(item) }, t('explore.follow')));

  const list = (items, label) => items.length ? h('div', null,
    label ? h('h3', { style: { fontSize: 14, margin: '14px 0 2px' } }, label) : null,
    h('ul', { style: { listStyle: 'disc', margin: 0, paddingInlineStart: 20 } }, items.map(entry))) : null;

  const subs = (c) => h('div', { style: { display: 'flex', flexDirection: 'column', gap: 1 } },
    c.subs.map((x) => h('button', { key: x.name, type: 'button', style: { ...link, textAlign: 'start', fontSize: 14 }, onClick: () => go(c.name, x.name) }, h('span', null, x.name), h('span', { style: { ...muted, textDecoration: 'none' } }, ` (${x.count})`))));

  let body;
  if (failed && !data) body = h('p', { style: muted }, t('app.unreachable'));
  else if (!data) body = h(Loading, { label: t('app.loading') });
  else if (front) {
    // The front page: every category in bold, its sub-categories as links under it.
    body = h('div', { 'data-testid': 'categories', style: { columnWidth: 280, columnGap: 28 } },
      data.categories.map((c) => h('div', { key: c.name, 'data-testid': 'category', style: { breakInside: 'avoid', marginBottom: 16 } },
        h('button', { type: 'button', style: { ...link, fontWeight: 700, fontSize: 15, textAlign: 'start' }, onClick: () => go(c.name) }, c.name, h('span', { style: { ...muted, fontWeight: 400, textDecoration: 'none' } }, ` (${c.count})`)),
        c.subs.length ? h('div', { style: { fontSize: 13, lineHeight: 1.6, marginTop: 2 } },
          c.subs.map((x, i) => h('span', { key: x.name }, i ? ', ' : '', h('button', { type: 'button', style: { ...link, fontSize: 13 }, onClick: () => go(c.name, x.name) }, x.name), h('span', { style: muted }, ` ${x.count}`)))) : null)));
  } else {
    body = h('div', null,
      !q && !sub && top?.subs.length ? h('div', { 'data-testid': 'subcategories', style: { columnWidth: 240, columnGap: 28, marginBottom: 8 } }, subs(top)) : null,
      data.checking ? h('p', { style: muted }, t('explore.checking', { count: data.checking })) : null,
      data.items.length === 0 && !(data.more ?? []).length ? h('p', { style: muted }, t('explore.none')) : null,
      list(data.items, q ? t('explore.found', { count: data.items.length }) : sub ? sub : top?.subs.length ? t('explore.allIn', { name: cat }) : null),
      list(data.more ?? [], t('explore.moreFyyd')));
  }

  return h('div', { 'data-testid': 'explore', style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    h('div', { style: { display: 'flex', gap: 6 } },
      h('button', { type: 'button', style: chip(!pod), 'aria-pressed': !pod, onClick: () => choose('site') }, t('explore.sites')),
      h('button', { type: 'button', style: chip(pod), 'aria-pressed': pod, onClick: () => choose('podcast') }, t('explore.podcasts'))),
    h('form', { onSubmit: search, style: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } },
      h('div', { style: { flex: '1 1 220px' } }, h(Input, { value: typed, maxLength: 100, placeholder: t(pod ? 'explore.searchPodcasts' : 'explore.search'), 'aria-label': t('explore.search'), onChange: (e) => setTyped(e.target.value) })),
      h(Button, { type: 'submit' }, t('explore.searchButton')),
      h(Select, { value: lang, 'aria-label': t('explore.language'), onChange: setLang, options: languages }),
      !pod ? h('button', { type: 'button', style: chip(readable), 'aria-pressed': readable, title: t('explore.readableHint'), onClick: () => setReadable(!readable) }, t('explore.readable')) : null),
    cat ? h('label', { style: { ...muted, display: 'flex', alignItems: 'center', gap: 6 } },
      h('input', { type: 'checkbox', checked: within, onChange: (e) => setWithin(e.target.checked) }), t('explore.within', { name: sub || cat })) : null,
    // The trail: Directory › Category › Sub-category.
    h('nav', { 'aria-label': t('explore.directory'), style: { fontSize: 14 } },
      h('button', { type: 'button', style: { ...link, fontWeight: front && !q ? 700 : 400 }, onClick: () => go() }, t('explore.directory')),
      cat ? [' › ', h('button', { key: 'c', type: 'button', style: { ...link, fontWeight: sub ? 400 : 700 }, onClick: () => go(cat) }, cat)] : null,
      sub ? [' › ', h('strong', { key: 's' }, sub)] : null,
      q ? [' › ', h('strong', { key: 'q' }, t('explore.searchFor', { words: q }))] : null),
    body);
}
