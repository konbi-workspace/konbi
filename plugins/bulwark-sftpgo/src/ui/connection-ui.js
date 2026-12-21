// The connection state, shown by the app and its dialogs when Drive isn't connected (F1).
// Pattern from Bulwark's Nextcloud plugin (AGPL-3.0).

import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import {
  adminConfig, approveServer, checkConnection, connectWithKey, getConnection, pollFlow, startFlow,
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
      // Draw the Drive at once; the key is checked behind it (an expired one shows the sign-in then).
      set({ status: 'connected', fixed, conn });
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

  const doConnect = useCallback(async () => {
    const config = await adminConfig(api);
    const fixed = config.server;
    const suggested = state.conn?.origin;
    set({ status: 'approving', fixed });
    const controller = new AbortController();
    flowRef.current?.abort();
    flowRef.current = controller;
    try {
      if (!config.signIn) {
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
      if (config.signIn) await disconnectQuietly(api);
      await refresh();
      return null;
    } finally {
      if (flowRef.current === controller) flowRef.current = null;
    }
  }, [api, refresh, state.conn, pollOpts]);

  const cancel = useCallback(() => { flowRef.current?.abort(); }, []);

  /** Any error from an SFTPGo request: switches to "expired" when the key stopped working. */
  const report = useCallback((err) => {
    if (needsConnect(err)) set({ status: 'expired', fixed: state.fixed, error: err });
  }, [state.fixed]);

  return { ...state, refresh, connect: doConnect, cancel, report };
}

async function disconnectQuietly(api) {
  try {
    const list = await api.proxy.accounts();
    const account = Array.isArray(list) ? list.find((a) => a.credentialId === 'sftpgo') : null;
    if (account && !account.connected) await api.proxy.disconnect('sftpgo');
  } catch { /* nothing to clean */ }
}

/** Title and text for each state in which Drive can't be used yet. */
export function connectionMessage(t, c) {
  const fixedHost = c.fixed ? hostOf(c.fixed) : '';
  switch (c.status) {
    case 'loading': return { title: t('connect.checking') };
    case 'approving': return { title: t('connect.approving') };
    case 'waiting': return { title: t('connect.waitingTitle'), text: t(c.code ? 'connect.waitingCode' : 'connect.waiting', { host: hostOf(c.origin), code: c.code }) };
    case 'expired': return { title: t('connect.expiredTitle'), text: t('connect.expired') };
    case 'error': return { title: t('error.title'), text: errorText(t, c.error) };
    default: {
      const intro = c.error?.code === 'wrong_server' ? t('error.wrong_server_host', { host: fixedHost }) : t('connect.intro');
      return { title: t('connect.title'), text: [intro, fixedHost ? t('connect.server', { host: fixedHost }) : ''].filter(Boolean).join(' ') };
    }
  }
}
