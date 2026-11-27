// Settings → Add-ons → Photos: the account Photos uses, and how to set up the phone app.

import { createElement as h, useEffect, useState } from 'react';
import { Button, Section, SettingRow, Stack, Text } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { getConnection, serverOf } from '../lib/connection.js';

export function SettingsSection() {
  const api = getApi();
  const t = api.i18n.t;
  const [conn, setConn] = useState(undefined);
  useEffect(() => { (async () => setConn(await getConnection(api, await serverOf(api))))(); }, []);
  const host = conn?.origin ? conn.origin.replace(/^https?:\/\//, '') : '';
  const copy = async () => { try { await navigator.clipboard.writeText(conn.origin); api.toast.success(t('link.copied')); } catch { api.toast.success(conn.origin); } };
  return h(Stack, { gap: 4 },
    h(Section, { title: t('settings.title'), description: t('settings.privacy') },
      h(SettingRow, { label: conn ? t('settings.account', { user: conn.username || '', host }) : conn === null ? t('dialog.notConnected') : '…' },
        conn ? h(Button, { variant: 'secondary', onClick: () => void api.ui.openPage('photos', '') }, t('dialog.openPhotos')) : null)),
    conn ? h(Section, { title: t('settings.phone') },
      h(Text, { size: 'sm' }, t('settings.phoneSteps', { url: conn.origin })),
      h('div', { style: { display: 'flex', gap: 8, marginTop: 8 } },
        h(Button, { variant: 'secondary', size: 'sm', onClick: () => void copy() }, t('settings.copyServer')))) : null);
}
