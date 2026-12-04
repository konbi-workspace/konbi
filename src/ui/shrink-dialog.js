// A smaller copy of one PDF (SPEC F22): how much, Run; the server saves the copy beside it.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, DialogButtons, Field, Segmented, Stack, Text } from '@plugin-host/ui';
import { projectsClient } from '../lib/projects.js';
import { SHRINK_LEVELS, shrinkError, shrinkPdf } from '../lib/shrink.js';

export function ShrinkDialog({ api, client, onResult, path, name }) {
  const t = api.i18n.t;
  const [level, setLevel] = useState('medium');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);                // {tone, text}
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const go = async () => {
    setBusy(true); setNote(null);
    try {
      const done = await shrinkPdf(await projectsClient(api), { path, level, word: t('pdf.word') }, { live: () => live.current });
      if (!done) return;
      client.forget();
      if (done.result) onResult({ path: done.result, before: done.before, after: done.after });
      else setNote({ tone: 'info', text: t('pdf.nothing') });
    } catch (err) {
      setNote({ tone: 'danger', text: t(shrinkError(err.reason)) });
    } finally { if (live.current) setBusy(false); }
  };

  return h(Stack, { gap: 4 },
    h(Field, { label: t('pdf.level') }, h(Segmented, { value: level, onChange: (v) => { if (!busy) { setLevel(v); setNote(null); } }, label: t('pdf.level'),
      options: SHRINK_LEVELS.map((id) => ({ value: id, label: t(`pdf.level.${id}`) })) })),
    h(Text, { size: 'sm' }, t(`pdf.about.${level}`)),
    h(Text, { tone: 'muted', size: 'sm' }, t('pdf.copy')),
    busy ? h(Alert, { tone: 'info', icon: 'info-circle' }, t('pdf.waiting')) : null,
    note ? h(Alert, { tone: note.tone, icon: note.tone === 'danger' ? 'alert-triangle' : 'info-circle' }, note.text) : null,
    h(DialogButtons, {
      buttons: [
        { id: 'cancel', label: busy || note ? t('pdf.close') : t('common.cancel'), variant: 'secondary' },
        { id: 'run', label: busy ? t('pdf.working') : t('pdf.run'), variant: 'primary', busy, disabled: busy || !!note },
      ],
      onClick: (id) => { if (id === 'cancel') onResult(null); else if (!busy) void go(); },
    }));
}
