// A file Drive has no preview for (SPEC F19): what it is, its links, and what can be done
// with it, in place of an empty pane.

import { createElement as h, useEffect, useState } from 'react';
import { Button, DetailHeading, DetailList, DetailRow, FileIcon, Heading, Row, RowAction, Stack, Text } from '@plugin-host/ui';
import { attachable } from '../lib/attach.js';
import { canDownload } from '../lib/files.js';
import { formatDate, formatSize } from '../lib/format.js';
import { baseName, parentPath } from '../lib/paths.js';
import { copyText } from './copy-field.js';

/** `note`: why there is no preview. `actions`: {busy, download, share, attach} (file-actions.js). */
export function FileInfo({ api, client, entry, note, actions = null }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const [links, setLinks] = useState([]);
  useEffect(() => {
    let live = true;
    // The links are extra: without them the rest still shows.
    client.listShares().then((all) => { if (live) setLinks(all.filter((s) => s.scope === 1 && s.paths.includes(entry.path))); }, () => {});
    return () => { live = false; };
  }, [client, entry.path, actions?.shared]);
  const folder = parentPath(entry.path);
  const button = (key, icon, label, onClick, variant = 'secondary') => h(Button, { key, size: 'sm', variant, icon, busy: actions.busy === key, disabled: !!actions.busy, onClick }, label);
  return h('div', { 'data-testid': 'file-info', style: { padding: 24, maxWidth: 520, width: '100%', boxSizing: 'border-box', marginInline: 'auto' } },
    h(Stack, { gap: 4 },
      h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' } },
        h(FileIcon, { name: entry.name, size: 'lg' }),
        h('div', { style: { overflowWrap: 'anywhere' } }, h(Heading, { level: 3 }, entry.name)),
        h(Text, { tone: 'muted', size: 'sm' }, note)),
      actions ? h(Row, { gap: 2, justify: 'center' },
        canDownload(entry) ? button('download', 'download', t('files.download'), () => actions.download(entry), 'primary') : null,
        button('share', 'share', t('files.share'), () => actions.share(entry)),
        attachable(entry) ? button('attach', 'paperclip', t('files.attachNew'), () => actions.attach(entry)) : null) : null,
      h(DetailList, null,
        entry.size === undefined ? null : h(DetailRow, { label: t('files.size') }, formatSize(entry.size, locale)),
        entry.modified ? h(DetailRow, { label: t('files.modified') }, formatDate(entry.modified, locale)) : null,
        h(DetailRow, { label: t('info.folder') }, folder === '/' ? t('browser.home') : baseName(folder))),
      links.length ? h('div', { 'data-testid': 'file-links' },
        h(DetailHeading, null, t('app.shareLinks')),
        links.map((s) => h('div', { key: s.id, style: { display: 'flex', alignItems: 'center', gap: 8 } },
          h('div', { style: { flex: 1, minWidth: 0 } }, h(Text, { size: 'sm', truncate: true }, s.expires ? t('info.until', { date: formatDate(s.expires, locale) }) : t('info.noEnd'))),
          h(RowAction, { icon: 'copy', label: t('share.copy'), onClick: () => void copyText(api, s.url).then((ok) => { if (!ok) void api.ui.alert({ title: t('share.link'), message: s.url }); }) })))) : null));
}
