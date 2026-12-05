// konbi player, embedded by Drive for sound: Webamp (MIT), Winamp 2 redrawn for the browser.
// It lives here, not in the plugin: Bulwark's check refuses code like Webamp's in a plugin.
// Protocol (postMessage, '*' + source check, as for the PDF viewer): {konbiwinamp:1, type, ...}
//   player -> Drive: ready              the page can take songs
//                    shown              the player is on screen
//                    closed             closed with its own buttons
//                    failed             it can't run here
//   Drive -> player: load {track: {name, bytes: ArrayBuffer, mime}}
//                    add {track}        one more for the playlist
// The songs never leave the browser; nothing starts by itself. The Winamp name, interface and
// default skin are not covered by Webamp's licence.
import Webamp from 'webamp';

const parentWin = window.parent;
const send = (type) => parentWin.postMessage({ konbiwinamp: 1, type }, '*');
const message = document.getElementById('msg');
let player = null, shown = null;
const waiting = [];

function track(t) {
  if (!t || typeof t.name !== 'string' || !(t.bytes instanceof ArrayBuffer)) return null;
  return { blob: new Blob([t.bytes], { type: String(t.mime || '') }), defaultName: t.name };
}

async function start(first) {
  if (!Webamp.browserIsSupported()) throw new Error('unsupported');
  player = new Webamp({ initialTracks: [first] });
  player.onClose(() => send('closed'));
  player.onMinimize(() => send('closed'));
  await player.renderInto(document.getElementById('room'));
  message.hidden = true;
  send('shown');
}

const failed = () => { message.textContent = "The player can't run here."; send('failed'); };

window.addEventListener('message', (e) => {
  if (e.source !== parentWin || !e.data || e.data.konbiwinamp !== 1) return;
  const t = track(e.data.track);
  if (!t) return;
  if (e.data.type === 'load' && !shown) {
    shown = start(t).then(() => { for (const more of waiting.splice(0)) player.appendTracks([more]); }).catch(failed);
  } else if (e.data.type === 'add') {
    if (message.hidden) player.appendTracks([t]); else waiting.push(t);
  }
});
send('ready');
