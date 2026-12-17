// The PDF button (F48): every action on PDFs is in its menu, on the list's selection and in
// the reader. `items` as NewMenu takes them; `compact`: the icon alone.
import { createElement as h } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import { NewMenu } from './new-menu.js';

export function PdfMenu({ items, compact = false, busy = false, disabled = false }) {
  return h(NewMenu, {
    label: 'PDF', items,
    trigger: (m) => h(ToolbarButton, { icon: 'file-type-pdf', label: 'PDF', compact, busy, disabled, onClick: m.toggle }),
  });
}
