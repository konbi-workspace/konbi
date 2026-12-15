// A server's page in Home > Administration (mail, files): its sections in a side menu, or tabs on
// a phone, and the section's view.
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Loading, Tabs } from '@plugin-host/ui';
import { adminService } from '../lib/service.js';
import { Header } from './parts.js';

function Nav({ label, sections, value, onChange }) {
  return h('nav', { 'aria-label': label, style: { width: 220, flex: 'none', padding: 8, borderInlineEnd: '1px solid var(--color-border)', display: 'flex', flexDirection: 'column', gap: 2, boxSizing: 'border-box' } },
    sections.map((s) => h('button', { key: s.id, type: 'button', 'aria-current': value === s.id ? 'page' : undefined, onClick: () => onChange(s.id),
      style: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 40, padding: '0 12px', border: 0, borderRadius: 10, cursor: 'pointer', font: 'inherit', fontSize: 14, textAlign: 'start',
        background: value === s.id ? 'var(--color-sidebar-accent, var(--color-accent))' : 'transparent', color: value === s.id ? 'var(--color-sidebar-accent-foreground, var(--color-accent-foreground))' : 'inherit', fontWeight: value === s.id ? 500 : 400 } },
    s.label)));
}

/** sections: [{id, label, icon}]; views: {id: Component({api, svc, go})}. */
export function ServerPage({ api, title, sections, views }) {
  const t = api.i18n.t;
  const [svc, setSvc] = useState(undefined);
  const [view, setView] = useState(sections[0].id);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => { adminService(api).then(setSvc, () => setSvc(null)); }, []);
  useEffect(() => {
    const f = () => setNarrow(window.innerWidth < 760);
    f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f);
  }, []);
  if (svc === undefined) return h(Loading, { label: t('loading') });
  if (!svc) return h('div', { style: { padding: 16 } }, h(Alert, { tone: 'warning' }, t('unavailable')));
  const View = views[view];
  const body = h('div', { style: { flex: 1, minWidth: 0, minHeight: 0, overflowY: 'auto' } }, h(View, { key: view, api, svc, go: setView }));
  return h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--color-background)', color: 'var(--color-foreground)' } },
    h(Header, { title }),
    narrow ? h(Tabs, { label: title, value: view, onChange: setView, tabs: sections }) : null,
    h('div', { style: { flex: 1, minHeight: 0, display: 'flex' } }, narrow ? null : h(Nav, { label: title, sections, value: view, onChange: setView }), body));
}
