// The sources: adding one, then for each theme what is followed and what is suggested.
import { createElement as h, useState } from 'react';
import { FeedSettings } from './feed-settings.js';
import { Button, Card, Input, Select, ToolbarButton } from '@plugin-host/ui';
import { Flag } from './flags.js';
import { Out, line, muted, plain } from './common.js';

const row = { display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderBottom: line };

function Add({ api, themes, onAdd, busy }) {
  const t = api.i18n.t;
  const [url, setUrl] = useState('');
  const [theme, setTheme] = useState('');
  const [selector, setSelector] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    if (!url.trim()) return;
    if (await onAdd(url.trim(), theme, selector.trim())) { setUrl(''); setSelector(''); }
  };
  return h(Card, { title: t('add.title') },
    h('form', { onSubmit: submit, style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
        h('div', { style: { flex: '1 1 260px' } }, h(Input, { value: url, maxLength: 500, placeholder: t('add.url'), 'aria-label': t('add.url'), onChange: (e) => setUrl(e.target.value) })),
        h(Select, { value: theme, 'aria-label': t('add.theme'), onChange: setTheme, options: [{ value: '', label: t('add.noTheme') }, ...themes.map((x) => ({ value: x, label: x }))] }),
        h(Button, { type: 'submit', busy }, t('add.submit'))),
      h(Input, { value: selector, maxLength: 200, placeholder: t('add.selector'), 'aria-label': t('add.selector'), onChange: (e) => setSelector(e.target.value) })));
}

export function Sources({ api, client, data, busy, onAdd, onRemove, onOffer, onRemoveTag, onSaved }) {
  const t = api.i18n.t;
  const locale = api.i18n.locale || undefined;
  const [editing, setEditing] = useState(null);      // the source whose settings are open
  const followed = (source) => h('div', { key: source.feed ?? source.page },
   h('div', { style: row },
    h('div', { style: { flex: 1, minWidth: 0 } },
      h(Flag, { lang: source.lang, locale }),
      h(Out, { api, url: source.site }, source.name),
      h('div', { style: muted }, [t('source.count', { count: source.count }), source.bridge ? t('source.bridge') : null,
        source.page ? t('source.page') : null, source.error ? t('source.error') : null].filter(Boolean).join(' · '))),
    source.feed ? h(ToolbarButton, { icon: 'settings', label: t('feed.settings', { name: source.name }), compact: true, active: editing === source.feed, onClick: () => setEditing(editing === source.feed ? null : source.feed) }) : null,
    h(Button, { variant: 'ghost', size: 'sm', onClick: () => onRemove(source) }, t('source.remove'))),
   source.feed && editing === source.feed ? h(FeedSettings, { api, client, feed: source.feed, themes: data.themes, onClose: () => setEditing(null), onSaved: async () => { setEditing(null); await onSaved(); } }) : null);
  const offer = (o) => h('div', { key: o.feed, style: { ...row, background: 'var(--color-muted)', paddingInline: 8 } },
    h('div', { style: { flex: 1, minWidth: 0 } },
      h('div', null, h(Flag, { lang: o.lang, locale }), h('strong', null, o.host), h('span', { style: muted }, ` ${t('offer.tag')}`)),
      h('div', { style: muted }, `${t('offer.share', { share: o.share })} · ${o.blog ? t('offer.blog') : o.by.length ? t('offer.cited', { by: o.by.join(', ') }) : t('offer.picked')}`),
      h('div', { style: muted }, o.titles.join(' | '))),
    h(Button, { variant: 'secondary', size: 'sm', onClick: () => onOffer(o, 'add') }, t('offer.add')),
    h(Button, { variant: 'ghost', size: 'sm', onClick: () => onOffer(o, 'ignore') }, t('offer.ignore')));
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 16 } },
    h(Add, { api, themes: data.themes, onAdd, busy }),
    data.groups.map((g) => h(Card, { key: g.theme || '-', title: g.theme || t('add.noTheme') },
      g.followed.map(followed), g.offers.map(offer))),
    h(Card, { title: t('tags.title') },
      h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
        data.themes.map((x) => h('span', { key: x, style: { display: 'inline-flex', gap: 6, alignItems: 'center', border: line, borderRadius: 99, padding: '2px 6px 2px 12px', fontSize: 13 } },
          x, h('button', { type: 'button', style: { ...plain, color: 'var(--color-muted-foreground)' }, 'aria-label': t('tags.remove', { name: x }), title: t('tags.remove', { name: x }), onClick: () => onRemoveTag(x) }, '×'))))));
}
