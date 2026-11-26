// konbi draw: Excalidraw for embedding in Drive (bulwark-sftpgo SPEC F13).
// The host owns the file. Protocol (messages { konbidraw: 1, id, type }):
//   host -> editor: init {locale, name}, load {bytes, name}, new {name},
//                   export {format: 'excalidraw'|'png'|'svg'} -> {bytes}, markSaved
//   editor -> host: ready, dirty {dirty}, saveRequest (Ctrl+S)
// Requests are answered with the same id ({ok:true, ...} or {error}).
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Excalidraw, MainMenu, exportToBlob, exportToSvg, loadFromBlob, serializeAsJSON } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';

const KEY = 'konbidraw';
// Sandboxed parent: its origin is "null", so '*' plus a check that it's our parent.
const send = (msg, transfer) => window.parent.postMessage({ [KEY]: 1, ...msg }, '*', transfer || []);
const sceneVersion = (els) => els.reduce((a, e) => a + e.version * 31 + (e.isDeleted ? 1 : 0), 0);
const LANGS = { de: 'de-DE', fr: 'fr-FR', en: 'en' };

function App() {
  const [api, setApi] = useState(null);
  const [lang, setLang] = useState('en');
  const [theme, setTheme] = useState(matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const saved = useRef(0);
  const dirty = useRef(false);
  const loading = useRef(false);

  useEffect(() => {
    if (!api) return undefined;
    const reply = (id, body = {}, transfer) => send({ id, type: 'reply', ok: true, ...body }, transfer);
    const fail = (id, err) => send({ id, type: 'reply', error: String(err?.message || err) });
    const mark = () => { saved.current = sceneVersion(api.getSceneElementsIncludingDeleted()); if (dirty.current) { dirty.current = false; send({ type: 'dirty', dirty: false }); } };
    const onMessage = async (e) => {
      if (e.source !== window.parent) return;
      const m = e.data;
      if (!m || m[KEY] !== 1 || !m.type) return;
      try {
        if (m.type === 'init') {
          setLang(LANGS[String(m.locale || 'en').slice(0, 2)] || 'en');
          if (m.theme === 'dark' || m.theme === 'light') setTheme(m.theme);
          reply(m.id);
        } else if (m.type === 'load') {
          loading.current = true;
          const scene = await loadFromBlob(new Blob([m.bytes], { type: 'application/json' }), null, null);
          api.updateScene({ elements: scene.elements, appState: { ...scene.appState, theme: undefined } });
          api.addFiles(Object.values(scene.files || {}));
          api.history?.clear?.();
          api.scrollToContent(undefined, { fitToContent: true });
          loading.current = false; mark(); reply(m.id);
        } else if (m.type === 'new') {
          loading.current = true; api.resetScene(); loading.current = false; mark(); reply(m.id);
        } else if (m.type === 'export') {
          const elements = api.getSceneElements(); const appState = api.getAppState(); const files = api.getFiles();
          let bytes;
          if (m.format === 'png') bytes = await (await exportToBlob({ elements, appState: { ...appState, exportBackground: true }, files, mimeType: 'image/png' })).arrayBuffer();
          else if (m.format === 'svg') bytes = new TextEncoder().encode((await exportToSvg({ elements, appState: { ...appState, exportBackground: true }, files })).outerHTML).buffer;
          else bytes = new TextEncoder().encode(serializeAsJSON(elements, appState, files, 'local')).buffer;
          reply(m.id, { bytes }, [bytes]);
        } else if (m.type === 'markSaved') { mark(); reply(m.id); }
        else fail(m.id, `unknown request ${m.type}`);
      } catch (err) { loading.current = false; fail(m.id, err); }
    };
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); send({ type: 'saveRequest' }); }
    };
    window.addEventListener('message', onMessage);
    window.addEventListener('keydown', onKey, true);
    send({ type: 'ready', protocol: 1 });
    return () => { window.removeEventListener('message', onMessage); window.removeEventListener('keydown', onKey, true); };
  }, [api]);

  const onChange = (elements) => {
    if (loading.current) return;
    const now = sceneVersion(elements) !== saved.current;
    if (now !== dirty.current) { dirty.current = now; send({ type: 'dirty', dirty: now }); }
  };

  return (
    <Excalidraw
      excalidrawAPI={setApi}
      onChange={onChange}
      langCode={lang}
      theme={theme}
      UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, saveAsImage: true, export: false, toggleTheme: true } }}
    >
      <MainMenu>
        <MainMenu.DefaultItems.ClearCanvas />
        <MainMenu.DefaultItems.SaveAsImage />
        <MainMenu.DefaultItems.ToggleTheme />
        <MainMenu.DefaultItems.ChangeCanvasBackground />
      </MainMenu>
    </Excalidraw>
  );
}

createRoot(document.getElementById('root')).render(<App />);
