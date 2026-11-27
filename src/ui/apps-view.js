// "Phone & apps" (Photos): set up the Immich phone app (server address, sign-in, backup),
// store links, and tools to bring photos in from elsewhere.

import { createElement as h } from 'react';
import { Button, Text } from '@plugin-host/ui';
import { Header } from './header.js';

const box = { border: '1px solid var(--color-border)', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 8 };
const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 13, background: 'var(--color-muted)', borderRadius: 6, padding: '6px 8px', wordBreak: 'break-all', flex: 1, minWidth: 0 };

export const STORES = [
  { id: 'ios', url: 'https://apps.apple.com/app/immich/id1613945652' },
  { id: 'android', url: 'https://play.google.com/store/apps/details?id=app.alextran.immich' },
  { id: 'fdroid', url: 'https://f-droid.org/packages/app.alextran.immich/' },
];
export const TOOLS = [
  { id: 'immichGo', url: 'https://github.com/simulot/immich-go' },
  { id: 'cli', url: 'https://immich.app/docs/features/command-line-interface' },
];

export function AppsView({ api, origin, narrow, openMenu, go }) {
  const t = api.i18n.t;
  const copy = async () => { try { await navigator.clipboard.writeText(origin); api.toast.success(t('link.copied')); } catch { api.toast.success(origin); } };
  const link = (label, url) => h(Button, { key: url, size: 'sm', variant: 'secondary', onClick: () => void api.ui.openExternalUrl(url) }, label);
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    h(Header, { api, title: t('nav.apps'), narrow, openMenu }),
    h('div', { 'data-testid': 'photos-apps', style: { flex: 1, overflowY: 'auto', padding: 16 } },
      h('div', { style: { maxWidth: 760, display: 'flex', flexDirection: 'column', gap: 16 } },
        h('div', { style: box },
          h(Text, { weight: 'semibold' }, t('apps.phoneTitle')),
          h(Text, { size: 'sm', tone: 'muted' }, t('apps.phoneWhat')),
          h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap' } }, STORES.map((s) => link(t(`apps.store.${s.id}`), s.url))),
          h('ol', { style: { margin: '4px 0 0', paddingInlineStart: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14 } },
            h('li', null, t('apps.step1')),
            h('li', null, t('apps.step2'), h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 } },
              h('code', { style: mono, 'data-testid': 'apps-server' }, origin), h(Button, { size: 'sm', variant: 'secondary', onClick: () => void copy() }, t('help.copy')))),
            h('li', null, t('apps.step3')),
            h('li', null, t('apps.step4')))),
        h('div', { style: box },
          h(Text, { weight: 'semibold' }, t('apps.webTitle')),
          h(Text, { size: 'sm', tone: 'muted' }, t('apps.webWhat')),
          h('div', null, link(t('app.openImmich'), origin))),
        h('div', { style: box },
          h(Text, { weight: 'semibold' }, t('apps.importTitle')),
          h(Text, { size: 'sm', tone: 'muted' }, t('apps.importWhat')),
          TOOLS.map((x) => h('div', { key: x.id, style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
            h('div', { style: { flex: 1, minWidth: 200 } }, h(Text, { weight: 'medium' }, t(`apps.tool.${x.id}`)), h(Text, { size: 'sm', tone: 'muted' }, t(`apps.tool.${x.id}.what`))),
            link(t('apps.more'), x.url))),
          h(Text, { size: 'sm', tone: 'muted' }, t('apps.drive')),
          h('div', null, h(Button, { size: 'sm', variant: 'ghost', onClick: () => void api.ui.openPage('drive', '~help') }, t('apps.driveHelp')))))));
}
