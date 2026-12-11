// What a message box holds besides its text (SPEC 7.1): the files waiting to be sent,
// the preview of a link, and the place files can be dropped on.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { FileIcon, Input, ToolbarButton } from '@plugin-host/ui';
import { firstLink, sizeLabel } from '../lib/files.js';
import { line, mix, muted } from './parts.js';
import { tr } from '../lib/i18n.js';

const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
const WAIT_MS = 600;

function Waiting({ item, onDescribe, onRemove }) {
  const [open, setOpen] = useState(false);
  const { file } = item;
  return h('li', { 'data-testid': 'waiting-file', style: { display: 'flex', alignItems: 'center', gap: 10, padding: '6px 4px 6px 12px', borderBottom: line } },
    item.preview ? h('img', { src: item.preview, alt: '', style: { width: 36, height: 36, objectFit: 'cover', borderRadius: 4, flex: 'none' } })
      : h('span', { style: { display: 'flex', width: 36, justifyContent: 'center', flex: 'none' } }, h(FileIcon, { name: file.name, size: 'md' })),
    h('span', { style: { flex: 1, minWidth: 0 } },
      h('div', { style: { ...clip, fontSize: 13, fontWeight: 500 } }, file.name),
      open ? h(Input, { autoFocus: true, value: item.description, maxLength: 1000, placeholder: tr('What it shows, for those who can’t see it'), 'aria-label': tr('Description of {0}', file.name),
        onChange: (e) => onDescribe(item.key, e.target.value), onKeyDown: (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); setOpen(false); } }, onBlur: () => setOpen(false) })
        : h('div', { style: { ...clip, fontSize: 12, color: muted } }, [sizeLabel(file.size), item.description].filter(Boolean).join(' · '))),
    h(ToolbarButton, { icon: 'pencil', label: tr('Describe {0}', file.name), compact: true, onClick: () => setOpen(true) }),
    h(ToolbarButton, { icon: 'x', label: tr('Remove {0}', file.name), compact: true, onClick: () => onRemove(item.key) }));
}

export function WaitingFiles({ items, onDescribe, onRemove }) {
  return items.length ? h('ul', { 'aria-label': tr('Files to send'), style: { listStyle: 'none', margin: 0, padding: 0, maxHeight: '30vh', overflowY: 'auto' } },
    items.map((item) => h(Waiting, { key: item.key, item, onDescribe, onRemove }))) : null;
}

/**
 * The preview of the first link in `text`, once the typing pauses: { preview, dismiss }.
 * `fetch(url)` resolves to the library's composer preview; without it, none is made.
 */
export function useLinkPreview(fetch, text) {
  const link = fetch ? firstLink(text) : null;
  const [read, setRead] = useState({ link: null, preview: null });
  const [dismissed, setDismissed] = useState(null);
  useEffect(() => {
    if (!link || link === read.link) return undefined;
    let on = true;
    const timer = setTimeout(() => fetch(link).then((preview) => { if (on) setRead({ link, preview }); }).catch(() => {}), WAIT_MS);
    return () => { on = false; clearTimeout(timer); };
  }, [link]);
  const found = link && link === read.link && link !== dismissed ? read.preview : null;
  const shows = found?.previewToken && (found.title || found.description || found.imageUrl || found.socialPost);
  return { preview: shows ? found : null, dismiss: () => setDismissed(link) };
}

const holdsFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');

/** Takes files dropped anywhere on it. Without `onFiles`, only a box. */
export function DropZone({ onFiles, style, children, ...rest }) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);                                // entering a child leaves its parent
  const leave = () => { depth.current = 0; setOver(false); };
  const events = onFiles ? {
    onDragEnter: (e) => { if (holdsFiles(e)) { e.preventDefault(); depth.current += 1; setOver(true); } },
    onDragOver: (e) => { if (holdsFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } },
    onDragLeave: (e) => { if (holdsFiles(e)) { depth.current -= 1; if (depth.current <= 0) leave(); } },
    onDrop: (e) => { if (holdsFiles(e)) { e.preventDefault(); leave(); onFiles([...e.dataTransfer.files]); } },
  } : {};
  return h('div', { ...rest, ...events, style: { position: 'relative', ...style } }, children,
    over ? h('div', { 'data-testid': 'drop-here', style: { position: 'absolute', inset: 8, zIndex: 15, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', borderRadius: 8,
      border: '2px dashed var(--color-primary)', background: mix('--color-primary', 10) } },
    h('span', { style: { padding: '8px 14px', borderRadius: 8, background: 'var(--color-background)', color: 'var(--color-primary)', fontWeight: 600, boxShadow: '0 2px 8px rgb(0 0 0 / 0.12)' } }, tr('Drop to attach'))) : null);
}
