// Settings → Feed: the sources as a whole (OPML, fetching now), the keys, the credits.
import { createElement as h, useRef, useState } from 'react';
import { Button, Section, SettingRow } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { newsClient } from '../lib/news.js';
import { Notice } from './common.js';
import { Credits } from './credits.js';
import { KeyList } from './shortcuts.js';

const MAX_FILE = 400 * 1024;      // the server takes a little more

export function SettingsPage() {
  const api = getApi();
  const t = api.i18n.t;
  const holder = useRef(null);
  if (!holder.current) holder.current = newsClient(api);
  const client = holder.current;
  const input = useRef(null);
  const [notice, setNotice] = useState(null);
  const run = async (work, said) => {
    setNotice(null);
    try { setNotice({ text: said(await work()) }); } catch (e) { setNotice({ failed: true, text: t(e.code === 'not opml' || e.code === 'too large' ? 'opml.bad' : 'app.failed') }); }
  };
  const save = () => run(async () => {
    const { opml } = await client.exportSources();
    await api.ui.downloadFile({ content: opml, filename: 'konbi-news.opml', contentType: 'text/x-opml' });
  }, () => t('opml.exported'));
  const read = (file) => run(async () => {
    if (file.size > MAX_FILE) throw Object.assign(new Error('too large'), { code: 'too large' });
    return client.importSources(await file.text());
  }, (said) => t('opml.imported', { count: said.count }));
  return h('div', { 'data-testid': 'news-settings', style: { display: 'flex', flexDirection: 'column', gap: 24 } },
    h(Notice, { notice }),
    h(Section, { title: t('view.sources'), description: t('settings.sourcesHint') },
      h(SettingRow, { label: t('opml.import'), description: t('opml.importHint') },
        h('input', {
          ref: input, type: 'file', accept: '.opml,.xml,text/xml,text/x-opml', style: { display: 'none' }, 'data-testid': 'opml-file',
          onChange: (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void read(file); },
        }),
        h(Button, { variant: 'secondary', size: 'sm', icon: 'upload', onClick: () => input.current?.click() }, t('opml.choose'))),
      h(SettingRow, { label: t('opml.export'), description: t('opml.exportHint') },
        h(Button, { variant: 'secondary', size: 'sm', icon: 'download', onClick: () => void save() }, t('opml.save'))),
      h(SettingRow, { label: t('settings.refresh'), description: t('settings.refreshHint') },
        h(Button, { variant: 'secondary', size: 'sm', icon: 'refresh', onClick: () => void run(() => client.refresh(), () => t('settings.refreshing')) }, t('settings.refreshNow')))),
    h(Section, { title: t('key.title'), description: t('key.hint') }, h(KeyList, { api })),
    h(Credits, { api }));
}
