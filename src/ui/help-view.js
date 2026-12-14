// "Connect & apps" (Drive): how to reach your files from other programs: WebDAV, SFTP and
// FTP addresses (from the admin settings; only those this server offers), your user name,
// and tools for each system. Passwords: the person's konbi password (SFTPGo checks LLDAP).

import { ShellBar } from '../lib/shell-header.js';
import { createElement as h } from 'react';
import { Button, Text, Toolbar, ToolbarSpacer } from '@plugin-host/ui';

const box = { border: '1px solid var(--color-border)', borderRadius: 10, padding: 16, display: 'flex', flexDirection: 'column', gap: 8 };
const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 13, background: 'var(--color-muted)', borderRadius: 6, padding: '6px 8px', wordBreak: 'break-all', flex: 1, minWidth: 0 };

export const TOOLS = [
  { name: 'Cyberduck', url: 'https://cyberduck.io', what: 'help.tool.cyberduck', protocols: ['webdav', 'sftp', 'ftp'] },
  { name: 'WinSCP', url: 'https://winscp.net', what: 'help.tool.winscp', protocols: ['webdav', 'sftp', 'ftp'] },
  { name: 'FileZilla', url: 'https://filezilla-project.org', what: 'help.tool.filezilla', protocols: ['sftp', 'ftp'] },
  { name: 'rclone', url: 'https://rclone.org', what: 'help.tool.rclone', protocols: ['webdav', 'sftp', 'ftp'] },
];

/** What Drive stands on, and where its source is: SFTPGo's terms ask for both, the AGPL for EdenText's. */
export const CREDITS = [
  { id: 'sftpgo', name: 'SFTPGo', what: 'about.sftpgo', url: 'https://github.com/drakkan/sftpgo/tree/v2.7.6' },
  { id: 'silverbullet', name: 'SilverBullet', what: 'about.silverbullet', url: 'https://github.com/silverbulletmd/silverbullet/tree/3.0.1' },
  { id: 'edentext', name: 'EdenText', what: 'about.edentext', url: 'https://github.com/stffnb/edentext/tree/v0.16.0' },
  { id: 'konbi', name: 'konbi', what: 'about.konbi', url: 'https://git.dev.konbi.cc/konbi' },
];

/** The addresses this server offers, from the admin settings. */
export function accessPoints(config) {
  const out = [];
  const dav = String(config?.davUrl || '').trim();
  const sftp = String(config?.sftpAddress || '').trim();
  const ftp = String(config?.ftpAddress || '').trim();
  if (dav) out.push({ id: 'webdav', address: dav });
  if (sftp) out.push({ id: 'sftp', address: sftp.startsWith('sftp://') ? sftp : `sftp://${sftp}` });
  if (ftp) out.push({ id: 'ftp', address: ftp.startsWith('ftp') ? ftp : `ftps://${ftp}` });
  return out;
}

function Copy({ api, value, testid }) {
  const t = api.i18n.t;
  const copy = async () => { try { await navigator.clipboard.writeText(value); api.toast.success(t('help.copied')); } catch { api.toast.success(value); } };
  return h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
    h('code', { style: mono, 'data-testid': testid }, value),
    h(Button, { size: 'sm', variant: 'secondary', onClick: () => void copy() }, t('help.copy')));
}

export function HelpView({ api, config, username, lead }) {
  const t = api.i18n.t;
  const points = accessPoints(config);
  const offered = new Set(points.map((p) => p.id));
  const dav = points.find((p) => p.id === 'webdav');
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } },
    h(ShellBar, { on: !!lead, title: t('help.title'), lead: 'menu', onMenu: lead?.props.onClick, bar: Toolbar, barProps: null }, lead, h(Text, { weight: 'semibold' }, t('help.title')), h(ToolbarSpacer, null)),
    h('div', { 'data-testid': 'drive-help', style: { flex: 1, overflowY: 'auto', padding: 16 } },
      h('div', { style: { maxWidth: 760, display: 'flex', flexDirection: 'column', gap: 16 } },
        h(Text, { tone: 'muted' }, t('help.intro')),
        h('div', { style: box },
          h(Text, { weight: 'semibold' }, t('help.account')),
          h(Text, { size: 'sm' }, t('help.user')), h(Copy, { api, value: username || '…', testid: 'help-user' }),
          h(Text, { size: 'sm', tone: 'muted' }, t('help.password'))),
        ['webdav', 'sftp', 'ftp'].map((id) => {
          const p = points.find((x) => x.id === id);
          return h('div', { key: id, style: box, 'data-testid': `help-${id}` },
            h(Text, { weight: 'semibold' }, t(`help.${id}.title`)),
            h(Text, { size: 'sm', tone: 'muted' }, t(`help.${id}.what`)),
            p ? h(Copy, { api, value: p.address, testid: `help-${id}-address` }) : h(Text, { size: 'sm' }, t('help.notOffered')));
        }),
        dav ? h('div', { style: box },
          h(Text, { weight: 'semibold' }, t('help.systems')),
          h(Text, { size: 'sm' }, t('help.windows', { url: dav.address })),
          h(Text, { size: 'sm' }, t('help.mac', { url: dav.address })),
          h(Text, { size: 'sm' }, t('help.linux', { url: dav.address.replace(/^https:/, 'davs:').replace(/^http:/, 'dav:') })),
          h(Text, { size: 'sm' }, t('help.phones'))) : null,
        h('div', { style: box },
          h(Text, { weight: 'semibold' }, t('help.tools')),
          TOOLS.filter((x) => x.protocols.some((p) => offered.has(p))).map((x) => h('div', { key: x.name, style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
            h('div', { style: { flex: 1, minWidth: 200 } }, h(Text, { weight: 'medium' }, x.name), h(Text, { size: 'sm', tone: 'muted' }, t(x.what))),
            h(Button, { size: 'sm', variant: 'ghost', onClick: () => void api.ui.openExternalUrl(x.url) }, t('help.download'))))),
        h('div', { style: box, 'data-testid': 'drive-about' },
          h(Text, { weight: 'semibold' }, t('about.title')),
          CREDITS.map((x) => h('div', { key: x.id, style: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' } },
            h('div', { style: { flex: 1, minWidth: 200 } }, h(Text, { weight: 'medium' }, x.name), h(Text, { size: 'sm', tone: 'muted' }, t(x.what))),
            h(Button, { size: 'sm', variant: 'ghost', onClick: () => void api.ui.openExternalUrl(x.url), 'data-testid': `source-${x.id}` }, t('about.source'))))))));
}
