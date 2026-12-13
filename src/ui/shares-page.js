// The link lists of the SFTPGo app: share links (/~shares) and upload links
// (/~uploads), with copy, open and revoke. /~shares/<id> highlights one.

import { ShellBar } from '../lib/shell-header.js';
import { createElement as h, useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, List, ListRow, Loading, Page, RowAction, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { createClient } from '../lib/client.js';
import { errorText } from '../lib/errors.js';
import { formatDate } from '../lib/format.js';
import { copyText } from './copy-field.js';

export function SharesView({ api, client, connection, scope = 1, selectedId, onChanged, lead = null }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const [state, setState] = useState({ loading: true, shares: [], error: null });
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    client.listShares().then(
      (shares) => { if (live) setState({ loading: false, shares: shares.filter((s) => (scope === 2) === (s.scope === 2)), error: null }); },
      (error) => { if (live) { connection.report(error); setState({ loading: false, shares: [], error }); } },
    );
    return () => { live = false; };
  }, [client, reloadKey, scope]);

  const copy = async (share) => {
    if (!(await copyText(api, share.url))) {
      await api.ui.alert({ title: t('share.link'), message: share.url });
    }
  };
  const revoke = async (share) => {
    const ok = await api.ui.confirm({
      title: t('shares.revokeTitle', { name: share.name }), message: t('shares.revokeText'),
      confirmLabel: t('shares.revoke'), cancelLabel: t('common.cancel'), danger: true,
    });
    if (!ok) return;
    try {
      await client.deleteShare(share.id);
      api.toast.success(t('shares.revoked'));
      setReloadKey((k) => k + 1);
      onChanged?.();
    } catch (err) {
      connection.report(err); api.toast.error(errorText(t, err));
    }
  };
  const describe = (s) => {
    const parts = [s.scope === 2 ? t('shares.uploadTo', { path: s.paths.join(', ') }) : s.paths.join(', ')];
    parts.push(s.expires ? (s.expires < Date.now() ? t('shares.expired') : t('shares.until', { date: formatDate(s.expires, locale) })) : t('shares.noExpiry'));
    if (s.hasPassword) parts.push(t('shares.withPassword'));
    parts.push(s.lastUse ? t('shares.usedOn', { count: s.uses, date: formatDate(s.lastUse, locale) }) : t('shares.unused'));
    return parts.join(' · ');
  };

  let body;
  if (state.loading) body = h(Loading, { label: t('browser.loading') });
  else if (state.error) body = h(EmptyState, { icon: 'alert-triangle', title: errorText(t, state.error), actions: h(Button, { variant: 'secondary', size: 'sm', onClick: () => setReloadKey((k) => k + 1) }, t('common.retry')) });
  else if (!state.shares.length) body = scope === 2
    ? h(EmptyState, { icon: 'cloud-upload', title: t('uploads.empty'), description: t('uploads.emptyHint') })
    : h(EmptyState, { icon: 'link', title: t('shares.empty'), description: t('shares.emptyHint') });
  else {
    body = h(List, { label: t('shares.title') }, state.shares.map((s) => h(ListRow, {
      key: s.id, title: s.name || s.id, subtitle: describe(s), icon: s.scope === 2 ? 'cloud-upload' : 'link', selected: s.id === selectedId,
      actions: [
        h(RowAction, { key: 'copy', icon: 'copy', label: t('share.copy'), onClick: () => void copy(s) }),
        h(RowAction, { key: 'open', icon: 'external-link', label: t('shares.open'), onClick: () => void Promise.resolve().then(() => api.ui.openExternalUrl(s.url)).catch(() => {}) }),
        h(RowAction, { key: 'revoke', icon: 'trash', label: t('shares.revoke'), danger: true, onClick: () => void revoke(s) }),
      ],
    })));
  }
  return h(Page, { flush: true },
    h(ShellBar, { title: t(scope === 2 ? 'app.uploadLinks' : 'app.shareLinks'), lead: lead ? 'menu' : 'none', onMenu: lead?.props.onClick, on: !!lead, actions: h(ToolbarButton, { icon: 'refresh', label: t('files.refresh'), onClick: () => setReloadKey((k) => k + 1) }), bar: Toolbar, barProps: null },
      lead,
      h(Text, { weight: 'medium' }, t(scope === 2 ? 'app.uploadLinks' : 'app.shareLinks')),
      h(ToolbarSpacer, null),
      h(ToolbarButton, { icon: 'refresh', label: t('files.refresh'), compact: true, busy: state.loading, onClick: () => setReloadKey((k) => k + 1) })),
    body);
}
