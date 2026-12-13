// The list's column header, which sorts it (SPEC F26). The kit's own header can't be clicked,
// so this one is drawn with its measures: 36 px, 12 px muted, the columns over the rows'.

import { createElement as h } from 'react';
import { Icon } from '@plugin-host/ui';
import { useNarrow } from './use-narrow.js';

const PHONE = '(max-width: 639px)';                     // under this the kit hides a row's date

const styles = {
  bar: {
    display: 'flex', alignItems: 'center', gap: 12, height: 36, padding: '0 16px', position: 'sticky', top: 0, zIndex: 10,
    background: 'var(--color-background)', borderBottom: '1px solid var(--color-border)', fontSize: 12, fontWeight: 500,
  },
  button: (active) => ({
    display: 'inline-flex', alignItems: 'center', gap: 4, height: 28, border: 0, background: 'none', padding: 0, cursor: 'pointer',
    font: 'inherit', fontWeight: active ? 600 : 500, whiteSpace: 'nowrap',
    color: active ? 'var(--color-foreground)' : 'var(--color-muted-foreground)',
  }),
};

/** `compact`: the list beside the reading pane, whose rows have no columns. */
export function SortHeader({ api, sort, onSort, compact = false, tagColumn = false, all = null }) {
  const t = api.i18n.t;
  const phone = useNarrow(PHONE);
  const column = (key, label, style) => {
    const active = sort.key === key;
    const state = active ? t(`sort.${key}.${sort.desc ? 'desc' : 'asc'}`) : undefined;
    return h('div', { key, style: { display: 'flex', minWidth: 0, ...style } },
      h('button', { type: 'button', onClick: () => onSort(key), 'aria-pressed': active, 'aria-label': state, title: state, style: styles.button(active) },
        t(label), active ? h(Icon, { name: sort.desc ? 'arrow-down' : 'arrow-up', size: 'xs' }) : null));
  };
  // Tick everything listed, or nothing: over the rows' own boxes.
  const box = all ? h('input', { key: 'all', type: 'checkbox', checked: all.checked, 'aria-label': t('select.all'), title: t('select.all'), onChange: all.toggle,
    ref: (el) => { if (el) el.indeterminate = all.some && !all.checked; }, style: { width: 16, height: 16, margin: 0, flex: 'none', cursor: 'pointer', accentColor: 'var(--color-primary)' } }) : null;
  const name = column('name', 'files.name', { flex: 1, paddingInlineStart: all ? 4 : 32 });
  const wide = { width: 96, flex: 'none', justifyContent: 'flex-end' };
  const size = column('size', 'files.size', compact ? { flex: 'none' } : wide);
  // The date: its column over the rows', or on its own where rows don't show one in a column.
  const modified = column('modified', 'files.modified', compact || phone ? { flex: 'none' } : wide);
  // Tags (F42): a column of their own, not sorted.
  const tags = tagColumn ? h('div', { key: 'tags', style: { display: 'flex', ...wide, color: 'var(--color-muted-foreground)' } }, t('labels.title')) : null;
  return h('div', { role: 'group', 'aria-label': t('sort.button'), style: styles.bar }, box, name, ...(compact || phone ? [modified, size] : [tags, size, modified]));
}
