// The news: the stories told by several sources, then the rest.
import { createElement as h } from 'react';
import { Loading } from '@plugin-host/ui';
import { when } from '../lib/format.js';
import { Flag } from './flags.js';
import { Out, Picture, heading, line, muted, plain } from './common.js';

function Story({ api, client, story, locale, selected, onOpen, big = false }) {
  const t = api.i18n.t;
  const site = (item) => h('span', { onClick: (e) => e.stopPropagation() },
    h(Flag, { lang: item.lang, locale }),
    h(Out, { api, url: item.site, style: { ...muted, textDecoration: 'underline dotted' } }, item.source));
  // A click anywhere on a title's row reads it beside the list; the source's name opens its site.
  const title = (item, style) => h('button', {
    type: 'button', 'aria-current': selected === item.url ? 'true' : undefined,
    title: item.original,
    'data-read': item.read ? 'true' : undefined,
    style: { ...plain, ...style, color: selected === item.url ? 'var(--color-primary)' : item.read ? 'var(--color-muted-foreground)' : 'var(--color-foreground)', ...(item.read ? { fontWeight: 400 } : {}) },
  }, item.title);
  const holds = selected === story.url || story.others.some((other) => other.url === selected);
  return h('li', {
    'data-testid': 'story', 'data-selected': holds ? 'true' : undefined, onClick: () => onOpen(story.url),
    style: { display: 'flex', flexDirection: big ? 'column' : 'row', gap: big ? 8 : 10, padding: '10px 8px', borderBottom: line, cursor: 'pointer', background: holds ? 'color-mix(in srgb, var(--color-primary) 10%, transparent)' : 'transparent' },
  },
  // A headline's picture comes first, the width of the list.
  big && story.image ? h(Picture, { client, id: story.image, style: { display: 'block', width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 10 } }) : null,
  h('div', { style: { flex: 1, minWidth: 0 } },
    title(story, { fontSize: big ? 17 : 14, lineHeight: big ? 1.35 : undefined, fontWeight: 600 }),
    h('div', { style: muted }, site(story), ` · ${when(story.at, locale)}`,
      story.theme ? ` · ${story.theme}` : '',
      story.count > 1 ? ` · ${t('story.sources', { count: story.count })}` : ''),
    story.others.length ? h('ul', { style: { listStyle: 'none', margin: '6px 0 0 2px', padding: '0 0 0 12px', borderInlineStart: '3px solid var(--color-border)' } },
      story.others.map((other) => h('li', { key: other.url, style: { fontSize: 13, padding: '2px 0' }, onClick: (e) => { e.stopPropagation(); onOpen(other.url); } },
        title(other), ' ', h('span', { style: { ...muted, display: 'inline-flex', alignItems: 'baseline', maxWidth: '100%' } }, site(other))))) : null),
  !big && story.image ? h(Picture, { client, later: true, id: story.image, style: { width: 88, height: 60, objectFit: 'cover', borderRadius: 8, flex: 'none' } }) : null);
}

export function Stories({ api, client, data, locale, showRead, selected, onOpen }) {
  const t = api.i18n.t;
  const list = (stories, big) => h('ul', { style: { listStyle: 'none', margin: 0, padding: 0 } },
    stories.map((s) => h(Story, { key: s.url, api, client, story: s, locale, selected, onOpen, big })));
  return h('section', null,
    !data.ready ? h(Loading, { label: t('app.preparing') }) : null,
    data.top.length ? [h('h2', { key: 'h', style: heading }, t('news.top')), h('div', { key: 'l' }, list(data.top, true))] : null,
    data.items.length ? [h('h2', { key: 'h2', style: heading }, t('news.mine')), h('div', { key: 'l2' }, list(data.items))] : null,
    data.ready && !data.top.length && !data.items.length ? h('p', { style: muted }, t(showRead ? 'news.none' : 'news.allRead')) : null);
}
