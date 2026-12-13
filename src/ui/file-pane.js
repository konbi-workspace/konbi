// The reading pane beside the file list (SPEC F19), as Mail shows the open email: a file
// opens there as soon as it is selected, in its editor, its preview or, without either,
// its details. One bar on top: its name, the editor's state and Save, the file's actions; the file under it.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, EmptyState, Loading, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { DOWNLOAD_LIMIT } from '../lib/client.js';
import { formatSize } from '../lib/format.js';
import { PANE_AUTO_LIMIT, PANE_LIST, paneListWidth, previewKind, tooBig } from '../lib/preview.js';
import { editPath, openRoute, viewPath } from '../lib/routes.js';
import { TagChips } from './tag-chips.js';
import { ViewerView } from './viewer-view.js';
import { EditorView } from './editor-view.js';

const WIDTH_KEY = 'drive.listWidth';

export function FilePane({ api, client, connection, file, action, config, actions, fileActions, onChanged, onClose, tags = null }) {
  const t = api.i18n.t;
  const [asked, setAsked] = useState(null);             // a large file the person chose to open
  // Only what would really be fetched waits.
  const kind = previewKind(file.name);
  const fetches = file.size <= DOWNLOAD_LIMIT && (action === 'edit' || (!!kind && !tooBig(kind, file.size)));
  const waits = fetches && file.size > PANE_AUTO_LIMIT && asked !== file.path;
  const full = () => void openRoute(api, (action === 'view' ? viewPath : editPath)(file.path));
  /** The pane's bar; the viewer or editor adds its state and buttons. */
  const head = (state = '', buttons = null, title = null) => h(Toolbar, null,
    // The name gives way first: the buttons stay within reach in a narrow pane.
    title ?? h('div', { 'data-testid': 'pane-name', title: file.name, style: { flex: '0 1 auto', minWidth: 40, overflow: 'hidden', whiteSpace: 'nowrap' } }, h(Text, { weight: 'medium', truncate: true }, file.name)),
    state ? h('span', { 'data-testid': 'pane-state', style: { flex: 'none', whiteSpace: 'nowrap' } }, h(Text, { tone: 'muted', size: 'sm' }, state)) : null,
    h(ToolbarSpacer, null),
    buttons,
    actions,
    h(ToolbarButton, { icon: 'arrows-maximize', label: t('pane.full'), compact: true, onClick: full }),
    h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: onClose }));
  // One player from song to song (F39): the viewer of a song is not rebuilt for the next one.
  const shared = { key: kind === 'audio' ? 'song' : file.path, api, client, connection, path: file.path, drawUrl: config?.drawUrl || '', onChanged, head };
  const waiting = waits || (action === 'edit' && config === null);
  let body;
  if (waits) {
    body = h(EmptyState, { icon: 'file', title: t('pane.large', { size: formatSize(file.size, api.i18n.getLocale?.()) }),
      actions: h(Button, { size: 'sm', onClick: () => setAsked(file.path) }, t('pane.open')) });
  } else if (action === 'view') body = h(ViewerView, { ...shared, entry: file, actions: fileActions });
  else body = config === null ? h(Loading, { label: t('editor.loading') }) : h(EditorView, { ...shared, entry: file, editorUrl: config.editorUrl || '' });
  return h('section', { 'data-testid': 'drive-pane', 'data-pane': 'reader', className: 'bg-background', 'aria-label': file.name, style: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0, height: '100%' } },
    waiting ? head() : null,
    // All of its tags (F42); the row beside shows only their colours.
    tags?.length ? h('div', { style: { order: 1, display: 'flex', flexWrap: 'wrap', padding: '4px 12px', borderTop: '1px solid var(--color-border)' } }, h(TagChips, { tags, max: tags.length, wrap: true })) : null,
    h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } }, body));
}

/** An element's width as it changes. */
export function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    setWidth(el.clientWidth);
    if (typeof ResizeObserver !== 'function') return undefined;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width];
}

/** The list's width beside the pane, remembered; `total` is the room for both. */
export function useListWidth(api, total) {
  const [wanted, setWanted] = useState(PANE_LIST.start);
  useEffect(() => { Promise.resolve(api.storage?.get(WIDTH_KEY)).then((w) => { if (Number.isFinite(w)) setWanted(w); }).catch(() => {}); }, []);
  const width = paneListWidth(wanted, total);
  const set = (next) => {
    const w = paneListWidth(next, total);
    setWanted(w);
    Promise.resolve(api.storage?.set(WIDTH_KEY, w)).catch(() => {});
  };
  return [width, set];
}

/** The line between list and pane: drag it, or use the arrow keys. */
export function Divider({ label, width, onResize, onDragging }) {
  const from = useRef(null);
  const [over, setOver] = useState(false);
  const end = () => { if (from.current) { from.current = null; onDragging(false); } };
  return h('div', {
    role: 'separator', tabIndex: 0, 'aria-orientation': 'vertical', 'aria-label': label, 'aria-valuenow': Math.round(width), 'data-testid': 'pane-divider',
    onPointerDown: (e) => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); from.current = { x: e.clientX, width }; onDragging(true); },
    onPointerMove: (e) => { if (from.current) onResize(from.current.width + e.clientX - from.current.x); },
    onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end,
    onDoubleClick: () => onResize(PANE_LIST.start),
    onKeyDown: (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); onResize(width + (e.key === 'ArrowLeft' ? -24 : 24)); } },
    onMouseEnter: () => setOver(true), onMouseLeave: () => setOver(false),
    // 5 px to grab, 1 px of room: the bars' lines meet it on both sides.
    style: { flex: 'none', width: 5, marginInlineEnd: -4, position: 'relative', zIndex: 1, cursor: 'col-resize', touchAction: 'none', boxSizing: 'border-box', borderInlineStart: '1px solid var(--color-border)',
      background: over ? 'color-mix(in srgb, var(--color-primary) 35%, transparent)' : 'transparent' },
  });
}
