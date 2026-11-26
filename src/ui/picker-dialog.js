// F2 "From SFTPGo" in the composer's Attach menu: pick files, attach copies
// to that composer (api.composer.attach with the click's composerId).
// Share links (F7) come in M3.

import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, DialogButtons, ProgressBar, Row, Stack, Text } from '@plugin-host/ui';
import { attachEntries, attachable } from '../lib/attach.js';
import { SftpgoError, errorText } from '../lib/errors.js';
import { formatSize } from '../lib/format.js';
import { BrowserList, browserBar, useBrowser } from './browser.js';

export const LAST_PATH_KEY = 'pickerPath';

export function PickerDialog({ api, client, onResult, report, composerId }) {
  const t = api.i18n.t;
  const locale = api.i18n.getLocale?.();
  const [path, setPath] = useState('/');
  const [selected, setSelected] = useState(() => new Map());
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const abortRef = useRef(null);
  const browser = useBrowser({ api, client, path, onError: report });

  useEffect(() => {
    Promise.resolve(api.storage.get(LAST_PATH_KEY)).then((p) => { if (typeof p === 'string' && p) setPath(p); }).catch(() => {});
    return () => abortRef.current?.abort();
  }, []);

  const navigate = (p) => { setPath(p); Promise.resolve(api.storage.set(LAST_PATH_KEY, p)).catch(() => {}); };
  const toggle = (entry) => setSelected((prev) => {
    const next = new Map(prev);
    if (next.has(entry.path)) next.delete(entry.path); else next.set(entry.path, entry);
    return next;
  });
  const entries = useMemo(() => [...selected.values()], [selected]);
  const total = entries.reduce((n, e) => n + (e.size || 0), 0);

  const attach = async () => {
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    let attached = 0;
    setBusy({ index: 0, count: entries.length, loaded: 0, total: entries[0]?.size || 0, name: entries[0]?.name });
    try {
      if (!composerId) throw new SftpgoError('attach_refused');
      await attachEntries(api, client, entries, {
        signal: controller.signal,
        onProgress: (p) => setBusy(p),
        onAttach: async (blob) => {
          const ok = await api.composer.attach(composerId, blob);
          if (ok !== false) attached++;
          return ok;
        },
      });
      onResult({ action: 'attach', attached });
    } catch (err) {
      // Files already in the message stay there; drop them from the selection
      // so trying again doesn't attach them twice.
      if (attached) {
        const done = new Set(entries.slice(0, attached).map((e) => e.path));
        setSelected((prev) => new Map([...prev].filter(([p]) => !done.has(p))));
        api.toast.success(t(attached === 1 ? 'composer.attached_one' : 'composer.attached', { count: attached }));
      }
      setBusy(null);
      if (err instanceof SftpgoError && err.code === 'cancelled') return;
      report?.(err);
      setError(err);
    }
  };

  const click = (id) => {
    if (id === 'cancel') { if (busy) abortRef.current?.abort(); else onResult(null); }
    if (id === 'attach') void attach();
  };
  const fraction = busy && busy.total ? busy.loaded / busy.total : null;
  return h(Stack, { gap: 3 },
    h(Row, { gap: 2, wrap: false }, ...browserBar({ api, browser, path, onNavigate: navigate })),
    h(BrowserList, {
      api, browser, mode: 'files', selected, onNavigate: navigate, onToggle: toggle,
      isDisabled: (e) => !attachable(e), disabledHint: t('picker.tooLarge'),
    }),
    h(Text, { tone: 'muted', size: 'xs' },
      entries.length ? t('picker.selected', { count: entries.length, size: formatSize(total, locale) }) : t('picker.hint')),
    busy ? h(Stack, { gap: 2 },
      h(Text, { size: 'xs' }, t('picker.downloading', { name: busy.name ?? '', index: (busy.index ?? 0) + 1, count: busy.count ?? 1 })),
      h(ProgressBar, { value: fraction, label: t('picker.progress') })) : null,
    error ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, errorText(t, error)) : null,
    h(DialogButtons, {
      buttons: [
        { id: 'cancel', label: t('common.cancel'), variant: 'secondary' },
        { id: 'attach', label: t('picker.attach'), variant: 'primary', disabled: !entries.length || !!busy, busy: !!busy },
      ],
      onClick: click,
    }),
  );
}
