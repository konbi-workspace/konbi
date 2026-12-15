// F4 "Save to SFTPGo": pick a folder (or make one), then save an attachment
// or the whole message there. Opens on the last folder used; for an email in a
// project, on the project's folder (F17).

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Button, DialogButtons, ProgressBar, Row, Stack, Text, ToolbarButton } from '@plugin-host/ui';
import { SftpgoError, errorText } from '../lib/errors.js';
import { formatSize } from '../lib/format.js';
import { cleanName, joinPath } from '../lib/paths.js';
import { SAVE_FOLDER_KEY, saveAttachment, saveMessage } from '../lib/save.js';
import { emailProjects, isInside, projectsClient } from '../lib/projects.js';
import { BrowserList, browserBar, useBrowser } from './browser.js';

export function SaveDialog({ api, client, onResult, report, kind, emailId, blobId, name, size }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const [path, setPath] = useState('/');
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState({ phase: 'pick' });
  const abortRef = useRef(null);
  const browser = useBrowser({ api, client, path, reloadKey, onError: report });

  const [projects, setProjects] = useState([]);   // those of this email, with a folder
  const chosen = useRef(false);                   // the person picked a folder: leave it
  const open = (p) => { chosen.current = true; setPath(p); };

  useEffect(() => {
    let live = true;
    (async () => {
      const last = await Promise.resolve(api.storage.get(SAVE_FOLDER_KEY)).catch(() => null);
      if (live && !chosen.current && typeof last === 'string' && last) setPath(last);
      const service = await projectsClient(api);
      if (!service) return;
      const [email, folders] = await Promise.all([api.email.get(emailId), service.folders()]);
      const mine = emailProjects(folders, email?.keywords);
      if (!live || !mine.length) return;
      setProjects(mine);
      if (!chosen.current) setPath(mine[0].path);
    })().catch(() => {});                          // without projects, the last folder
    return () => { live = false; abortRef.current?.abort(); };
  }, []);

  const fail = (err) => {
    if (err instanceof SftpgoError && err.code === 'cancelled') { setState({ phase: 'pick' }); return; }
    report?.(err);
    setState({ phase: 'error', error: err });
  };

  const newFolder = async () => {
    try {
      const answer = await api.ui.prompt({
        title: t('save.newFolder'), confirmLabel: t('save.create'), cancelLabel: t('common.cancel'),
        fields: [{ name: 'name', label: t('save.folderName'), placeholder: t('save.folderName'), required: true }],
      });
      const raw = String(answer?.name ?? '').trim();
      if (!raw) return;
      const target = await client.mkdir(joinPath(path, cleanName(raw)));
      open(target); setReloadKey((k) => k + 1);
    } catch (err) {
      fail(err);
    }
  };

  const save = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ phase: 'saving', loaded: 0, total: size || 0 });
    const opts = { signal: controller.signal, onProgress: (loaded, total) => setState({ phase: 'saving', loaded, total }) };
    try {
      const saved = kind === 'message'
        ? await saveMessage(api, client, { emailId, name }, path, opts)
        : await saveAttachment(api, client, { emailId, blobId, name }, path, opts);
      // A project's folder isn't where the next unrelated file should go.
      if (!projects.some((p) => isInside(path, p.path))) Promise.resolve(api.storage.set(SAVE_FOLDER_KEY, path)).catch(() => {});
      onResult({ path: saved, folder: path, url: client.webUrl(path) });
    } catch (err) {
      fail(err);
    }
  };

  const saving = state.phase === 'saving';
  const click = (id) => {
    if (id === 'cancel') { if (saving) abortRef.current?.abort(); else onResult(null); }
    if (id === 'save') void save();
  };
  return h(Stack, { gap: 3 },
    h(Text, null, t('save.choose', { name: size ? `${name} (${formatSize(size, locale)})` : name })),
    projects.length ? h('div', { 'data-testid': 'save-projects' }, h(Stack, { gap: 1 },
      h(Text, { size: 'xs', tone: 'muted' }, t('project.saveHint')),
      h(Row, { gap: 2 }, projects.map((p) => h(Button, { key: p.slug, size: 'sm', variant: isInside(path, p.path) ? 'primary' : 'secondary', icon: 'layout-kanban', disabled: saving, onClick: () => open(p.path) }, p.name))))) : null,
    h(Row, { gap: 2, wrap: false },
      ...browserBar({ api, browser, path, onNavigate: open }),
      h(ToolbarButton, { icon: 'folder-plus', label: t('save.newFolder'), compact: true, disabled: saving, onClick: () => void newFolder() })),
    h(BrowserList, { api, browser, mode: 'folder', onNavigate: open }),
    saving ? h(Stack, { gap: 2 },
      h(Text, { size: 'xs' }, t('save.saving')),
      h(ProgressBar, { value: state.total ? state.loaded / state.total : null, label: t('picker.progress') })) : null,
    state.phase === 'error' ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, errorText(t, state.error)) : null,
    h(DialogButtons, {
      buttons: [
        { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
        { id: 'save', label: t('save.here'), variant: 'primary', busy: saving, disabled: saving || browser.loading || !!browser.error },
      ],
      onClick: click,
    }),
  );
}
