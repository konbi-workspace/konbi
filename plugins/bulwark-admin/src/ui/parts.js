// Pieces shared by the views.
import { createElement as h, useCallback, useEffect, useState } from 'react';
import { Alert, Loading, Text } from '@plugin-host/ui';
import { errorText } from '../lib/service.js';

export function Header({ title, children }) {
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 56, padding: '8px 16px', boxSizing: 'border-box', borderBottom: '1px solid var(--color-border)', flex: 'none', flexWrap: 'wrap' } },
    h('h1', { style: { font: 'inherit', fontWeight: 600, fontSize: 16, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '60%' } }, title),
    h('div', { style: { flex: 1 } }),
    children);
}

export const Section = ({ title, children }) => h('section', { style: { padding: '14px 16px 4px' } },
  title ? h('div', { style: { fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.03em', color: 'var(--color-muted-foreground)', marginBottom: 8 } }, title) : null,
  children);

export const Note = ({ children }) => h('div', { style: { padding: '10px 16px' } }, h(Text, { tone: 'muted' }, children));

/** Loads something from the service: {data, error, reload}; `load` is called again by reload(). */
export function useLoad(load, deps = []) {
  const [state, setState] = useState({ data: null, error: null, busy: true });
  const reload = useCallback(async () => {
    try { setState((s) => ({ ...s, busy: true })); const data = await load(); setState({ data, error: null, busy: false }); return data; }
    catch (error) { setState((s) => ({ data: s.data, error, busy: false })); return null; }
  }, deps);
  useEffect(() => { void reload(); }, [reload]);
  return { ...state, reload };
}

/** The view while loading, or its error with a way to try again. */
export function Loaded({ api, state, children }) {
  const t = api.i18n.t;
  if (state.data === null && state.busy) return h(Loading, { label: t('loading') });
  if (state.data === null) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'danger', action: h('button', { type: 'button', onClick: state.reload, style: { cursor: 'pointer' } }, t('retry')) }, errorText(t, state.error)));
  return children(state.data);
}
