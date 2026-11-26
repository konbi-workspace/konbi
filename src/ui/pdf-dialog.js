// PDF tools on one file (Stirling-PDF): pick a tool, its few options, Run. The result
// goes next to the original (or replaces it, for tools that change a PDF in place).

import { createElement as h, useEffect, useMemo, useState } from 'react';
import { Alert, Checkbox, DialogButtons, Field, Input, Segmented, Select, Stack, Text } from '@plugin-host/ui';
import { SftpgoError, errorText } from '../lib/errors.js';
import { baseName, joinPath, parentPath } from '../lib/paths.js';
import { planUpload } from '../lib/save.js';
import { OCR_LANGUAGES, PDF_TOOLS, createPdfClient, isPdf, resultName, toolById, unzip } from '../lib/pdf.js';
import { BrowserList, browserBar, useBrowser } from './browser.js';

const PDF = 'application/pdf';

/** Read a file from SFTPGo as a part for Stirling. */
async function filePart(client, entry, signal) {
  const bytes = await client.download(entry, { signal });
  return { bytes, name: entry.name, type: PDF };
}

/** Run `tool` on `entry` (plus `others` for merge) and save the result. Returns the path to show. */
export async function runPdfTool({ client, pdf, tool, options, entry, others = [], replace = false, signal }) {
  const files = [await filePart(client, entry, signal)];
  for (const other of others) files.push(await filePart(client, other, signal));
  const out = await pdf.run(tool.endpoint, files, tool.fields(options), { signal });
  const folder = parentPath(entry.path);
  if (tool.zip && !/pdf/i.test(out.type)) {
    // Split: one PDF per part, in a new folder beside the original.
    const parts = await unzip(out.bytes);
    const dir = await planUpload(client, folder, `${entry.name.replace(/\.pdf$/i, '')} (parts)`);
    await client.mkdir(dir);
    for (const part of parts) await client.upload(joinPath(dir, part.name), part.bytes, { signal });
    return dir;
  }
  const dest = replace && tool.inPlace ? entry.path : await planUpload(client, folder, resultName(entry.name, tool.suffix || (tool.zip ? 'part' : '')));
  await client.upload(dest, out.bytes, { signal });
  return dest;
}

function ToolOptions({ api, tool, options, set, entry, client, others, setOthers }) {
  const t = api.i18n.t;
  switch (tool.id) {
    case 'compress':
      return h(Field, { label: t('pdf.level') }, h(Segmented, { value: options.level, onChange: (v) => set({ level: v }), label: t('pdf.level'),
        options: [{ value: '2', label: t('pdf.levelLight') }, { value: '4', label: t('pdf.levelMedium') }, { value: '7', label: t('pdf.levelStrong') }] }));
    case 'rotate':
      return h(Field, { label: t('pdf.angle') }, h(Segmented, { value: options.angle, onChange: (v) => set({ angle: v }), label: t('pdf.angle'),
        options: [{ value: '90', label: t('pdf.angleRight') }, { value: '180', label: '180°' }, { value: '270', label: t('pdf.angleLeft') }] }));
    case 'split':
      return h(Field, { label: t('pdf.pagesPerFile') }, h(Input, { type: 'number', min: 1, value: options.pages, onChange: (e) => set({ pages: e.target.value.replace(/\D/g, '') || '1' }) }));
    case 'removePages':
      return h(Field, { label: t('pdf.pagesToRemove'), hint: t('pdf.pagesHint') }, h(Input, { value: options.pages, placeholder: '2, 5-7', onChange: (e) => set({ pages: e.target.value }) }));
    case 'pageNumbers':
      return h(Field, { label: t('pdf.position') }, h(Select, { block: true, value: options.position, onChange: (v) => set({ position: v }),
        options: [{ value: '8', label: t('pdf.posBottomCenter') }, { value: '9', label: t('pdf.posBottomRight') }, { value: '3', label: t('pdf.posTopRight') }] }));
    case 'watermark':
      return h(Field, { label: t('pdf.watermarkText') }, h(Input, { value: options.text, placeholder: t('pdf.watermarkPlaceholder'), onChange: (e) => set({ text: e.target.value }) }));
    case 'ocr':
      return h(Field, { label: t('pdf.language'), hint: t('pdf.ocrHint') }, h(Select, { block: true, value: options.language, onChange: (v) => set({ language: v }),
        options: OCR_LANGUAGES.map((code) => ({ value: code, label: t(`pdf.lang.${code}`) })) }));
    case 'protect':
      return h(Field, { label: t('pdf.password'), hint: t('pdf.passwordHint') }, h(Input, { value: options.password, autoComplete: 'new-password', onChange: (e) => set({ password: e.target.value }) }));
    case 'unlock':
      return h(Field, { label: t('pdf.currentPassword') }, h(Input, { type: 'password', value: options.password, autoComplete: 'off', onChange: (e) => set({ password: e.target.value }) }));
    case 'merge':
      return h(MergePicker, { api, client, entry, others, setOthers });
    default:
      return null;
  }
}

/** Merge: tick the other PDFs, in the order they should follow this one. */
function MergePicker({ api, client, entry, others, setOthers }) {
  const t = api.i18n.t;
  const [path, setPath] = useState(parentPath(entry.path));
  const browser = useBrowser({ api, client, path });
  const selected = useMemo(() => new Map(others.map((o) => [o.path, o])), [others]);
  const toggle = (e) => setOthers(selected.has(e.path) ? others.filter((o) => o.path !== e.path) : [...others, e]);
  const [crumbs] = browserBar({ api, browser, path, onNavigate: setPath });
  return h(Stack, { gap: 2 },
    h(Text, { size: 'sm' }, t('pdf.mergeOrder', { list: [entry, ...others].map((e) => e.name).join(' → ') })),
    crumbs,
    h('div', { style: { maxHeight: 260, overflowY: 'auto', border: '1px solid var(--color-border)', borderRadius: 8 } },
      h(BrowserList, { api, browser, mode: 'files', selected, onNavigate: setPath, onToggle: toggle,
        isDisabled: (e) => !isPdf(e) || e.path === entry.path, disabledHint: t('pdf.onlyPdf') })));
}

export function PdfDialog({ api, client, onResult, report, path, name, size, tool: first = 'compress', pdfUrl }) {
  const t = api.i18n.t;
  const entry = useMemo(() => ({ path, name: name || baseName(path), size: size ?? 0, isDir: false }), [path, name, size]);
  const pdf = useMemo(() => createPdfClient(api, pdfUrl), [pdfUrl]);
  const [toolId, setToolId] = useState(first);
  const tool = toolById(toolId) || PDF_TOOLS[0];
  const [options, setOptions] = useState(() => ({ ...tool.defaults }));
  const [others, setOthers] = useState([]);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { setOptions({ ...tool.defaults }); setError(null); }, [toolId]);

  const ready = (!tool.valid || tool.valid(options)) && (!tool.multi || others.length > 0);
  const go = async () => {
    setBusy(true); setError(null);
    try {
      const shown = await runPdfTool({ client, pdf, tool, options, entry, others, replace });
      onResult({ path: shown, tool: tool.id });
    } catch (err) {
      if (!(err instanceof SftpgoError && err.code.startsWith('pdf'))) report?.(err);
      setError(err);
    } finally { setBusy(false); }
  };

  return h(Stack, { gap: 4 },
    h(Field, { label: t('pdf.tool') }, h(Select, { block: true, value: toolId, onChange: setToolId, disabled: busy,
      options: PDF_TOOLS.map((x) => ({ value: x.id, label: t(`pdf.tool.${x.id}`) })) })),
    h(Text, { tone: 'muted', size: 'sm' }, t(`pdf.about.${tool.id}`)),
    h(ToolOptions, { api, tool, options, set: (patch) => setOptions((o) => ({ ...o, ...patch })), entry, client, others, setOthers }),
    tool.inPlace ? h(Checkbox, { checked: replace, onChange: setReplace, label: t('pdf.replace', { name: entry.name }) }) : null,
    error ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, errorText(t, error)) : null,
    h(DialogButtons, {
      buttons: [
        { id: 'cancel', label: t('common.cancel'), variant: 'secondary', disabled: busy },
        { id: 'run', label: busy ? t('pdf.working') : t(`pdf.run.${tool.id}`), variant: 'primary', busy, disabled: busy || !ready },
      ],
      onClick: (id) => { if (id === 'cancel') { if (!busy) onResult(null); } else if (!busy && ready) void go(); },
    }));
}
