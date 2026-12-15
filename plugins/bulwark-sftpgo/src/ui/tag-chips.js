// How a tag looks (SPEC F42): a dot of its colour, and chips after a name.

import { createElement as h } from 'react';

export const TagDot = ({ color, size = 10 }) => h('span', { 'aria-hidden': true, style: { display: 'inline-block', flex: 'none', width: size, height: size, borderRadius: '50%', background: color } });

const chip = (color) => ({
  display: 'inline-flex', alignItems: 'center', gap: 4, flex: 'none', maxWidth: 140, padding: '0 8px', borderRadius: 999,
  fontSize: 11, lineHeight: '18px', fontWeight: 500, background: `color-mix(in srgb, ${color} 16%, transparent)`, color: 'var(--color-foreground)',
});
const cut = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

/** `max` chips then "+n"; `dots`: only the colours, where there is little room; `width`: a chip's most. */
export function TagChips({ tags, max = 2, dots = false, wrap = false, width = 140 }) {
  if (!tags?.length) return null;
  const all = tags.map((tag) => tag.name).join(', ');
  const shown = tags.slice(0, max);
  return h('span', { 'data-testid': 'tags', title: all, 'aria-label': all, style: { display: 'inline-flex', alignItems: 'center', gap: 4, flex: 'none', flexWrap: wrap ? 'wrap' : 'nowrap', justifyContent: wrap ? 'center' : undefined } },
    shown.map((tag) => dots ? h(TagDot, { key: tag.id, color: tag.color, size: 8 })
      : h('span', { key: tag.id, style: { ...chip(tag.color), maxWidth: width } }, h(TagDot, { color: tag.color, size: 6 }), h('span', { style: cut }, tag.name))),
    tags.length > max ? h('span', { style: { fontSize: 11, color: 'var(--color-muted-foreground)' } }, `+${tags.length - max}`) : null);
}

/** A row's title: the name, then its chips. */
export const tagged = (name, tags, more = {}) => (!tags?.length ? name : h('span', { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } },
  h('span', { style: cut }, name), h(TagChips, { tags, ...more })));
