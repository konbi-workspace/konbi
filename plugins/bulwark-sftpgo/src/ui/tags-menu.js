// The Tags button (F51): the tags there are, each with its box, applied as it is ticked; a box
// is half ticked when only some of the items carry the tag. "New tag…" opens the tags dialog.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Icon, ToolbarButton } from '@plugin-host/ui';
import { projectsClient } from '../lib/projects.js';
import { carriedTags, tagError } from '../lib/tags.js';
import { TagDot } from './tag-chips.js';

const styles = {
  wrap: { position: 'relative', display: 'inline-flex' },
  panel: {
    position: 'absolute', top: 'calc(100% + 4px)', insetInlineEnd: 0, zIndex: 40, width: 240, maxHeight: 320, overflowY: 'auto', padding: 4,
    background: 'var(--color-popover, var(--color-background))', color: 'var(--color-popover-foreground, var(--color-foreground))',
    border: '1px solid var(--color-border)', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,.14)',
  },
  item: { display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '8px 10px', border: 0, borderRadius: 6, background: 'transparent', color: 'inherit', font: 'inherit', fontSize: 14, textAlign: 'start', cursor: 'pointer' },
  box: { display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none', width: 16, height: 16, borderRadius: 4, border: '1px solid var(--color-border)', fontSize: 12, lineHeight: 1 },
  group: { padding: '8px 10px 2px', fontSize: 12, color: 'var(--color-muted-foreground)' },
  name: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
};

/** `all`: useTags' answer; `items`: [{path, name}]; `changed`: after ticks, once the list closes;
 * `onNew`: the dialog that also makes tags. */
export function TagsMenu({ api, all, items, changed, onNew, compact = false, disabled = false }) {
  const t = api.i18n.t;
  const [open, setOpen] = useState(false);
  const [carried, setCarried] = useState(null);
  const [busy, setBusy] = useState(false);
  const wrap = useRef(null);
  const dirty = useRef(false);
  const service = useRef(null);
  const paths = items.map((i) => i.path);
  const key = paths.join('\n');

  const close = () => {
    setOpen(false);
    if (dirty.current) { dirty.current = false; changed?.(); }
  };
  const closeRef = useRef(close); closeRef.current = close;
  const read = async () => {
    service.current = await projectsClient(api);
    setCarried(await carriedTags(service.current, items));
  };
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setCarried(null);
    read().catch(() => { if (live) { api.toast.error(t('labels.error.other')); closeRef.current(); } });
    const away = (e) => { if (!wrap.current?.contains(e.target)) closeRef.current(); };
    document.addEventListener('pointerdown', away, true);
    return () => { live = false; document.removeEventListener('pointerdown', away, true); };
  }, [open, key]);

  const set = async (tag, on) => {
    if (busy) return;
    setBusy(true);
    try {
      const out = await service.current.applyTags({ paths, [on ? 'add' : 'remove']: [tag.id] });
      if (out?.error) api.toast.error(tagError(t, out.error));
      else dirty.current = true;
      await read();
    } catch { api.toast.error(t('labels.error.other')); }
    finally { setBusy(false); }
  };

  const row = (tag) => {
    const on = paths.filter((p) => carried?.get(p)?.has(tag.id)).length;
    const state = on && on === paths.length ? 'true' : on ? 'mixed' : 'false';
    return h('button', { key: tag.id, type: 'button', role: 'menuitemcheckbox', 'aria-checked': state, disabled: !carried || busy, style: styles.item, onClick: () => void set(tag, state !== 'true') },
      h('span', { 'aria-hidden': true, style: state === 'false' ? styles.box : { ...styles.box, background: 'var(--color-primary)', borderColor: 'var(--color-primary)', color: 'var(--color-primary-foreground)' } }, state === 'true' ? '✓' : state === 'mixed' ? '–' : ''),
      h(TagDot, { color: tag.color }),
      h('span', { style: styles.name }, tag.name));
  };
  const section = (title, list) => (!list.length ? null : h('div', { key: title, role: 'group', 'aria-label': title }, h('div', { style: styles.group }, title), list.map(row)));

  return h('span', { ref: wrap, style: styles.wrap, onKeyDown: open ? (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); wrap.current?.querySelector('button')?.focus(); } } : undefined },
    h(ToolbarButton, { icon: 'tag', label: t('labels.button'), compact, disabled, onClick: () => (open ? close() : setOpen(true)) }),
    open ? h('div', { role: 'menu', 'aria-label': t('labels.button'), style: styles.panel },
      all.tags.length ? [
        section(t('labels.mine'), all.tags.filter((tag) => !tag.group)),
        ...all.groups.map((g) => section(g, all.tags.filter((tag) => tag.group === g))),
      ] : h('div', { style: styles.group }, t('labels.none')),
      h('button', { type: 'button', role: 'menuitem', style: { ...styles.item, borderTop: '1px solid var(--color-border)', borderRadius: 0 }, onClick: () => { close(); void onNew(); } },
        h(Icon, { name: 'plus', size: 'md' }), h('span', { style: styles.name }, t('labels.newMenu')))) : null);
}
