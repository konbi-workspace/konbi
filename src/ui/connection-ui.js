// The connection state and the settings section that shows it (F1).
// Pattern from Bulwark's Nextcloud plugin (AGPL-3.0).

import { createElement as h, useCallback, useEffect, useRef, useState } from 'react';
import { Button, Row, Section, SettingRow, Spinner, Stack, Text } from '@plugin-host/ui';
import { adminServer, checkConnection, connect, disconnect, getConnection } from '../lib/connection.js';
import { SftpgoError, errorText, needsConnect } from '../lib/errors.js';
import { hostOf } from '../lib/paths.js';

/** status: loading | disconnected | connecting | connected | expired | error */
export function useConnection(api) {
  const [state, setState] = useState({ status: 'loading' });
  const mounted = useRef(true);
  const set = (next) => { if (mounted.current) setState(next); };

  const refresh = useCallback(async () => {
    let fixed = null;
    try {
      fixed = await adminServer(api);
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
    return () => { mounted.current = false; };
  }, [refresh]);

  const doConnect = useCallback(async () => {
    const fixed = await adminServer(api);
    const previous = state.conn?.origin;
    set({ status: 'connecting', fixed });
    try {
      const conn = await connect(api, { fixedServer: fixed, suggestedServer: previous });
      if (!conn) { await refresh(); return null; }
      set({ status: 'connected', fixed, conn });
      api.toast.success(api.i18n.t('connect.done', { host: hostOf(conn.origin) }));
      return conn;
    } catch (err) {
      api.toast.error(errorText(api.i18n.t, err));
      await refresh();
      return null;
    }
  }, [api, refresh, state.conn]);

  const signOut = useCallback(async () => {
    try { await disconnect(api); } catch (err) { api.toast.error(errorText(api.i18n.t, err)); }
    await refresh();
  }, [api, refresh]);

  const switchKey = useCallback(async () => {
    try { await disconnect(api); } catch { /* connect again anyway */ }
    return doConnect();
  }, [api, doConnect]);

  return { ...state, refresh, connect: doConnect, signOut, switchKey };
}

/** Title and text for each state. */
export function connectionMessage(t, c) {
  const fixedHost = c.fixed ? hostOf(c.fixed) : '';
  switch (c.status) {
    case 'loading': return { title: t('connect.checking') };
    case 'connecting': return { title: t('connect.approving') };
    case 'connected': return {
      title: t('connect.account', { host: hostOf(c.conn.origin) }),
      text: t(c.conn.entries === 1 ? 'connect.home_one' : 'connect.home', { count: c.conn.entries }),
    };
    case 'expired': return { title: t('connect.expiredTitle'), text: t('connect.expired') };
    case 'error': return { title: t('error.title'), text: errorText(t, c.error) };
    default: {
      const intro = c.error?.code === 'wrong_server' ? t('error.wrong_server_host', { host: fixedHost }) : t('connect.intro');
      return { title: t('connect.title'), text: [intro, fixedHost ? t('connect.server', { host: fixedHost }) : '', t('connect.keyHint')].filter(Boolean).join(' ') };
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
      h(Button, { variant: 'secondary', onClick: () => void c.switchKey() }, t('connect.switch')),
      h(Button, { variant: 'secondary', onClick: () => void c.signOut() }, t('connect.disconnect')));
  } else if (c.status === 'loading' || c.status === 'connecting') {
    control = h(Spinner, {});
  } else if (c.status === 'error') {
    control = h(Button, { variant: 'secondary', onClick: () => void c.refresh() }, t('common.retry'));
  } else {
    control = h(Button, { onClick: () => void c.connect() }, t(c.status === 'expired' ? 'connect.again' : 'connect.button'));
  }
  return h(Stack, { gap: 4 },
    h(Section, { title: t('settings.title'), description: t('settings.privacy') },
      h(SettingRow, { label: m.title, description: m.text }, control)),
    c.status === 'connected' ? h(Text, { tone: 'muted', size: 'xs' }, t('settings.disconnectNote')) : null);
}
