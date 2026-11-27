// Image tools on one picture (SPEC F16): pick a tool, its options, Run. Done in the
// browser (canvas); the result goes next to the original, or replaces it.

import { createElement as h, useEffect, useMemo, useState } from 'react';
import { Alert, Checkbox, DialogButtons, Field, Input, Row, Segmented, Select, Stack, Text } from '@plugin-host/ui';
import { SftpgoError, errorText } from '../lib/errors.js';
import { baseName, parentPath } from '../lib/paths.js';
import { planUpload } from '../lib/save.js';
import { formatSize } from '../lib/format.js';
import { IMAGE_TOOLS, canReplace, imageResultName, imageToolById, planImage, processImage } from '../lib/images.js';

/** Run the tool on `entry` and save the result. Returns { path, before, after }. */
export async function runImageTool({ client, tool, options, entry, replace = false }) {
  const bytes = await client.download(entry);
  const out = await processImage(bytes, entry.name, tool.id, options);
  const dest = replace && canReplace(entry.name, tool.id, out.type)
    ? entry.path
    : await planUpload(client, parentPath(entry.path), imageResultName(entry.name, tool.id, out.type));
  await client.upload(dest, out.bytes);
  return { path: dest, before: bytes.byteLength, after: out.bytes.byteLength, width: out.width, height: out.height };
}

const num = (v) => String(v).replace(/[^\d]/g, '');

function ToolOptions({ t, tool, options, set }) {
  switch (tool.id) {
    case 'resize':
      return h(Stack, { gap: 3 },
        h(Segmented, { value: options.mode, onChange: (v) => set({ mode: v }), label: t('img.resizeBy'),
          options: [{ value: 'percent', label: t('img.byPercent') }, { value: 'box', label: t('img.byBox') }] }),
        options.mode === 'percent'
          ? h(Field, { label: t('img.percent') }, h(Input, { type: 'number', min: 1, max: 400, value: options.percent, onChange: (e) => set({ percent: num(e.target.value) }) }))
          : h(Row, { gap: 3 },
            h(Field, { label: t('img.maxWidth') }, h(Input, { type: 'number', min: 1, value: options.width, onChange: (e) => set({ width: num(e.target.value) }) })),
            h(Field, { label: t('img.maxHeight') }, h(Input, { type: 'number', min: 1, value: options.height, onChange: (e) => set({ height: num(e.target.value) }) }))));
    case 'rotate':
      return h(Stack, { gap: 3 },
        h(Field, { label: t('img.turn') }, h(Segmented, { value: options.turn, onChange: (v) => set({ turn: v }), label: t('img.turn'),
          options: [{ value: '0', label: t('img.none') }, { value: '90', label: t('pdf.angleRight') }, { value: '180', label: '180°' }, { value: '270', label: t('pdf.angleLeft') }] })),
        h(Field, { label: t('img.flip') }, h(Segmented, { value: options.flip, onChange: (v) => set({ flip: v }), label: t('img.flip'),
          options: [{ value: 'none', label: t('img.none') }, { value: 'horizontal', label: t('img.flipH') }, { value: 'vertical', label: t('img.flipV') }] })));
    case 'crop':
      return h(Stack, { gap: 2 },
        h(Text, { tone: 'muted', size: 'sm' }, t('img.cropHint')),
        h(Row, { gap: 3 }, ['top', 'bottom', 'left', 'right'].map((k) =>
          h(Field, { key: k, label: t(`img.${k}`) }, h(Input, { type: 'number', min: 0, max: 99, value: options[k], onChange: (e) => set({ [k]: num(e.target.value) || '0' }) })))));
    case 'convert':
      return h(Stack, { gap: 3 },
        h(Field, { label: t('img.format') }, h(Segmented, { value: options.format, onChange: (v) => set({ format: v }), label: t('img.format'),
          options: [{ value: 'png', label: 'PNG' }, { value: 'jpeg', label: 'JPEG' }, { value: 'webp', label: 'WebP' }] })),
        options.format === 'png' ? null : h(Field, { label: t('img.quality') }, h(Input, { type: 'number', min: 1, max: 100, value: options.quality, onChange: (e) => set({ quality: num(e.target.value) }) })));
    case 'compress':
      return h(Row, { gap: 3 },
        h(Field, { label: t('img.quality'), hint: t('img.qualityHint') }, h(Input, { type: 'number', min: 1, max: 100, value: options.quality, onChange: (e) => set({ quality: num(e.target.value) }) })),
        h(Field, { label: t('img.maxSide'), hint: t('img.maxSideHint') }, h(Input, { type: 'number', min: 0, value: options.max, onChange: (e) => set({ max: num(e.target.value) }) })));
    default:
      return null;
  }
}

export function ImageDialog({ api, client, onResult, report, path, name, size, tool: first = 'resize' }) {
  const t = api.i18n.t;
  const entry = useMemo(() => ({ path, name: name || baseName(path), size: size ?? 0, isDir: false }), [path, name, size]);
  const [toolId, setToolId] = useState(first);
  const tool = imageToolById(toolId) || IMAGE_TOOLS[0];
  const [options, setOptions] = useState(() => ({ ...tool.defaults }));
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [dims, setDims] = useState(null);
  useEffect(() => { setOptions({ ...tool.defaults }); setError(null); }, [toolId]);
  // The picture's size, to show what the result will be.
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const bytes = await client.download(entry);
        const bmp = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' });
        if (live) setDims({ width: bmp.width, height: bmp.height }); bmp.close?.();
      } catch { /* the run reports it */ }
    })();
    return () => { live = false; };
  }, [path]);

  const ready = !tool.valid || tool.valid(options);
  const plan = dims && ready ? planImage(tool.id, options, { ...dims, name: entry.name }) : null;
  const replaceable = plan && canReplace(entry.name, tool.id, plan.type);
  const go = async () => {
    setBusy(true); setError(null);
    try {
      const r = await runImageTool({ client, tool, options, entry, replace: replace && replaceable });
      onResult({ ...r, tool: tool.id });
    } catch (err) {
      if (err instanceof SftpgoError) report?.(err);
      setError(err);
    } finally { setBusy(false); }
  };
  const errText = (err) => err instanceof SftpgoError ? errorText(t, err) : err.code ? t(`img.error.${err.code}`) : String(err.message || err);

  return h(Stack, { gap: 4 },
    h(Field, { label: t('img.tool') }, h(Select, { block: true, value: toolId, onChange: setToolId, disabled: busy,
      options: IMAGE_TOOLS.map((x) => ({ value: x.id, label: t(`img.tool.${x.id}`) })) })),
    h(Text, { tone: 'muted', size: 'sm' }, t(`img.about.${tool.id}`)),
    h(ToolOptions, { t, tool, options, set: (patch) => setOptions((o) => ({ ...o, ...patch })) }),
    dims ? h(Text, { size: 'sm', 'data-testid': 'img-dims' }, plan
      ? t('img.dims', { from: `${dims.width} × ${dims.height}`, to: `${plan.width} × ${plan.height}` })
      : `${dims.width} × ${dims.height}`) : null,
    tool.inPlace ? h(Checkbox, { checked: replace && !!replaceable, disabled: !replaceable, onChange: setReplace, label: t('pdf.replace', { name: entry.name }) }) : null,
    error ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, errText(error)) : null,
    h(DialogButtons, {
      buttons: [
        { id: 'cancel', label: t('common.cancel'), variant: 'secondary', disabled: busy },
        { id: 'run', label: busy ? t('pdf.working') : t(`img.run.${tool.id}`), variant: 'primary', busy, disabled: busy || !ready },
      ],
      onClick: (id) => { if (id === 'cancel') { if (!busy) onResult(null); } else if (!busy && ready) void go(); },
    }));
}

export const sizeChange = (r, locale) => `${formatSize(r.before, locale)} → ${formatSize(r.after, locale)}`;
