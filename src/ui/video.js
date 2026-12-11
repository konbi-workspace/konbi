// A video's player (SPEC 6.2): the server's streaming version through the proxy, or the
// file as sent when there is none.
import { createElement as h, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js/light';
import { LinkButton, Loading } from '@plugin-host/ui';
import { proxyLoader } from '../lib/hls-loader.js';
import { tr } from '../lib/i18n.js';

/** `onDownload` is offered when the video can't be played here. */
export function Video({ file, services, roomId, style, onDownload }) {
  const element = useRef(null);
  const playlist = file.videoProcessing?.hlsMasterPlaylistUrl?.url;
  const [way, setWay] = useState(() => (playlist && Hls.isSupported() ? 'stream' : 'file'));
  const [state, setState] = useState('loading');          // loading | playing | failed

  useEffect(() => {
    const video = element.current;
    if (!video) return undefined;
    let live = true;
    if (way === 'stream') {
      const { assets } = services;
      // No worker: the upload rules leave no room for the library's way of making one.
      const hls = new Hls({ loader: proxyLoader(assets.bytes), enableWorker: false, maxBufferLength: 30, backBufferLength: 30 });
      let renewed = false;
      const load = (address) => hls.loadSource(assets.here(address) ?? '');
      hls.on(Hls.Events.MANIFEST_PARSED, () => { setState('playing'); video.play()?.catch(() => {}); });
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data.fatal || !live) return;
        // The signed address may have run out: once with a new one, then the file as sent.
        if (!renewed && data.response?.code >= 400) {
          renewed = true;
          services.freshUrl(roomId, file.id, 'hlsMasterPlaylistUrl').then((next) => { if (live) { if (next) load(next); else setWay('file'); } }).catch(() => { if (live) setWay('file'); });
        } else setWay('file');
      });
      load(playlist);
      hls.attachMedia(video);
      return () => { live = false; hls.destroy(); };
    }
    const address = file.assetUrl?.url;
    if (!address || file.videoProcessing?.sourceAvailable === false) { setState('failed'); return undefined; }
    setState('loading');
    const held = services.assets.hold(`${file.id}:original`, address, file.contentType, () => services.freshUrl(roomId, file.id, 'assetUrl'));
    const broken = () => { if (live) setState('failed'); };
    video.addEventListener('error', broken);
    held.promise.then((url) => { if (live) { video.src = url; setState('playing'); video.play()?.catch(() => {}); } }, broken);
    return () => { live = false; video.removeEventListener('error', broken); video.removeAttribute('src'); held.release(); };
  }, [way, file.id]);

  return h('div', { 'data-testid': 'player', 'data-way': way, 'data-state': state, style: { position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000', borderRadius: 8, overflow: 'hidden', ...style } },
    h('video', { ref: element, controls: true, playsInline: true, 'aria-label': file.description || file.filename, style: { width: '100%', height: '100%', display: state === 'failed' ? 'none' : 'block' } }),
    state === 'loading' ? h('div', { style: { position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', color: '#fff' } }, h(Loading, { label: tr('Loading the video') })) : null,
    state === 'failed' ? h('div', { role: 'alert', style: { padding: 16, textAlign: 'center', fontSize: 13, color: '#fff' } }, tr('This video can’t be played here. '),
      onDownload ? h(LinkButton, { icon: 'download', onClick: onDownload }, tr('Download it')) : null) : null);
}
