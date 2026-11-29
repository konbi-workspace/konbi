// The phrase two people compare before one is given a shared vault's key.
import { createElement as h } from 'react';

export function Phrase({ value }) {
  return h('div', { 'data-testid': 'phrase', style: { fontFamily: 'var(--font-mono, monospace)', fontSize: 16, lineHeight: 1.7, padding: '10px 14px', borderRadius: 8, background: 'color-mix(in srgb, var(--color-muted) 60%, transparent)', wordBreak: 'break-word' } },
    value ? value.split('-').join(' - ') : '…');
}
