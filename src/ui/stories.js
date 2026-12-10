// The news: tags in a column, then the stories told by several sources, then the rest.
import { createElement as h, useEffect, useState } from 'react';
import { Button, Input, Loading } from '@plugin-host/ui';
import { when } from '../lib/format.js';
import { Out, heading, line, muted, plain } from './common.js';

function Picture({ client, id }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true;
    void client.picture(id).then((u) => { if (live) setUrl(u); });
    return () => { live = false; };
  }, [client, id]);
  if (!url) return null;
  return h('img', { src: url, alt: '', style: { width: 120, height: 80, objectFit: 'cover', borderRadius: 8, flex: 'none' } });
}

function Story({ api, client, story, locale }) {
  const t = api.i18n.t;
  return h('li', { style: { display: 'flex', gap: 12, padding: '12px 0', borderBottom: line }, 'data-testid': 'story' },
    h('div', { style: { flex: 1, minWidth: 0 } },
      h(Out, { api, url: story.url, style: { fontSize: 14, fontWeight: 500 } }, story.title),
      h('div', { style: muted },
        h(Out, { api, url: story.site, style: { ...muted, textDecoration: 'underline dotted' } }, story.source),
        ` · ${when(story.at, locale)}`,
        story.theme ? ` · ${story.theme}` : '',
        story.count > 1 ? ` · ${t('story.sources', { count: story.count })}` : ''),
      story.others.length ? h('ul', { style: { listStyle: 'none', margin: '6px 0 0 2px', padding: '0 0 0 12px', borderInlineStart: '3px solid var(--color-border)' } },
        story.others.map((other) => h('li', { key: other.url, style: { fontSize: 13, padding: '2px 0' } },
          h(Out, { api, url: other.url }, other.title),
          h('span', { style: muted }, ' · ', h(Out, { api, url: other.site, style: { ...muted, textDecoration: 'underline dotted' } }, other.source))))) : null),
    story.image ? h(Picture, { client, id: story.image }) : null);
}

function Tags({ api, data, tag, onPick, onAdd }) {
  const t = api.i18n.t;
  const [name, setName] = useState('');
  const row = (value, label, count) => h('button', {
    key: label, type: 'button', onClick: () => onPick(value), 'aria-pressed': tag === value,
    style: {
      ...plain, display: 'flex', justifyContent: 'space-between', gap: 8, width: '100%', padding: '4px 10px', borderRadius: 8, fontSize: 13,
      background: tag === value ? 'var(--color-primary)' : 'transparent', color: tag === value ? 'var(--color-primary-foreground)' : 'var(--color-foreground)',
    },
  }, h('span', null, label), count === undefined ? null : h('span', { style: { opacity: 0.6 } }, count));
  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    onAdd(name.trim());
    setName('');
  };
  return h('aside', { style: { width: 220, flex: '0 0 auto' } },
    row(null, t('tags.all')),
    data.tags.map((x) => row(x.name, x.name, x.count)),
    h('form', { onSubmit: submit, style: { display: 'flex', gap: 6, marginTop: 10 } },
      h(Input, { value: name, maxLength: 40, placeholder: t('tags.new'), 'aria-label': t('tags.new'), onChange: (e) => setName(e.target.value) }),
      h(Button, { type: 'submit', variant: 'secondary', size: 'sm', icon: 'plus', 'aria-label': t('tags.add') })),
    h('p', { style: { ...muted, marginTop: 6 } }, t('tags.privacy')));
}

export function Stories({ api, client, data, tag, onPick, onAdd, locale }) {
  const t = api.i18n.t;
  const list = (stories) => h('ul', { style: { listStyle: 'none', margin: 0, padding: 0 } },
    stories.map((s) => h(Story, { key: s.url, api, client, story: s, locale })));
  return h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' } },
    h(Tags, { api, data, tag, onPick, onAdd }),
    h('section', { style: { flex: '1 1 320px', minWidth: 0 } },
      !data.ready ? h(Loading, { label: t('app.preparing') }) : null,
      data.top.length ? [h('h2', { key: 'h', style: heading }, t('news.top')), h('div', { key: 'l' }, list(data.top))] : null,
      data.items.length ? [h('h2', { key: 'h2', style: heading }, t('news.mine')), h('div', { key: 'l2' }, list(data.items))] : null,
      data.ready && !data.top.length && !data.items.length ? h('p', { style: muted }, t('news.none')) : null));
}
