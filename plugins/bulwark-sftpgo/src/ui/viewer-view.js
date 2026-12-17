// A file previewed in place inside Drive (/apps/drive/files/~view/<path>):
// text (code-editor.js, saved back to SFTPGo), pictures (image-view.js), sound and
// video (media-view.js), PDFs (pdf-reader.js);
// any other file shows its details (file-info.js). Nothing goes through SFTPGo's own web
// pages.

import { ShellBar } from '../lib/shell-header.js';
import { songLine, SongTicker } from './song-bar.js';
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Loading, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { DOWNLOAD_LIMIT } from '../lib/client.js';
import { SftpgoError, errorText } from '../lib/errors.js';
import { askToLeave, holdUnsaved } from '../lib/leave.js';
import { baseName, parentPath } from '../lib/paths.js';
import { planUpload } from '../lib/save.js';
import { signError, signPdf, signedName } from '../lib/sign.js';
import { formatSize } from '../lib/format.js';
import { CodeEditor, find } from './code-editor.js';
import { FileInfo } from './file-info.js';
import { useImageViewer } from './image-view.js';
import { MediaView } from './media-view.js';
import { PhotoRetouch } from './photo-retouch.js';
import { ImageMenu } from './image-menu.js';
import { useNarrow } from './use-narrow.js';
import { canTurnInEditor, isToolImage } from '../lib/images.js';
import { onRetouchAsked, takeRetouch } from '../lib/retouch-request.js';
import { canEditPhoto } from '../../shared/photo-editor/src/photo.js';
import { TEXT_EDIT_LIMIT, TEXT_VIEW_LIMIT, decodeText, imageType, looksBinary, mediaType, previewKind, tooBig } from '../lib/preview.js';
import { imageKey, imageUrl, peekImageUrl } from '../lib/image-urls.js';
import { keepSong, peekSong } from '../lib/song-urls.js';
import { openRoute, pagePath, viewPath } from '../lib/routes.js';
import { usePdfReader } from './pdf-reader.js';

// `entry`: the file as listed. `head(state, buttons)`: in the reading pane, whose bar shows
// the name and the way out and takes these; `extra` and `onBack`: the full view's. A
// picture's or PDF's controls go on a second bar. `actions`: for the details (FileInfo).
export function ViewerView({ api, client, connection, path, entry, actions = null, drawUrl, lead = null, onChanged, head = null, extra = null, onBack }) {
  const t = api.i18n.t;
  const name = baseName(path);
  const kind = previewKind(name);
  const size = entry?.size ?? 0;
  const none = size > DOWNLOAD_LIMIT ? t('view.huge') : !kind ? t('view.unsupported') : tooBig(kind, size) ? t('view.tooBig') : '';
  const [state, setState] = useState({ status: 'loading' }); // loading | ready | error
  const [text, setText] = useState('');
  const [saved, setSaved] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [url, setUrl] = useState(null);
  const [fetched, setFetched] = useState(0);           // of a large file, in percent
  const bytesRef = useRef(null);
  const editorRef = useRef(null);                      // the text editor, for Find
  const [song, setSong] = useState(null);              // {path, url, bytes}: what the player has (F39)
  const dirty = kind === 'text' && text !== saved;
  const [unplayable, setUnplayable] = useState(false); // the browser can't play this file
  const media = kind === 'audio' || kind === 'video';
  const narrow = useNarrow('(max-width: 639px)');
  const [retouching, setRetouching] = useState(null);  // the photo editor is open: {tool}
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const bytesOf = useRef(null);                        // whose bytes those are: a warm picture shows before its own
  // "Retouch" asked from the list (F54): once the picture's bytes are here.
  const [asked, setAsked] = useState(0);
  useEffect(() => onRetouchAsked(() => setAsked((n) => n + 1)), []);

  useEffect(() => {
    let live = true, objectUrl = null;
    // A picture already warmed shows at once (F37): its address is there before its bytes are asked for.
    const warm = kind === 'image' && !none ? peekImageUrl(imageKey({ path, size, modified: entry?.modified })) : null;
    const ready = kind === 'audio' && !none ? peekSong(imageKey({ path, size, modified: entry?.modified })) : null;
    if (ready) { setSong(ready); setState({ status: 'ready' }); setError(null); setUnplayable(false); return undefined; }
    setState(warm ? { status: 'ready' } : { status: 'loading' }); setError(null); setUrl(warm); setFetched(0); setUnplayable(false); setRetouching(null);
    if (none) return undefined;
    const stop = new AbortController();
    (async () => {
      try {
        const file = { path, name, size, modified: entry?.modified };
        const progress = (done, total) => { if (live && done < total) setFetched(Math.round((done / total) * 100)); };
        // Text is saved back: always the file as it is now. The rest may come from memory.
        const bytes = kind === 'text' ? await client.download(file, { signal: stop.signal, limit: TEXT_VIEW_LIMIT }) : await client.read(file, { signal: stop.signal, onProgress: progress });
        if (!live) return;
        if (kind === 'text') {
          if (looksBinary(bytes)) throw new Error(t('view.binary'));
          const s = decodeText(bytes);
          setText(s); setSaved(s);
          setState({ status: 'ready', readOnly: bytes.byteLength > TEXT_EDIT_LIMIT });
        } else if (kind === 'audio') {
          setSong(keepSong(imageKey(file), file, bytes)); setState({ status: 'ready' });
        } else if (kind === 'image' || media) {
          bytesRef.current = bytes; bytesOf.current = path;                // a song's cover and the editor read from them
          if (kind === 'image') setUrl(imageUrl(imageKey(file), bytes, imageType(name)));   // kept for a few pictures, not revoked here
          else { objectUrl = URL.createObjectURL(new Blob([bytes], { type: mediaType(name) })); setUrl(objectUrl); }
          setState({ status: 'ready' });
        } else if (kind === 'pdf') {
          bytesRef.current = bytes; setState({ status: 'ready' });
        } else {
          throw new Error(t('view.unsupported'));
        }
      } catch (err) {
        if (live) setState({ status: 'error', error: err });
      }
    })();
    return () => { live = false; stop.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [path]);

  const save = async () => {
    setSaving(true);
    try {
      const body = new TextEncoder().encode(text);
      await client.upload(path, body);
      setSaved(text); setError(null);
      api.toast.success(t('view.saved', { name }));
      onChanged?.();
    } catch (err) { connection.report?.(err); setError(err); }
    finally { setSaving(false); }
  };
  const saveRef = useRef(save); saveRef.current = save;
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && dirtyRef.current) { e.preventDefault(); void saveRef.current(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => holdUnsaved({ dirty: () => dirtyRef.current, ask: () => askToLeave(api, name) }), [path]);
  const close = onBack ?? (() => openRoute(api, pagePath(path)));
  useEffect(() => {
    if (kind === 'image' && state.status === 'ready' && bytesOf.current === path) { const wanted = takeRetouch(path); if (wanted) setRetouching(wanted); }
  }, [path, state, asked]);

  // Sign (F45): the signed copy goes beside the PDF, which is never written over; then on to it.
  const sign = async (signature, spot) => {
    try {
      const out = await signPdf(bytesRef.current, signature, spot);
      const dest = await planUpload(client, parentPath(path), signedName(name, t('sign.word')));
      await client.upload(dest, out);
      api.toast.success(t('sign.done', { name: baseName(dest) }));
      onChanged?.();
      void openRoute(api, (head ? pagePath : viewPath)(dest));
      return true;
    } catch (err) {
      if (err instanceof SftpgoError) { connection.report?.(err); api.toast.error(errorText(t, err)); }
      else api.toast.error(t(signError(err?.reason)));
      return false;
    }
  };
  const pdf = usePdfReader({ api, active: kind === 'pdf' && state.status === 'ready', bytesRef, name, drawUrl, path, onSign: sign,
    onShrink: actions ? () => { if (!actions.unsaved()) void actions.shrink(entry ?? { path, name }); } : null,
    onExtract: actions ? () => { if (!actions.unsaved()) void actions.extractPdf(entry ?? { path, name, size }, drawUrl); } : null,
    onRotate: actions ? () => { if (!actions.unsaved()) void actions.rotatePdf(entry ?? { path, name, size }, drawUrl); } : null });
  const image = useImageViewer({ api, url: kind === 'image' ? url : null, name });
  const editing = !!retouching && kind === 'image' && state.status === 'ready';
  // The Image button (F54), also for a picture too large to show.
  const turnable = !!image.controls && canTurnInEditor({ name, size });
  const imageMenu = kind === 'image' && actions && isToolImage({ name })
    ? h(ImageMenu, { api, compact: narrow, busy: actions.busy === 'image', disabled: !!actions.busy,
      retouch: canEditPhoto(name), onEdit: turnable ? (tool) => setRetouching({ tool }) : null,
      onTool: (tool) => { if (!actions.unsaved()) void actions.imageTools(entry ?? { path, name, size }, tool); } })
    : null;
  const controls = editing ? null : pdf.controls ?? (imageMenu
    ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 2 } }, image.controls, imageMenu)
    : image.controls);
  // The copy is saved: on to it, where the original was shown.
  const retouched = (dest) => { setRetouching(null); onChanged?.(); void openRoute(api, (head ? pagePath : viewPath)(dest)); };
  const editable = kind === 'text' && state.status === 'ready' && !state.readOnly;
  const status = saving ? t('editor.saving') : dirty ? t('editor.unsaved') : state.readOnly ? t('view.readOnly') : '';
  const saveButton = kind === 'text' && state.status === 'ready'
    ? [h(ToolbarButton, { key: 'find', icon: 'search', label: t('code.find'), compact: true, onClick: () => find(editorRef.current) }),
      editable ? h(ToolbarButton, { key: 'save', icon: 'device-floppy', label: t('editor.save'), compact: !!head, busy: saving, disabled: !dirty || saving, onClick: () => void save() }) : null]
    : null;
  // While the next song is on its way, the player stays, with the one before.
  const playing = kind === 'audio' ? (song?.path === path ? song : peekSong(imageKey({ path, size, modified: entry?.modified })) ?? song) : null;
  const ticker = playing && !unplayable ? h(SongTicker, { path: playing.path, name: baseName(playing.path), bytes: playing.bytes }) : null;
  let body;
  if (none) body = h(FileInfo, { api, client, entry: entry ?? { path, name }, note: none, actions });
  else if (playing && !unplayable && state.status !== 'error') body = h(MediaView, { key: 'song', api, client, path: playing.path, kind, url: playing.url, name: baseName(playing.path), bytes: playing.bytes, inPane: !!head, onFail: () => setUnplayable(true), onChanged });
  else if (state.status === 'loading') body = h(Loading, { label: fetched ? t('view.loading', { percent: fetched, size: formatSize(size, api.i18n.getLocale?.()) }) : t('editor.loading') });
  else if (state.status === 'error') body = h('div', { style: { padding: 16 } }, h(Alert, { tone: 'error' },
    state.error instanceof SftpgoError ? errorText(t, state.error) : state.error.message || String(state.error)));
  else if (editing) body = h(PhotoRetouch, { api, client, connection, path, name, bytes: bytesRef.current, tool: retouching.tool, onSaved: retouched, onClose: () => setRetouching(null) });
  else if (kind === 'image') body = image.body;
  else if (media && unplayable) body = h(FileInfo, { api, client, entry: entry ?? { path, name }, note: t('view.cantPlay'), actions });
  else if (media) body = url && kind === 'video' ? h(MediaView, { key: url, api, client, path, kind, url, name, inPane: !!head, onFail: () => setUnplayable(true) }) : null;
  else if (kind === 'pdf') body = pdf.body;
  else body = h(CodeEditor, { key: path, api, name, value: text, onChange: setText, readOnly: !editable, onView: (view) => { editorRef.current = view; } });

  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 } },
    head
      ? h('div', { style: { flex: 'none' } }, head(status, saveButton, ticker))
      // On a phone the webmail's header is this bar (lib/shell-header.js).
      : h(ShellBar, { title: playing && !unplayable ? songLine(baseName(playing.path), playing.bytes) : name, scroll: true, note: status, lead: 'back', onBack: close, actions: [saveButton, extra], bar: Toolbar },
        lead,
        h(ToolbarButton, { icon: 'arrow-left', label: t('editor.close'), compact: true, onClick: () => void close() }),
        ticker ?? h('div', { style: { flex: '0 1 auto', minWidth: 40, overflow: 'hidden', whiteSpace: 'nowrap' } }, h(Text, { weight: 'medium', truncate: true }, name)),
        status ? h(Text, { tone: 'muted', size: 'sm' }, status) : null,
        ticker ? null : h(ToolbarSpacer, null),
        saveButton,
        extra),
    controls ? h(Toolbar, null, h(ToolbarSpacer, null), controls) : null,
    pdf.bar,
    error ? h(Alert, { tone: 'error' }, error instanceof SftpgoError ? errorText(t, error) : t('editor.error', { message: error.message || String(error) })) : null,
    h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column' } }, body));
}
