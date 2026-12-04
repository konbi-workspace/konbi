// The PDF reader in Drive's preview: the pages come from the konbi viewer in a frame
// (text can be selected and copied, links followed); the controls are Drive's own, in the
// preview's toolbar, with a search bar under it.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Input, Text, Toolbar, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { DEFAULT_DRAW_URL, editorOrigin } from '../lib/documents.js';
import { PDF_START, foundText, pdfLink, pdfState, typedPage } from '../lib/pdf-view.js';

const TYPING = 250;                                    // ms without a key before searching

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const f = () => setNarrow(window.innerWidth < 640);
    f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f);
  }, []);
  return narrow;
}

/** {controls, bar, body}: the parts the preview puts in its toolbar, under it and below. All
 * empty until `active` (the file is a PDF and its bytes are here). */
export function usePdfReader({ api, active, bytesRef, name, drawUrl }) {
  const t = api.i18n.t;
  const frameRef = useRef(null);
  const [state, setState] = useState(PDF_START);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [asked, setAsked] = useState(0);                // each request puts the cursor in the search box
  const barRef = useRef(null);
  const narrow = useNarrow();
  const post = (m, transfer) => frameRef.current?.contentWindow?.postMessage({ konbipdf: 1, ...m }, '*', transfer || []);

  const openSearch = () => { setSearching(true); setAsked((n) => n + 1); };
  const closeSearch = () => { setSearching(false); setQuery(''); setState((s) => ({ ...s, found: null })); post({ type: 'findclose' }); };
  const actions = useRef({}); actions.current = { openSearch, closeSearch, searching };
  useEffect(() => {
    if (!asked) return;
    frameRef.current?.blur(); window.focus();           // out of the pages' frame
    const input = barRef.current?.querySelector('input'); input?.focus(); input?.select();
  }, [asked]);

  const follow = async (url) => {
    const link = pdfLink(url);
    if (!link) return;
    try {
      if (link.web) await api.ui.openExternalUrl(link.web);
      else await api.compose.open({ to: [link.mail] });
    } catch (err) { api.toast.error(err?.message || String(err)); }
  };

  useEffect(() => {
    if (!active) return undefined;
    const onMessage = (e) => {
      if (!e.source || e.source !== frameRef.current?.contentWindow) return;
      const m = e.data;
      if (!m || m.konbipdf !== 1) return;
      if (m.type === 'ready' && bytesRef.current) {
        const b = bytesRef.current;
        const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
        const style = getComputedStyle(document.documentElement);
        post({ type: 'load', id: 1, bytes: buf, background: style.getPropertyValue('--color-muted').trim(), color: style.getPropertyValue('--color-muted-foreground').trim() }, [buf]);
      } else if (m.type === 'link') void follow(m.url);
      else if (m.type === 'key') { if (m.key === 'find') actions.current.openSearch(); else if (actions.current.searching) actions.current.closeSearch(); }
      else setState((s) => pdfState(s, m));
    };
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); actions.current.openSearch(); }
    };
    window.addEventListener('message', onMessage);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('message', onMessage); window.removeEventListener('keydown', onKey); };
  }, [active]);

  // Search as the words are typed.
  useEffect(() => {
    if (!searching) return undefined;
    const timer = setTimeout(() => post({ type: 'find', query }), TYPING);
    return () => clearTimeout(timer);
  }, [query, searching]);

  if (!active) return { controls: null, bar: null, body: null };
  const zoom = (to) => post({ type: 'zoom', to });
  const again = (back) => { if (query.trim()) post({ type: 'find', query, again: true, back }); };
  const onSearchKey = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); again(e.shiftKey); }
    else if (e.key === 'Escape') { e.preventDefault(); closeSearch(); }
  };
  const button = (icon, key, onClick, more) => h(ToolbarButton, { icon, label: t(key), compact: true, onClick, ...more });
  const controls = state.ready ? h('div', { 'data-testid': 'pdf-controls', style: { display: 'flex', alignItems: 'center', gap: 2, flex: 'none' } },
    h(PageNumber, { t, page: state.page, pages: state.pages, onGo: (page) => post({ type: 'page', page }) }),
    button('zoom-out', 'view.pdfZoomOut', () => zoom('out')),
    narrow ? null : h('span', { 'data-testid': 'pdf-percent', style: { minWidth: 44, textAlign: 'center' } }, h(Text, { size: 'sm', tone: 'muted' }, `${state.percent}%`)),
    button('zoom-in', 'view.pdfZoomIn', () => zoom('in')),
    narrow ? null : button('arrow-autofit-width', 'view.pdfFitWidth', () => zoom('page-width'), { active: state.fit === 'page-width' }),
    narrow ? null : button('arrow-autofit-height', 'view.pdfFitPage', () => zoom('page-fit'), { active: state.fit === 'page-fit' }),
    button('search', 'view.pdfSearch', () => (searching ? closeSearch() : openSearch()), { active: searching })) : null;
  const bar = searching ? h('div', { ref: barRef, onKeyDown: onSearchKey, 'data-testid': 'pdf-search', style: { flex: 'none' } }, h(Toolbar, null,
    h('div', { style: { flex: '0 1 320px', minWidth: 0 } }, h(Input, { type: 'search', value: query, onChange: (e) => setQuery(e.target.value), placeholder: t('view.pdfSearch'), 'aria-label': t('view.pdfSearch') })),
    h('span', { role: 'status', 'data-testid': 'pdf-found', style: { whiteSpace: 'nowrap', padding: '0 6px' } }, h(Text, { size: 'sm', tone: 'muted' }, foundText(t, query, state.found))),
    button('chevron-up', 'view.pdfPrevious', () => again(true), { disabled: !state.found?.total }),
    button('chevron-down', 'view.pdfNext', () => again(false), { disabled: !state.found?.total }),
    h(ToolbarSpacer, null),
    button('x', 'view.pdfCloseSearch', closeSearch))) : null;
  const origin = editorOrigin(drawUrl, DEFAULT_DRAW_URL);
  const body = h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
    state.failed ? h(Alert, { tone: 'warning' }, t(state.failed)) : null,
    h('iframe', { ref: frameRef, src: `${origin}/pdf.html?r=2`, title: t('view.pdfTitle', { name }), 'data-testid': 'drive-pdf',
      style: { flex: 1, width: '100%', border: 0, minHeight: 0 } }));
  return { controls, bar, body };
}

/** "[3] of 12": the page in front, or the one to go to. */
function PageNumber({ t, page, pages, onGo }) {
  const [typed, setTyped] = useState(null);             // null: shows the page in front
  const go = () => { const to = typedPage(typed, pages); setTyped(null); if (to) onGo(to); };
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, paddingInlineEnd: 6 } },
    h(Input, { value: typed ?? String(page), inputMode: 'numeric', 'aria-label': t('view.pdfPage'), 'data-testid': 'pdf-page', onChange: (e) => setTyped(e.target.value), onFocus: (e) => e.target.select(),
      onBlur: go, onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }, style: { width: 52, height: 32, textAlign: 'center', padding: '0 4px' } }),
    h('span', { 'data-testid': 'pdf-pages', style: { whiteSpace: 'nowrap' } }, h(Text, { size: 'sm', tone: 'muted' }, t('view.pdfOf', { count: pages }))));
}
