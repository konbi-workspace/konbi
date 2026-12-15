// The password generator's controls: used under a password field, and in Settings to
// choose what it proposes.
import { createElement as h, useState } from 'react';
import { Button, Checkbox, Row, Segmented, Select, ToolbarButton } from '@plugin-host/ui';
import { LENGTH, SEPARATORS, WORD_COUNT, suggest } from '../model/password.js';
import { Coloured } from './parts.js';

const SEPARATOR_NAMES = { '-': 'hyphen', ' ': 'space', '.': 'dot', _: 'underscore' };

function Slider({ label, value, min, max, onChange, testid }) {
  return h('label', { style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: 'var(--color-foreground)' } },
    label,
    h('input', { type: 'range', min, max, value, 'data-testid': testid, onChange: (e) => onChange(Number(e.target.value)), style: { flex: 1, accentColor: 'var(--color-primary)' } }),
    h('span', { style: { width: 24, textAlign: 'end', fontVariantNumeric: 'tabular-nums' } }, value));
}

/** The choices alone: `set` receives the changed ones. */
export function GeneratorOptions({ api, options, set }) {
  const t = api.i18n.t;
  const check = (key) => h(Checkbox, { key, checked: options[key], label: t(`generator.${key}`), onChange: (v) => set({ [key]: v }) });
  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
    h(Segmented, { value: options.mode, label: t('generator.kind'), onChange: (mode) => set({ mode }),
      options: [{ value: 'characters', label: t('generator.characters') }, { value: 'words', label: t('generator.words') }] }),
    options.mode === 'words' ? [
      h(Slider, { key: 'words', label: t('generator.count'), min: WORD_COUNT.min, max: WORD_COUNT.max, value: options.words, testid: 'generator-words', onChange: (words) => set({ words }) }),
      h(Row, { key: 'shape', gap: 4 },
        check('capitalize'), check('number'),
        h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--color-foreground)' } }, t('generator.separator'),
          h(Select, { value: options.separator, onChange: (separator) => set({ separator }),
            options: SEPARATORS.map((s) => ({ value: s, label: t(`generator.${SEPARATOR_NAMES[s]}`) })) }))),
    ] : [
      h(Slider, { key: 'length', label: t('generator.length'), min: LENGTH.min, max: 64, value: options.length, testid: 'generator-length', onChange: (length) => set({ length }) }),
      h(Row, { key: 'sets', gap: 4 }, ['upper', 'lower', 'digits', 'symbols'].map(check)),
    ]);
}

export function Generator({ api, defaults, onUse }) {
  const t = api.i18n.t;
  const [options, setOptions] = useState(defaults);
  const [value, setValue] = useState(() => suggest(defaults));
  const set = (change) => { const next = { ...options, ...change }; setOptions(next); setValue(suggest(next)); };
  return h('div', { 'data-testid': 'generator', style: { display: 'flex', flexDirection: 'column', gap: 10, padding: 12, border: '1px solid var(--color-border)', borderRadius: 10, background: 'color-mix(in srgb, var(--color-muted) 35%, transparent)' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 4 } },
      h('div', { 'data-testid': 'generated', style: { flex: 1, minWidth: 0, fontSize: 15 } }, h(Coloured, { value })),
      h(ToolbarButton, { icon: 'refresh', label: t('generator.again'), compact: true, onClick: () => setValue(suggest(options)) })),
    h(GeneratorOptions, { api, options, set }),
    h(Row, { gap: 2 }, h(Button, { size: 'sm', icon: 'check', onClick: () => onUse(value) }, t('generator.use'))));
}
