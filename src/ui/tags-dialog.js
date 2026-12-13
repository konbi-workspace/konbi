// "Tags…" (SPEC F42): which tags the chosen files and folders carry, one box each, and a new
// tag, mine or a group's. Each tick is applied at once. And a tag's own dialog: name, colour.

import { createElement as h, useEffect, useState } from 'react';
import { Alert, Button, Checkbox, DialogButtons, Field, Input, Loading, Row, SearchInput, Select, Stack, Text } from '@plugin-host/ui';
import { projectsClient } from '../lib/projects.js';
import { parentPath } from '../lib/paths.js';
import { TAG_COLORS, tagError } from '../lib/tags.js';
import { TagDot } from './tag-chips.js';

function Swatches({ api, value, onChange }) {
  return h('div', { role: 'radiogroup', 'aria-label': api.i18n.t('labels.color'), style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
    TAG_COLORS.map(([name, color]) => h('button', {
      key: color, type: 'button', role: 'radio', 'aria-checked': value === color, 'aria-label': api.i18n.t(`labels.color.${name}`), title: api.i18n.t(`labels.color.${name}`),
      onClick: () => onChange(color),
      style: { width: 24, height: 24, borderRadius: '50%', border: 0, cursor: 'pointer', background: color, outline: value === color ? '2px solid var(--color-foreground)' : 'none', outlineOffset: 2 },
    })));
}

const label = (tag) => h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 8 } }, h(TagDot, { color: tag.color }), tag.name);

export function TagsDialog({ api, onResult, items = [] }) {
  const t = api.i18n.t;
  const [service, setService] = useState(undefined);
  const [state, setState] = useState(null);            // {tags, groups, carried: Map(path, Set(ids))}
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [color, setColor] = useState(TAG_COLORS[5][1]);
  const [owner, setOwner] = useState('');              // '' mine, else a group
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [changed, setChanged] = useState(false);

  const load = async (s) => {
    const list = await s.tags();
    const carried = new Map(items.map((i) => [i.path, new Set()]));
    for (const folder of new Set(items.map((i) => parentPath(i.path)))) {
      const found = (await s.tagsIn(folder))?.items || {};
      for (const i of items) if (parentPath(i.path) === folder) carried.set(i.path, new Set(found[i.path.split('/').pop()] || []));
    }
    setState({ tags: list.tags, groups: list.groups || [], carried });
  };
  useEffect(() => {
    projectsClient(api).then(async (s) => {
      setService(s);
      if (s) await load(s);
    }).catch(() => { setService(null); });
  }, []);

  if (service === undefined || (service && !state)) return h(Loading, null);
  if (!service) return h(Alert, { tone: 'warning' }, t('labels.unavailable'));

  const paths = items.map((i) => i.path);
  const run = async (act) => {
    if (busy) return;
    setBusy(true); setMessage(null);
    try {
      const out = await act();
      if (out?.error) setMessage(tagError(t, out.error));
      else setChanged(true);
      await load(service);
    } catch { setMessage(t('labels.error.other')); }
    finally { setBusy(false); }
  };
  const set = (id, on) => run(() => service.applyTags({ paths, [on ? 'add' : 'remove']: [id] }));
  const create = () => run(async () => {
    const out = await service.createTag({ name, color, ...(owner ? { group: owner } : {}) });
    if (out?.error) return out;
    setName(''); setQ('');
    return service.applyTags({ paths, add: [out.id] });
  });

  const words = q.trim().toLowerCase();
  const shown = state.tags.filter((tag) => tag.name.toLowerCase().includes(words));
  const box = (tag) => {
    const on = paths.filter((p) => state.carried.get(p)?.has(tag.id)).length;
    return h(Checkbox, {
      key: tag.id, checked: on === paths.length, disabled: busy, label: label(tag), ariaLabel: tag.name,
      hint: on && on < paths.length ? t('labels.some', { count: on, total: paths.length }) : undefined,
      onChange: () => void set(tag.id, on !== paths.length),
    });
  };
  const section = (title, list) => (!list.length ? null : h(Stack, { gap: 2, key: title }, h(Text, { size: 'xs', tone: 'muted' }, title), list.map(box)));
  return h(Stack, { gap: 4 },
    state.tags.length > 6 ? h(SearchInput, { value: q, onChange: setQ, placeholder: t('labels.search'), label: t('labels.search') }) : null,
    state.tags.length ? h('div', { style: { maxHeight: 260, overflowY: 'auto' } }, h(Stack, { gap: 3 },
      section(t('labels.mine'), shown.filter((tag) => !tag.group)),
      state.groups.map((g) => section(g, shown.filter((tag) => tag.group === g)))))
      : h(Text, { size: 'sm', tone: 'muted' }, t('labels.none')),
    h(Stack, { gap: 2 },
      h(Field, { label: t('labels.new') }, h(Input, { value: name, maxLength: 40, placeholder: t('labels.name'), onChange: (e) => setName(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter' && name.trim()) { e.preventDefault(); void create(); } } })),
      h(Swatches, { api, value: color, onChange: setColor }),
      h(Row, { gap: 2 },
        state.groups.length ? h(Select, { 'aria-label': t('labels.for'), value: owner, onChange: setOwner, options: [{ value: '', label: t('labels.mine') }, ...state.groups.map((g) => ({ value: g, label: g }))] }) : null,
        h(Button, { size: 'sm', icon: 'plus', disabled: busy || !name.trim(), onClick: () => void create() }, t('labels.create')))),
    message ? h(Alert, { tone: 'danger' }, message) : null,
    h(DialogButtons, { buttons: [{ id: 'close', label: t('common.close'), variant: 'primary' }], onClick: () => onResult(changed ? { changed: true } : null) }));
}

/** Rename a tag or give it another colour; without `id`, a new one, mine or of one of `groups`. */
export function TagEditDialog({ api, onResult, id = null, name: was = '', color: had = TAG_COLORS[5][1], groups = [] }) {
  const t = api.i18n.t;
  const [owner, setOwner] = useState('');              // '' mine, else a group
  const [name, setName] = useState(was);
  const [color, setColor] = useState(had);
  const [message, setMessage] = useState(null);
  const save = async () => {
    try {
      const service = await projectsClient(api);
      const out = id ? await service.changeTag(id, { name, color }) : await service.createTag({ name, color, ...(owner ? { group: owner } : {}) });
      if (out?.error) setMessage(tagError(t, out.error));
      else onResult({ changed: true });
    } catch { setMessage(t('labels.error.other')); }
  };
  return h(Stack, { gap: 4 },
    h(Field, { label: t('labels.name') }, h(Input, { value: name, maxLength: 40, onChange: (e) => setName(e.target.value) })),
    h(Swatches, { api, value: color, onChange: setColor }),
    !id && groups.length ? h(Field, { label: t('labels.for') }, h(Select, { value: owner, onChange: setOwner, options: [{ value: '', label: t('labels.mine') }, ...groups.map((g) => ({ value: g, label: g }))] })) : null,
    message ? h(Alert, { tone: 'danger' }, message) : null,
    h(DialogButtons, {
      buttons: [{ id: 'cancel', label: t('common.cancel'), variant: 'secondary' }, { id: 'save', label: t(id ? 'labels.save' : 'labels.create'), variant: 'primary', disabled: !name.trim() }],
      onClick: (button) => (button === 'save' ? void save() : onResult(null)),
    }));
}
