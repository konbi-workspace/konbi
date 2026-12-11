// Files and link previews in messages (SPEC 7.1): pictures and videos in place, other
// files as rows. A file is read once it comes near the window.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { FileIcon, Icon, Loading, ProgressBar, ToolbarButton } from '@plugin-host/ui';
import { fitBox, kindOf, sizeLabel } from '../lib/files.js';
import { line, mix, muted, plainButton } from './parts.js';
import { Video } from './video.js';
import { tr } from '../lib/i18n.js';

const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 };
const lines = (n) => ({ display: '-webkit-box', WebkitLineClamp: n, WebkitBoxOrient: 'vertical', overflow: 'hidden' });
const frame = (box) => ({ width: box.width, maxWidth: '100%', aspectRatio: `${box.width} / ${box.height}`, borderRadius: 8, border: line, overflow: 'hidden', boxSizing: 'border-box', background: mix('--color-muted', 60) });
const covering = { display: 'block', width: '100%', height: '100%', objectFit: 'cover' };

/** True once the element has come near the window. */
function useSeen(ref) {
  const [seen, setSeen] = useState(() => !window.IntersectionObserver);
  useEffect(() => {
    if (seen || !ref.current) return undefined;
    const observer = new window.IntersectionObserver((found) => { if (found.some((e) => e.isIntersecting)) setSeen(true); }, { rootMargin: '300px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen]);
  return seen;
}

/** Which of a file's addresses a picture of it comes from. */
function source(file, which) {
  if (which === 'poster') {
    const poster = file.videoProcessing?.thumbnailAssetUrl;
    if (poster) return { address: poster.url, field: 'videoThumbnailAssetUrl' };
  }
  if (which !== 'original' && file.thumbnailAssetUrl) return { address: file.thumbnailAssetUrl.url, field: 'thumbnailAssetUrl' };
  if (which === 'poster' || !file.assetUrl) return null;
  return { address: file.assetUrl.url, field: 'assetUrl', type: file.contentType };
}

/** An address the frame can show: { src, failed }. `which`: thumbnail, poster, original. */
export function useAsset(services, roomId, file, which, enabled = true) {
  const [state, setState] = useState({ src: null, failed: false });
  const from = source(file, which);
  useEffect(() => {
    if (!enabled || !from) return undefined;
    let live = true;
    const held = services.assets.hold(`${file.id}:${which}`, from.address, from.type, () => services.freshUrl(roomId, file.id, from.field));
    held.promise.then((src) => { if (live) setState({ src, failed: false }); }, () => { if (live) setState({ src: null, failed: true }); });
    return () => { live = false; held.release(); setState({ src: null, failed: false }); };
  }, [file.id, which, enabled, !!from]);
  return state;
}

function Caption({ text, width }) {
  return text ? h('div', { style: { maxWidth: width, fontSize: 12, color: muted, marginTop: 2, overflowWrap: 'anywhere' } }, text) : null;
}

function Picture({ file, services, roomId, onOpen }) {
  const ref = useRef(null);
  // A moving picture's small version stands still.
  const { src, failed } = useAsset(services, roomId, file, file.contentType === 'image/gif' ? 'original' : 'thumbnail', useSeen(ref));
  const box = fitBox(file.width, file.height);
  return h('figure', { 'data-file': file.filename, style: { margin: 0, maxWidth: '100%' } },
    h('button', { ref, type: 'button', onClick: () => onOpen(file), 'aria-label': tr('Open {0}', file.description || file.filename), style: { ...plainButton, ...frame(box), display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'zoom-in' } },
      src ? h('img', { src, alt: file.description || file.filename, style: covering })
        : h('span', { title: failed ? tr('The picture couldn’t be read') : file.filename, style: { display: 'flex', color: muted } }, h(Icon, { name: failed ? 'photo-off' : 'photo' }))),
    h(Caption, { text: file.description, width: box.width }));
}

function Moving({ file, services, roomId, onDownload }) {
  const ref = useRef(null);
  const [playing, setPlaying] = useState(false);
  const status = file.videoProcessing?.status;
  const preparing = status === 'PENDING' || status === 'PROCESSING';
  const { src } = useAsset(services, roomId, file, 'poster', useSeen(ref) && !playing && !preparing);
  const box = fitBox(file.videoProcessing?.width || file.width, file.videoProcessing?.height || file.height);
  const middle = { display: 'flex', alignItems: 'center', justifyContent: 'center' };
  return h('figure', { ref, 'data-file': file.filename, style: { margin: 0, maxWidth: '100%' } },
    preparing ? h('div', { role: 'status', style: { ...frame(box), ...middle } }, h(Loading, { label: tr('Preparing the video') }))
      : playing ? h(Video, { file, services, roomId, onDownload, style: frame(box) })
        : h('button', { type: 'button', onClick: () => setPlaying(true), 'aria-label': tr('Play {0}', file.description || file.filename), style: { ...plainButton, ...frame(box), ...middle, position: 'relative' } },
          src ? h('img', { src, alt: '', style: covering }) : null,
          h('span', { style: { position: 'absolute', width: 48, height: 48, borderRadius: 24, background: 'rgb(0 0 0 / 0.6)', color: '#fff', ...middle } }, h(Icon, { name: 'player-play' }))),
    h(Caption, { text: file.description || file.filename, width: box.width }));
}

// A row takes a line of its own, below any pictures.
function Row({ file, size, actions, children, refer }) {
  return h('div', { ref: refer, 'data-file': file.filename, style: { width: '100%', minWidth: 0 } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, maxWidth: 360, boxSizing: 'border-box', padding: '8px 6px 8px 12px', border: line, borderRadius: 8 } },
      h(FileIcon, { name: file.filename, size: 'md' }),
      h('span', { style: { flex: 1, minWidth: 0 } },
        h('div', { title: file.filename, style: { ...clip, fontWeight: 500 } }, file.filename),
        h('div', { style: { ...clip, fontSize: 12, color: muted, minHeight: 18 } }, [size, file.description].filter(Boolean).join(' · '))),
      actions),
    children);
}

function Document({ file, services, roomId, actions }) {
  const ref = useRef(null);
  const seen = useSeen(ref);
  const [size, setSize] = useState(null);
  const [playing, setPlaying] = useState(false);
  const sound = kindOf(file) === 'audio';
  const { src } = useAsset(services, roomId, file, 'original', sound && playing);
  useEffect(() => {
    let live = true;
    if (seen) services.attachments.getMetadata(roomId, file.id).then((m) => { if (live) setSize(m.size); }).catch(() => {});
    return () => { live = false; };
  }, [seen, file.id]);
  const buttons = [sound && !playing ? { icon: 'player-play', label: tr('Play {0}', file.filename), onClick: () => setPlaying(true) } : null, ...actions].filter(Boolean);
  return h(Row, { refer: ref, file, size: size == null ? '' : sizeLabel(size), actions: buttons.map((a) => h(ToolbarButton, { key: a.label, icon: a.icon, label: a.label, compact: true, onClick: a.onClick })) },
    sound && playing && src ? h('audio', { controls: true, autoPlay: true, src, style: { width: '100%', maxWidth: 360, marginTop: 4 } }) : null);
}

const shelf = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-start', marginTop: 4 };

/**
 * A message's files. `onView(file)` opens a picture; `actions(file)` gives the buttons of
 * a file shown as a row; `onDownload(file)`.
 */
export function Attachments({ files, services, roomId, onView, actions, onDownload }) {
  return h('div', { style: shelf }, files.map((file) => {
    const kind = kindOf(file);
    const props = { key: file.id, file, services, roomId };
    if (kind === 'image') return h(Picture, { ...props, onOpen: onView });
    if (kind === 'video') return h(Moving, { ...props, onDownload: () => onDownload(file) });
    return h(Document, { ...props, actions: actions(file) });
  }));
}

/** The files of a message on its way, with how far they are. */
export function Sending({ files, progress, failed }) {
  return h('div', { style: shelf },
    files.map((file) => h(Row, { key: file.id, file, size: sizeLabel(file.size) })),
    failed ? null : h('div', { style: { width: '100%', maxWidth: 360 } }, h(ProgressBar, { value: progress ?? 0, label: tr('Sending the files') })));
}

/** An address of Chat's own for a preview's picture, as one the frame can show. */
function useChatImage(services, address) {
  const [src, setSrc] = useState(null);
  const ours = address ? services.assets.here(address) : null;
  useEffect(() => {
    if (!ours) return undefined;
    let live = true;
    // The signature changes, the picture doesn't.
    const held = services.assets.hold(`preview:${new URL(ours).pathname}`, ours);
    held.promise.then((url) => { if (live) setSrc(url); }, () => {});
    return () => { live = false; held.release(); setSrc(null); };
  }, [ours]);
  return src;
}

/** What the writer's link leads to. `onRemove` for who may take it off the message. */
export function LinkCard({ preview, services, openLink, onRemove, flush }) {
  const social = preview.socialPost;
  const src = useChatImage(services, preview.imageUrl);
  const title = preview.title || (social?.author ? `${social.author.displayName} (@${social.author.handle})` : preview.url);
  const text = social ? (social.contentWarning || social.text) : preview.description;
  return h('div', { 'data-testid': 'link-card', style: { display: 'flex', gap: 12, alignItems: 'flex-start', maxWidth: flush ? 'none' : 480, marginTop: flush ? 0 : 6, paddingInlineStart: 10, borderInlineStart: '3px solid var(--color-border)' } },
    h('div', { style: { flex: 1, minWidth: 0 } },
      preview.siteName ? h('div', { style: { ...clip, fontSize: 12, color: muted } }, preview.siteName) : null,
      openLink ? h('button', { type: 'button', onClick: () => openLink(preview.url), style: { ...plainButton, ...lines(2), fontWeight: 600, color: 'var(--color-primary)', overflowWrap: 'anywhere' } }, title)
        : h('div', { style: { ...lines(2), fontWeight: 600, overflowWrap: 'anywhere' } }, title),
      text ? h('div', { style: { ...lines(social ? 6 : 3), fontSize: 13, color: muted, overflowWrap: 'anywhere' } }, text) : null),
    src ? h('img', { src, alt: '', style: { width: 80, height: 60, objectFit: 'cover', borderRadius: 6, flex: 'none' } }) : null,
    onRemove ? h(ToolbarButton, { icon: 'x', label: tr('Remove preview'), compact: true, onClick: onRemove }) : null);
}
