// A file open full size (~view/ or ~edit/): the viewer or editor with the file's actions
// and, in the view, the way to the folder's previous and next file. On a phone this is
// where a tap on a file leads (SPEC F19).

import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { sortList } from '../lib/sort.js';
import { useSort } from './use-sort.js';
import { Loading, Text, ToolbarButton } from '@plugin-host/ui';
import { aheadOf, keyIntent, neighbour, onlyPictures, position } from '../lib/browse.js';
import { warmImage } from '../lib/image-urls.js';
import { baseName, parentPath } from '../lib/paths.js';
import { PANE_LIST, paneAction, previewKind } from '../lib/preview.js';
import { editPath, openRoute, pagePath, viewPath } from '../lib/routes.js';
import { EditorView } from './editor-view.js';
import { useFileActions } from './file-actions.js';
import { useTags } from '../lib/tags.js';
import { useWidth } from './file-pane.js';
import { ViewerView } from './viewer-view.js';

const AHEAD_AFTER = 400;                                // ms on a file before the next ones
const AHEAD_PICTURES = 120;                             // on a picture: sooner, a picture is quick to fetch

/** Fetches the files beside `path` in `entries`, once the person stays on it. A picture is also decoded
 *  ahead, so the next one shows at once. `only`: going through pictures (the next two and the one before). */
export function useAhead(client, entries, path, only = null) {
  useEffect(() => {
    if (!path) return undefined;
    const timer = setTimeout(() => {
      for (const e of aheadOf(entries, path, only)) {
        client.read(e).then((bytes) => { if (previewKind(e) === 'image') warmImage(e, bytes); }, () => {});
      }
    }, only ? AHEAD_PICTURES : AHEAD_AFTER);
    return () => clearTimeout(timer);
  }, [client, path, entries, only]);
}

export function FullView({ api, client, connection, path, kind, config, narrow, lead, onChanged, reloadKey }) {
  const t = api.i18n.t;
  const folder = parentPath(path);
  const [listing, setListing] = useState(null);         // {folder, entries}
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let live = true;
    client.list(folder, { locale: api.i18n.getLocale?.() }).then(
      (entries) => { if (live) setListing({ folder, entries }); },
      () => { if (live) setListing({ folder, entries: [] }); },       // the file itself will say what's wrong
    );
    return () => { live = false; };
  }, [client, folder, reloadKey, again]);
  const entries = listing?.folder === folder ? listing.entries : null;
  const [sort] = useSort(api);                          // previous and next as the list has them
  const entry = entries?.find((e) => e.path === path && !e.isDir) ?? null;
  const [ref, width] = useWidth();
  // Without room for the pane, selecting the file would only show buttons: back to the folder.
  const back = () => openRoute(api, pagePath(width && width < PANE_LIST.both ? folder : path));
  // Tags on the file in view (F51); a network folder's is refused by the service.
  const tags = useTags(api, again);
  const actions = useFileActions({
    api, client, connection, allTags: tags, canTag: () => tags.available,
    open: (to, isFolder) => openRoute(api, isFolder ? pagePath(to) : (paneAction({ name: baseName(to) }) === 'edit' ? editPath : viewPath)(to)),
    gone: (to) => openRoute(api, pagePath(to)),
    changed: () => { setAgain((n) => n + 1); onChanged?.(); },
  });
  const ordered = useMemo(() => (entries ? sortList(entries, sort, api.i18n.getLocale?.()) : null), [entries, sort]);
  const only = kind === 'view' && previewKind(path) === 'image' ? onlyPictures : null;   // a picture goes to pictures (F37)
  const beside = (step) => (ordered ? neighbour(ordered, path, step, only) : null);
  const step = (by) => { const to = beside(by); if (to) void openRoute(api, viewPath(to.path)); };
  const keys = useRef({}); keys.current = { step, back, kind };
  useEffect(() => {
    const onKey = (e) => {
      const intent = keyIntent(e);
      if (!intent) return;
      if (intent === 'close') { e.preventDefault(); void keys.current.back(); return; }
      // ↑ and ↓ stay with the file, to scroll it.
      if (keys.current.kind !== 'view' || (intent !== 'left' && intent !== 'right')) return;
      e.preventDefault();
      keys.current.step(intent === 'left' ? -1 : 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useAhead(client, ordered ?? NONE, kind === 'view' ? path : null, only);

  const small = narrow || (width > 0 && width < PANE_LIST.both);
  // A song has its previous and next in the player's bar: none in the top bar.
  const place = kind === 'view' && ordered && previewKind(path) !== 'audio' ? position(ordered, path, only) : null;
  const arrow = (icon, label, by) => h(ToolbarButton, { key: label, icon, label: t(label), compact: true, disabled: !beside(by), onClick: () => step(by) });
  const extra = [
    place && place.of > 1 ? arrow('chevron-left', 'view.previous', -1) : null,
    place && place.of > 1 && !small ? h('span', { key: 'place', 'data-testid': 'view-place', style: { whiteSpace: 'nowrap' } }, h(Text, { size: 'sm', tone: 'muted' }, t('view.pdfFound', { current: place.at, total: place.of }))) : null,
    place && place.of > 1 ? arrow('chevron-right', 'view.next', 1) : null,
    entry ? actions.buttons(entry, true, small) : null,
  ];
  const shared = { key: previewKind(path) === 'audio' ? 'song' : path, api, client, connection, path, drawUrl: config.drawUrl || '', lead: small ? null : lead, onChanged: () => { setAgain((n) => n + 1); onChanged?.(); }, extra, onBack: back };
  return h('div', { ref, style: { height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column' } },
    // The listing first: it says how large the file is. A new document isn't in it.
    entries === null ? h(Loading, { label: t('editor.loading') })
      : kind === 'edit' ? h(EditorView, { ...shared, entry, editorUrl: config.editorUrl || '' })
        : h(ViewerView, { ...shared, entry: entry ?? { path, name: baseName(path) }, actions }));
}

const NONE = [];
