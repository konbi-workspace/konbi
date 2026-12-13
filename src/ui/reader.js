// The reading pane: one article, as the server read it. Only text and pictures of the
// server's own come here, never HTML.
import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Button, EmptyState, Loading, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { when } from '../lib/format.js';
import { hasMemos, publishMemo } from '../lib/memo.js';
import { memosMark } from './memos-mark.js';
import { Flag } from './flags.js';
import { HEADER, Out, Picture, line, muted } from './common.js';

const open = (api, url) => { if (/^https?:\/\//i.test(url)) void api.ui.openExternalUrl(url); };

const words = (api, runs) => runs.map((run, i) => {
  const style = { fontWeight: run.b ? 600 : undefined, fontStyle: run.i ? 'italic' : undefined };
  if (!run.href) return h('span', { key: i, style }, run.t);
  return h('a', {
    key: i, href: run.href, title: run.href, style: { ...style, color: 'var(--color-primary)', textDecoration: 'underline' },
    onClick: (e) => { e.preventDefault(); open(api, run.href); },
  }, run.t);
});

function Body({ api, client, blocks }) {
  const out = [];
  blocks.forEach((block, i) => {
    if (block.type === 'li') {
      const item = h('li', { key: i, style: { margin: '4px 0' } }, words(api, block.runs));
      const last = out[out.length - 1];
      if (last?.items) last.items.push(item);
      else out.push({ key: i, items: [item] });
    } else if (block.type === 'img') {
      out.push(h(Picture, { key: i, client, id: block.id, style: { display: 'block', maxWidth: '100%', height: 'auto', borderRadius: 8, margin: '16px auto' } }));
    } else if (block.type === 'h') {
      out.push(h('h3', { key: i, style: { fontSize: 17, fontWeight: 600, margin: '24px 0 8px' } }, words(api, block.runs)));
    } else if (block.type === 'quote') {
      out.push(h('blockquote', { key: i, style: { margin: '12px 0', padding: '0 0 0 14px', borderInlineStart: '3px solid var(--color-border)', color: 'var(--color-muted-foreground)' } }, words(api, block.runs)));
    } else if (block.type === 'pre') {
      out.push(h('pre', { key: i, style: { margin: '12px 0', padding: 12, borderRadius: 8, background: 'var(--color-muted)', overflowX: 'auto', fontSize: 13 } }, block.runs.map((r) => r.t).join('')));
    } else {
      out.push(h('p', { key: i, style: block.type === 'caption' ? { ...muted, margin: '-8px 0 16px', textAlign: 'center' } : { margin: '12px 0' } }, words(api, block.runs)));
    }
  });
  return out.map((x) => (x.items ? h('ul', { key: x.key, style: { margin: '12px 0', paddingInlineStart: 22, listStyle: 'disc' } }, x.items) : x));
}

export function ArticlePane({ api, client, url, language, locale, single, onClose, read, onToggle }) {
  const t = api.i18n.t;
  const [found, setFound] = useState({});
  const [original, setOriginal] = useState(null);     // the article asked as written
  const asWritten = original === url;
  const [wanted, setWanted] = useState(null);         // the article asked translated, when none is by itself
  const translate = wanted === url;
  const key = `${url} ${language} ${asWritten} ${translate}`;
  useEffect(() => {
    if (!url) return undefined;
    let live = true;
    void client.article(url, asWritten, translate).then((article) => { if (live) setFound({ key, article }); }, () => { if (live) setFound({ key, failed: true }); });
    return () => { live = false; };
  }, [client, key]);
  const [memos, setMemos] = useState(false);
  const [published, setPublished] = useState(null);    // the article just kept in Memos
  const [publishing, setPublishing] = useState(null);  // the one being sent there
  useEffect(() => {
    let live = true;
    void hasMemos(api).then((has) => { if (live) setMemos(has); });
    return () => { live = false; };
  }, [api]);
  if (!url) return h(EmptyState, { icon: 'rss', title: t('pane.nothing'), description: t('pane.hint') });
  const { article, failed } = found.key === key ? found : {};
  const site = h(Button, { variant: 'secondary', size: 'sm', icon: 'external-link', onClick: () => open(api, url) }, t('pane.open'));
  return [
    h(ShellBar, { key: 'bar', on: single, title: article?.source ?? t('page.title'), lead: 'back', onBack: onClose, actions: [
      h(ToolbarButton, { icon: read ? 'mail' : 'mail-opened', label: t(read ? 'read.unmark' : 'read.mark'), onClick: () => onToggle(!read) }),
      memos && article && published !== url ? { props: { items: [{ icon: 'edit', label: t('memo.publish'), onSelect: () => {
        setPublishing(url);
        void publishMemo(api, article, url).then(() => { setPublished(url); api.toast.success(t('memo.published')); }, () => api.toast.error(t('memo.failed'))).finally(() => setPublishing(null));
      } }] } } : null,
      h(ToolbarButton, { icon: 'external-link', label: t('pane.open'), onClick: () => open(api, url) })], bar: 'div', barProps: { style: { ...HEADER, fontWeight: 400, padding: '0 8px' } } },
      single ? h(ToolbarButton, { icon: 'arrow-left', label: t('common.back'), compact: true, onClick: onClose }) : null,
      h(ToolbarSpacer, null),
      h(ToolbarButton, { icon: read ? 'mail' : 'mail-opened', label: t(read ? 'read.unmark' : 'read.mark'), compact: true, onClick: () => onToggle(!read) }),
      memos && article ? h(Button, { variant: 'ghost', size: single ? 'icon' : 'sm', className: single ? 'h-8 w-8' : 'h-8', 'aria-label': t('memo.publish'), title: t('memo.publish'),
        busy: publishing === url, icon: published === url ? 'check' : undefined, disabled: published === url, onClick: () => {
          setPublishing(url);
          void publishMemo(api, article, url)
            .then(() => { setPublished(url); api.toast.success(t('memo.published')); }, () => api.toast.error(t('memo.failed')))
            .finally(() => setPublishing(null));
        } }, publishing === url || published === url ? null : memosMark(), single ? null : t('memo.publish')) : null,
      h(ToolbarButton, { icon: 'external-link', label: t('pane.open'), compact: single, onClick: () => open(api, url) }),
      single ? null : h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: onClose })),
    // Keyed by the article: the next one starts at its top.
    h('div', { key: url, style: { flex: 1, minHeight: 0, overflowY: 'auto' } },
      failed ? h(EmptyState, { icon: 'rss', title: t('pane.failed'), action: site })
        : !article ? h(Loading, { label: t('pane.loading') })
          : h('article', { 'data-testid': 'article', style: { maxWidth: 720, margin: '0 auto', padding: '20px 20px 40px', fontSize: 15, lineHeight: 1.65, overflowWrap: 'anywhere' } },
            h('h2', { style: { fontSize: 22, fontWeight: 600, lineHeight: 1.3, margin: '0 0 8px' } }, article.title),
            h('div', { style: { ...muted, marginBottom: 16, paddingBottom: 12, borderBottom: line } },
              h(Flag, { lang: article.lang, locale }),
              h(Out, { api, url: article.site, style: { ...muted, textDecoration: 'underline dotted' } }, article.source),
              ` · ${when(article.at, locale)}`, article.theme ? ` · ${article.theme}` : ''),
            article.from ? h('div', { 'data-testid': 'translated', style: { ...muted, display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 } },
              h('span', null, t(article.original ? `language.in.${article.from}` : `language.from.${article.from}`)),
              h(Button, { variant: 'secondary', size: 'sm', onClick: () => { setOriginal(article.original ? null : url); setWanted(article.original ? url : null); } }, t(article.original ? 'language.translate' : 'language.seeOriginal'))) : null,
            article.whole ? null : h(Alert, { tone: 'info' }, t('pane.summary')),
            article.audio ? h(Episode, { api, client, id: article.audio }) : null,
            h(Body, { api, client, blocks: article.blocks }),
            article.whole ? null : h('div', null, site))),
  ];
}
