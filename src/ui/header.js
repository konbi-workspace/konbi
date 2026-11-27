// The header of each Photos view.
import { createContext, createElement as h, useContext, useState } from 'react';
import { SearchInput, Text, ToolbarButton } from '@plugin-host/ui';

/** Search, like Drive's filter: { query, setQuery, submit }; given by the App. */
export const SearchContext = createContext(null);

function Search({ api, narrow }) {
  const t = api.i18n.t;
  const search = useContext(SearchContext);
  const [open, setOpen] = useState(false);
  if (!search) return null;
  if (narrow && !open) return h(ToolbarButton, { icon: 'search', label: t('search.placeholder'), compact: true, onClick: () => setOpen(true) });
  return h('form', { style: { display: 'flex', alignItems: 'center', minWidth: 0, flex: narrow ? 1 : '0 1 280px' }, 'data-testid': 'photos-search-form',
    onSubmit: (e) => { e.preventDefault(); search.submit(); } },
    h(SearchInput, { value: search.query, onChange: search.setQuery, placeholder: t('search.placeholder'), label: t('search.placeholder'), 'data-testid': 'photos-search' }));
}

/** The header of a view: title, a count, buttons; the menu button on phones. */
export function Header({ api, title, sub, narrow, openMenu, children }) {
  return h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 56, padding: '0 16px', borderBottom: '1px solid var(--color-border)', flex: 'none', flexWrap: 'wrap' } },
    narrow ? h('button', { type: 'button', onClick: openMenu, 'aria-label': api.i18n.t('nav.menu'), style: { border: 0, background: 'none', fontSize: 20, cursor: 'pointer', color: 'inherit' } }, '☰') : null,
    h('h1', { style: { font: 'inherit', fontWeight: 600, fontSize: 16, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '50%' }, 'data-testid': 'view-title' }, title),
    sub ? h(Text, { tone: 'muted', size: 'sm' }, sub) : null,
    h('div', { style: { flex: 1 } }),
    h(Search, { api, narrow }),
    children);
}

