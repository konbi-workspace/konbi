// Sound in a Winamp skin (SPEC F30): the konbi player page (draw/winamp.html, Webamp) in a
// frame; the songs are handed to it as bytes. Nothing starts by itself. Leaving the file
// removes the frame, and the sound with it. Where the page can't run or doesn't answer, the
// browser's own player is used.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, Loading } from '@plugin-host/ui';
import { DEFAULT_DRAW_URL, editorOrigin } from '../lib/documents.js';
import { loadSongs, songMessage } from '../lib/playlist.js';

export const PLAYER_WAIT = 10000;                      // ms for the page to say it is there

/** `bytes`: the opened song. `onSimple`: use the browser's player instead. */
export function WinampView({ api, client, path, name, bytes, drawUrl, onSimple }) {
  const t = api.i18n.t;
  const frameRef = useRef(null);
  const [shown, setShown] = useState(false);
  const [closed, setClosed] = useState(false);          // with its own ×
  const [run, setRun] = useState(0);                    // a new frame each time it is opened

  useEffect(() => {
    if (closed) return undefined;
    const stop = new AbortController();
    setShown(false);
    const send = (type, data, song) => {
      const m = songMessage(type, data, song);
      frameRef.current?.contentWindow?.postMessage(m, '*', [m.track.bytes]);
    };
    const waiting = setTimeout(() => onSimple(), PLAYER_WAIT);
    let asked = false;
    const onMessage = (e) => {
      if (!e.source || e.source !== frameRef.current?.contentWindow || e.data?.konbiwinamp !== 1) return;
      if (e.data.type === 'ready' && !asked) {
        asked = true; clearTimeout(waiting);
        send('load', bytes, name);
        loadSongs(client, path, (data, song) => { if (!stop.signal.aborted) send('add', data, song); }, { signal: stop.signal }).catch(() => {});
      } else if (e.data.type === 'shown') setShown(true);
      else if (e.data.type === 'closed') setClosed(true);
      else if (e.data.type === 'failed') onSimple();
    };
    window.addEventListener('message', onMessage);
    return () => { clearTimeout(waiting); stop.abort(); window.removeEventListener('message', onMessage); };
  }, [run, closed]);

  return h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: 12 } },
    !shown && !closed ? h(Loading, { key: 'loading', label: t('editor.loading') }) : null,
    // Webamp's three windows need the room.
    closed ? h('div', { key: 'gap', style: { flex: 1 } })
      : h('iframe', { key: `player-${run}`, ref: frameRef, src: `${editorOrigin(drawUrl, DEFAULT_DRAW_URL)}/winamp.html?r=1`, title: name, 'data-testid': 'drive-winamp',
        style: { flex: 1, alignSelf: 'stretch', width: '100%', minHeight: 360, border: 0 } }),
    h('div', { key: 'buttons', style: { display: 'flex', gap: 8 } },
      closed ? h(Button, { size: 'sm', icon: 'music', onClick: () => { setClosed(false); setRun((n) => n + 1); } }, t('view.openPlayer')) : null,
      h(Button, { size: 'sm', variant: 'secondary', onClick: onSimple }, t('view.simplePlayer'))));
}
