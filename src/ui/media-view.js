// Sound and video in Drive's preview (SPEC F29): the browser's own player on the file's
// bytes, and under a song the folder's other songs. A sound or video starts when its file is
// opened (a browser may refuse: the player's own button is there); choosing a song in that
// list plays it, and so does the end of the one before.

import { createElement as h, useEffect, useMemo, useRef, useState } from 'react';
import { FileIcon } from '@plugin-host/ui';
import { parentPath } from '../lib/paths.js';
import { previewKind } from '../lib/preview.js';
import { openRoute, pagePath, viewPath } from '../lib/routes.js';
import { sortList } from '../lib/sort.js';
import { useSort } from './use-sort.js';

let toPlay = null;                                      // the song chosen to play once it is open

/** `inPane`: beside the list, where another song is selected rather than opened full size. */
export function MediaView({ api, client, path, kind, url, name, inPane = false, onFail }) {
  // The frame can't download by itself (the file's actions can), and offers full screen
  // only where the webmail lets it.
  const controlsList = typeof document !== 'undefined' && document.fullscreenEnabled ? 'nodownload' : 'nodownload nofullscreen';
  const player = { src: url, controls: true, controlsList, preload: 'metadata', autoPlay: true, 'aria-label': name, 'data-testid': `drive-${kind}`, onError: onFail };
  if (kind === 'video') {
    return h('div', { style: { flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000' } },
      h('video', { ...player, playsInline: true, style: { width: '100%', height: '100%', minHeight: 0, objectFit: 'contain' } }));
  }
  return h(SongView, { api, client, path, name, player, inPane });
}

/** The folder's songs, in the order of Drive's list. */
function useSongs(api, client, path) {
  const [entries, setEntries] = useState([]);
  const [sort] = useSort(api);
  useEffect(() => {
    let live = true;
    client.list(parentPath(path)).then((list) => { if (live) setEntries(list); }, () => {});   // the song plays without them
    return () => { live = false; };
  }, [client, path]);
  return useMemo(() => sortList(entries, sort, api.i18n.getLocale?.()).filter((e) => !e.isDir && previewKind(e.name) === 'audio'), [entries, sort]);
}

function SongView({ api, client, path, name, player, inPane }) {
  const songs = useSongs(api, client, path);
  const audio = useRef(null);
  const current = useRef(null);
  useEffect(() => {
    const wanted = toPlay === path;
    toPlay = null;
    // A browser may still refuse: the player's own button is there.
    if (wanted) audio.current?.play()?.catch?.(() => {});
  }, []);
  useEffect(() => { current.current?.scrollIntoView?.({ block: 'nearest' }); }, [songs]);
  const play = (song) => {
    if (song.path === path) { audio.current?.play()?.catch?.(() => {}); return; }
    toPlay = song.path;
    void openRoute(api, (inPane ? pagePath : viewPath)(song.path));
  };
  const next = () => { const song = songs[songs.findIndex((e) => e.path === path) + 1]; if (song) play(song); };

  return h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
    h('div', { style: { flex: songs.length > 1 ? 'none' : 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, padding: 20, textAlign: 'center' } },
      h(FileIcon, { name, size: 'lg' }),
      h('div', { style: { overflowWrap: 'anywhere', maxWidth: 520 } }, name),
      h('audio', { ...player, ref: audio, onEnded: next, style: { width: '100%', maxWidth: 520 } })),
    songs.length > 1 ? h('ul', { 'data-testid': 'drive-songs', 'aria-label': api.i18n.t('view.songs'), style: { flex: 1, minHeight: 0, overflow: 'auto', margin: 0, padding: 4, listStyle: 'none', borderTop: '1px solid var(--color-border)' } },
      songs.map((song) => {
        const on = song.path === path;
        return h('li', { key: song.path, ref: on ? current : null },
          h('button', { type: 'button', 'aria-current': on ? 'true' : undefined, onClick: () => play(song),
            style: { display: 'flex', alignItems: 'center', gap: 8, width: '100%', minHeight: 36, padding: '6px 10px', border: 0, borderRadius: 6, cursor: 'pointer', textAlign: 'start', font: 'inherit', color: 'inherit',
              background: on ? 'color-mix(in srgb, var(--color-primary) 14%, transparent)' : 'transparent', fontWeight: on ? 600 : 400 } },
            h(FileIcon, { name: song.name, size: 'sm' }),
            h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, song.name)));
      })) : null);
}
