// Changing or creating an item, in the same pane as reading it (SPEC 8). The generator
// opens under the password field: another dialog would be another frame, which can't be
// handed anything secret.
import { createElement as h, useState } from 'react';
import { Button, Checkbox, Field, Input, Row, Select, Switch, Text, Textarea, ToolbarButton } from '@plugin-host/ui';
import { SECTION_FIELDS, TYPES } from '../model/items.js';
import { DEFAULTS, LENGTH, generate } from '../model/password.js';
import { Coloured } from './parts.js';

const SECRET = new Set(['password', 'code', 'number', 'ssn', 'passportNumber', 'licenseNumber']);
const SECTION = { [TYPES.login]: 'login', [TYPES.card]: 'card', [TYPES.identity]: 'identity' };

/** An empty item of a type, in a folder. */
export function blank(type, folderId = null) {
  const item = { type, name: '', notes: '', favorite: false, folderId, fields: [], editable: true, unreadable: null };
  const section = SECTION[type];
  if (section) item[section] = Object.fromEntries(SECTION_FIELDS[section].map((f) => [f, '']));
  if (section === 'login') item.login.uris = [{ uri: '', match: null }];
  return item;
}

function Generator({ api, onUse }) {
  const t = api.i18n.t;
  const [options, setOptions] = useState(DEFAULTS);
  const [value, setValue] = useState(() => generate(DEFAULTS));
  const set = (change) => { const next = { ...options, ...change }; setOptions(next); setValue(generate(next)); };
  return h('div', { 'data-testid': 'generator', style: { display: 'flex', flexDirection: 'column', gap: 10, padding: 12, border: '1px solid var(--color-border)', borderRadius: 10, background: 'color-mix(in srgb, var(--color-muted) 35%, transparent)' } },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 4 } },
      h('div', { 'data-testid': 'generated', style: { flex: 1, minWidth: 0, fontSize: 15 } }, h(Coloured, { value })),
      h(ToolbarButton, { icon: 'refresh', label: t('generator.again'), compact: true, onClick: () => setValue(generate(options)) })),
    h('label', { style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: 'var(--color-foreground)' } },
      t('generator.length'),
      h('input', { type: 'range', min: LENGTH.min, max: 64, value: options.length, onChange: (e) => set({ length: Number(e.target.value) }), style: { flex: 1, accentColor: 'var(--color-primary)' } }),
      h('span', { style: { width: 24, textAlign: 'end', fontVariantNumeric: 'tabular-nums' } }, options.length)),
    h(Row, { gap: 4 }, ['upper', 'lower', 'digits', 'symbols'].map((k) => h(Checkbox, {
      key: k, checked: options[k], label: t(`generator.${k}`), onChange: (v) => set({ [k]: v }),
    }))),
    h(Row, { gap: 2 }, h(Button, { size: 'sm', icon: 'check', onClick: () => onUse(value) }, t('generator.use'))));
}

function SecretInput({ api, label, value, onChange, testid, extra }) {
  const [shown, setShown] = useState(false);
  return h(Field, { label },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 4 } },
      h(Input, { type: shown ? 'text' : 'password', value, autoComplete: 'off', spellCheck: false, 'data-testid': testid, 'aria-label': label, onChange: (e) => onChange(e.target.value) }),
      h(ToolbarButton, { icon: shown ? 'eye-off' : 'eye', label: api.i18n.t(shown ? 'item.hide' : 'item.show', { name: label }), compact: true, onClick: () => setShown((v) => !v) }),
      extra || null));
}

export function ItemEdit({ api, item, folders, onSave, onCancel }) {
  const t = api.i18n.t;
  const [draft, setDraft] = useState(() => ({ ...item, fields: item.fields.map((f) => ({ ...f })) }));
  const [busy, setBusy] = useState(false);
  const [generator, setGenerator] = useState(false);
  const section = SECTION[draft.type];
  const set = (change) => setDraft((d) => ({ ...d, ...change }));
  const setIn = (change) => setDraft((d) => ({ ...d, [section]: { ...d[section], ...change } }));
  const setUri = (i, uri) => setIn({ uris: draft.login.uris.map((u, j) => (j === i ? { ...u, uri } : u)) });
  const setField = (i, change) => set({ fields: draft.fields.map((f, j) => (j === i ? { ...f, ...change } : f)) });
  const submit = async (e) => {
    e.preventDefault();
    if (!draft.name.trim() || busy) return;
    setBusy(true);
    const next = { ...draft, name: draft.name.trim(), fields: draft.fields.filter((f) => f.name || f.value || f.type === 3) };
    if (next.login) next.login = { ...next.login, uris: (next.login.uris ?? []).filter((u) => u.uri.trim()).map((u) => ({ ...u, uri: u.uri.trim() })) };
    if (!(await onSave(next))) setBusy(false);
  };

  const input = (key) => {
    const label = t(`field.${key}`);
    const value = draft[section][key] ?? '';
    const change = (v) => setIn({ [key]: v });
    if (SECRET.has(key)) {
      return h(SecretInput, { key, api, label, value, onChange: change, testid: `edit-${key}`,
        extra: key === 'password' ? h(ToolbarButton, { icon: 'wand', label: t('generator.open'), compact: true, active: generator, onClick: () => setGenerator((v) => !v) }) : null });
    }
    return h(Field, { key, label }, h(Input, { value, autoComplete: 'off', 'data-testid': `edit-${key}`, onChange: (e) => change(e.target.value) }));
  };

  const body = [];
  if (section === 'login') {
    body.push(input('username'), input('password'));
    if (generator) body.push(h(Generator, { key: 'gen', api, onUse: (v) => { setIn({ password: v }); setGenerator(false); } }));
    body.push(h(SecretInput, { key: 'totp', api, label: t('field.totp'), value: draft.login.totp ?? '', onChange: (v) => setIn({ totp: v }), testid: 'edit-totp' }));
    body.push(h('div', { key: 'uris', style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      draft.login.uris.map((u, i) => h(Field, { key: i, label: t('field.address') },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 4 } },
          h(Input, { value: u.uri, inputMode: 'url', 'aria-label': t('field.address'), 'data-testid': 'edit-uri', onChange: (e) => setUri(i, e.target.value) }),
          h(ToolbarButton, { icon: 'x', label: t('edit.removeAddress'), compact: true, onClick: () => setIn({ uris: draft.login.uris.filter((_, j) => j !== i) }) })))),
      h(Row, null, h(Button, { size: 'sm', variant: 'ghost', icon: 'plus', onClick: () => setIn({ uris: [...draft.login.uris, { uri: '', match: null }] }) }, t('edit.addAddress')))));
  } else if (section) body.push(...SECTION_FIELDS[section].map(input));

  const custom = draft.fields.map((f, i) => (f.type === 3 ? null : h('div', { key: i, style: { display: 'flex', alignItems: 'center', gap: 6 } },
    h(Input, { value: f.name, placeholder: t('edit.fieldName'), 'aria-label': t('edit.fieldName'), onChange: (e) => setField(i, { name: e.target.value }) }),
    f.type === 2
      ? h(Switch, { checked: f.value === 'true', label: f.name || t('field.unnamed'), onChange: (v) => setField(i, { value: String(v) }) })
      : h(Input, { value: f.value, type: f.type === 1 ? 'password' : 'text', autoComplete: 'off', placeholder: t('edit.fieldValue'), 'aria-label': t('edit.fieldValue'), onChange: (e) => setField(i, { value: e.target.value }) }),
    h(ToolbarButton, { icon: 'x', label: t('edit.removeField'), compact: true, onClick: () => set({ fields: draft.fields.filter((_, j) => j !== i) }) }))));

  return h('form', { onSubmit: submit, 'data-testid': 'item-edit', style: { display: 'flex', flexDirection: 'column', gap: 14, padding: 16, maxWidth: 720 } },
    h(Field, { label: t('field.name'), required: true },
      h(Input, { value: draft.name, autoFocus: !item.id, 'data-testid': 'edit-name', onChange: (e) => set({ name: e.target.value }) })),
    body,
    h(Field, { label: t('field.notes') },
      h(Textarea, { value: draft.notes, rows: draft.type === TYPES.note ? 12 : 4, 'data-testid': 'edit-notes', onChange: (e) => set({ notes: e.target.value }) })),
    h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
      custom.some(Boolean) ? h(Text, { tone: 'muted', size: 'xs', weight: 'semibold' }, t('item.fields')) : null,
      custom,
      h(Row, { gap: 2 },
        h(Text, { tone: 'muted', size: 'sm' }, t('edit.addField')),
        [[0, 'text'], [1, 'hidden'], [2, 'boolean']].map(([type, key]) => h(Button, {
          key, size: 'sm', variant: 'secondary', icon: 'plus',
          onClick: () => set({ fields: [...draft.fields, { type, name: '', value: type === 2 ? 'false' : '', linkedId: null }] }),
        }, t(`edit.${key}`))))),
    h(Field, { label: t('field.folder') },
      h(Select, { block: true, value: draft.folderId ?? '', 'data-testid': 'edit-folder', onChange: (v) => set({ folderId: v || null }),
        options: [{ value: '', label: t('folder.none') }, ...folders.map((f) => ({ value: f.id, label: f.name }))] })),
    h(Row, { gap: 2 },
      h(Button, { type: 'submit', icon: 'check', busy, disabled: !draft.name.trim() || busy }, t('common.save')),
      h(Button, { variant: 'ghost', onClick: onCancel, disabled: busy }, t('common.cancel'))));
}
