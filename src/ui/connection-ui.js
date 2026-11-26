// The connection state and the settings section that shows it (F1).
// Pattern from Bulwark's Nextcloud plugin (AGPL-3.0).

import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { Button, Row, Section, SettingRow, Spinner, Stack, Text } from '@plugin-host/ui';
import {
  adminConfig, approveServer, checkConnection, connectWithKey, disconnect, getConnection, pollFlow, startFlow,
} from '../lib/connection.js';
import { SftpgoError, errorText, needsConnect } from '../lib/errors.js';
import { hostOf } from '../lib/paths.js';
import { refreshCommands } from '../lib/commands.js';

/** status: loading | disconnected | approving | waiting | connected | expired | error */
export function useConnection(api, { pollOpts } = {}) {
  const [state, setState] = useState({ status: 'loading' });
  // Keep the palette's "Connect" entry in step with the connection.
  useEffect(() => {
    if (['connected', 'disconnected', 'expired'].includes(state.status)) void refreshCommands(api).catch(() => {});
  }, [state.status]);
  const mounted = useRef(true);
  const flowRef = useRef(null);
  const set = (next) => { if (mounted.current) setState(next); };

  const refresh = useCallback(async () => {
    let fixed = null;
    try {
      fixed = (await adminConfig(api)).server;
      const conn = await getConnection(api, { fixedServer: fixed });
      if (!conn) { set({ status: 'disconnected', fixed }); return null; }
      const check = await checkConnection(api, conn.origin);
      set({ status: 'connected', fixed, conn: { ...conn, ...check } });
      return conn;
    } catch (err) {
      if (err instanceof SftpgoError && err.code === 'wrong_server') set({ status: 'disconnected', fixed, error: err });
      else if (needsConnect(err)) set({ status: 'expired', fixed, error: err });
      else set({ status: 'error', fixed, error: err });
      return null;
    }
  }, [api]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => { mounted.current = false; flowRef.current?.abort(); };
  }, [refresh]);

  const doConnect = useCallback(async ({ withKey = false } = {}) => {
    const config = await adminConfig(api);
    const fixed = config.server;
    const suggested = state.conn?.origin;
    set({ status: 'approving', fixed });
    const controller = new AbortController();
    flowRef.current?.abort();
    flowRef.current = controller;
    try {
      if (withKey || !config.signIn) {
        const conn = await connectWithKey(api, { fixedServer: fixed, suggestedServer: suggested });
        if (!conn) { await refresh(); return null; }
      } else {
        const origin = await approveServer(api, { fixedServer: fixed, suggestedServer: suggested });
        if (!origin) { await refresh(); return null; }
        const flow = await startFlow(api, origin);
        set({ status: 'waiting', fixed, origin, loginUrl: flow.loginUrl, code: flow.code });
        try { await api.ui.openExternalUrl(flow.loginUrl); } catch { /* the user can reopen it */ }
        await pollFlow(api, flow, { signal: controller.signal, ...pollOpts });
      }
      const conn = await refresh();
      if (conn) api.toast.success(api.i18n.t('connect.done', { host: hostOf(conn.origin) }));
      return conn;
    } catch (err) {
      if (!(err instanceof SftpgoError && err.code === 'cancelled')) api.toast.error(errorText(api.i18n.t, err));
      // A sign-in that didn't finish leaves an approved server without a key: forget it.
      if (!withKey && config.signIn) await disconnectQuietly(api);
      await refresh();
      return null;
    } finally {
      if (flowRef.current === controller) flowRef.current = null;
    }
  }, [api, refresh, state.conn, pollOpts]);

  const cancel = useCallback(() => { flowRef.current?.abort(); }, []);

  const signOut = useCallback(async () => {
    try { await disconnect(api); } catch (err) { api.toast.error(errorText(api.i18n.t, err)); }
    await refresh();
  }, [api, refresh]);

  const reconnect = useCallback(async () => {
    try { await disconnect(api); } catch { /* connect again anyway */ }
    return doConnect();
  }, [api, doConnect]);

  /** Any error from an SFTPGo request: switches to "expired" when the key stopped working. */
  const report = useCallback((err) => {
    if (needsConnect(err)) set({ status: 'expired', fixed: state.fixed, error: err });
  }, [state.fixed]);

  return { ...state, refresh, connect: doConnect, cancel, signOut, reconnect, report };
}

async function disconnectQuietly(api) {
  try {
    const list = await api.proxy.accounts();
    const account = Array.isArray(list) ? list.find((a) => a.credentialId === 'sftpgo') : null;
    if (account && !account.connected) await api.proxy.disconnect('sftpgo');
  } catch { /* nothing to clean */ }
}

/** Title and text for each state. */
export function connectionMessage(t, c) {
  const fixedHost = c.fixed ? hostOf(c.fixed) : '';
  switch (c.status) {
    case 'loading': return { title: t('connect.checking') };
    case 'approving': return { title: t('connect.approving') };
    case 'waiting': return { title: t('connect.waitingTitle'), text: t(c.code ? 'connect.waitingCode' : 'connect.waiting', { host: hostOf(c.origin), code: c.code }) };
    case 'connected': {
      const host = hostOf(c.conn.origin);
      const items = t(c.conn.entries === 1 ? 'connect.home_one' : 'connect.home', { count: c.conn.entries });
      return { title: c.conn.username ? t('connect.accountUser', { host, user: c.conn.username }) : t('connect.account', { host }), text: items };
    }
    case 'expired': return { title: t('connect.expiredTitle'), text: t('connect.expired') };
    case 'error': return { title: t('error.title'), text: errorText(t, c.error) };
    default: {
      const intro = c.error?.code === 'wrong_server' ? t('error.wrong_server_host', { host: fixedHost }) : t('connect.intro');
      return { title: t('connect.title'), text: [intro, fixedHost ? t('connect.server', { host: fixedHost }) : ''].filter(Boolean).join(' ') };
    }
  }
}

/** The account as Settings shows it. */
export function ConnectionSettings({ api, connection: c }) {
  const t = api.i18n.t;
  const m = connectionMessage(t, c);
  let control;
  if (c.status === 'connected') {
    control = h(Row, { gap: 2 },
      h(Button, { variant: 'secondary', onClick: () => void c.reconnect() }, t('connect.switch')),
      h(Button, { variant: 'secondary', onClick: () => void c.signOut() }, t('connect.disconnect')));
  } else if (c.status === 'waiting') {
    control = h(Row, { gap: 2 },
      h(Button, { variant: 'secondary', onClick: () => void api.ui.openExternalUrl(c.loginUrl) }, t('connect.reopen')),
      h(Button, { variant: 'ghost', onClick: c.cancel }, t('common.cancel')));
  } else if (c.status === 'loading' || c.status === 'approving') {
    control = h(Spinner, {});
  } else if (c.status === 'error') {
    control = h(Button, { variant: 'secondary', onClick: () => void c.refresh() }, t('common.retry'));
  } else {
    control = h(Button, { onClick: () => void c.connect() }, t(c.status === 'expired' ? 'connect.again' : 'connect.button'));
  }
  const showKeyLink = c.status === 'disconnected' || c.status === 'expired' || (c.status === 'error' && c.error?.code === 'no_signin');
  return h(Stack, { gap: 4 },
    h(Section, { title: t('settings.title'), description: t('settings.privacy') },
      h(SettingRow, { label: m.title, description: m.text }, control)),
    showKeyLink
      ? h(Row, { gap: 2 },
          h(Text, { tone: 'muted', size: 'xs' }, t('connect.keyHint')),
          h(Button, { variant: 'ghost', size: 'sm', onClick: () => void c.connect({ withKey: true }) }, t('connect.withKey')))
      : null,
    c.status === 'connected' ? h(Text, { tone: 'muted', size: 'xs' }, t('settings.disconnectNote')) : null);
}
