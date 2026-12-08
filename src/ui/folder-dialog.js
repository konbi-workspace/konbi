// "Move to…" and "Copy to…" (SPEC F25, F26): pick the folder, or make one.

import { createElement as h, useState } from 'react';
import { Alert, DialogButtons, Row, Stack, Text, ToolbarButton } from '@plugin-host/ui';
import { errorText } from '../lib/errors.js';
import { cleanName, joinPath, normalizePath, parentPath } from '../lib/paths.js';
import { isInside } from '../lib/projects.js';
import { BrowserList, browserBar, useBrowser } from './browser.js';

/** Whether these items can go into `folder`: not into themselves; a move also goes somewhere else. */
export function canTake(verb, items, folder) {
  if (items.some((i) => i.isDir && isInside(folder, i.path))) return false;
  return verb !== 'move' || items.some((i) => parentPath(i.path) !== folder);
}

export function FolderDialog({ api, client, onResult, report, verb = 'move', items = [], start = '/' }) {
  const t = api.i18n.t;
  const [path, setPath] = useState(() => normalizePath(start));
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState(null);
  const browser = useBrowser({ api, client, path, reloadKey, onError: report });

  const newFolder = async () => {
    try {
      const answer = await api.ui.prompt({
        title: t('save.newFolder'), confirmLabel: t('save.create'), cancelLabel: t('common.cancel'),
        fields: [{ name: 'name', label: t('save.folderName'), placeholder: t('save.folderName'), required: true }],
      });
      const raw = String(answer?.name ?? '').trim();
      if (!raw) return;
      setPath(await client.mkdir(joinPath(path, cleanName(raw)))); setReloadKey((k) => k + 1); setError(null);
    } catch (err) { report?.(err); setError(err); }
  };
  const fits = canTake(verb, items, path);
  return h(Stack, { gap: 3 },
    h(Text, { size: 'sm', tone: 'muted' }, t(`${verb}.choose`)),
    h(Row, { gap: 2, wrap: false },
      h('div', { style: { flex: 1, minWidth: 0 } }, browserBar({ api, browser, path, onNavigate: setPath })[0]),
      h(ToolbarButton, { icon: 'folder-plus', label: t('save.newFolder'), compact: true, onClick: () => void newFolder() })),
    h(BrowserList, { api, browser, mode: 'folder', onNavigate: setPath }),
    error ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, errorText(t, error)) : null,
    h(DialogButtons, {
      buttons: [
        { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
        { id: 'here', label: t(`${verb}.here`), variant: 'primary', disabled: !fits || browser.loading || !!browser.error },
      ],
      onClick: (id) => { if (id === 'cancel') onResult(null); else if (fits) onResult({ folder: path }); },
    }));
}
