// A role's or a person's permissions (SPEC 8, M5), one place at a time: each is unset,
// allowed or denied there, and saved as it is chosen.
import { createElement as h, useState } from 'react';
import { Button, EmptyState, Field, Loading, SearchInput, Section, Select, SettingRow } from '@plugin-host/ui';
import { choices, inherited, permissionGroups, places, stateOf, target } from '../lib/permissions.js';
import { body, failed, note, useRead } from './admin-form.js';

/**
 * `read()`: the matrix; `write(scope, permission, state)`; `who`: 'role' or 'person';
 * `locked`: why nothing can be changed, if nothing can.
 */
export function Permissions({ read, write, who, subjectKey, locked }) {
  const matrix = useRead(read, subjectKey);
  const [place, setPlace] = useState('server');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(null);

  if (matrix.error) return h(EmptyState, { icon: 'alert-triangle', title: 'The permissions couldn’t be read', actions: h(Button, { icon: 'refresh', onClick: matrix.reload }, 'Retry') });
  if (matrix.value === undefined) return h(Loading, { label: 'Reading permissions' });
  if (!matrix.value) return h(EmptyState, { icon: 'lock', title: 'No permissions to show' });
  const data = matrix.value;
  const scope = data.scopes.find((s) => s.id === place) ?? data.scopes[0];
  const groups = scope ? permissionGroups(data, scope.id, query) : [];

  const change = (permission, state) => {
    setBusy(permission);
    write(target(scope), permission, state)
      .catch((error) => failed('The permission couldn’t be changed.', error))
      // Read again either way: other places may follow from this one.
      .finally(() => { matrix.reload(); setBusy(null); });
  };

  return body(
    h('div', { key: 'where', style: { display: 'flex', flexDirection: 'column', gap: 10 } },
      locked ? note(locked) : null,
      h(Field, { label: 'Where' }, h(Select, { block: true, 'aria-label': 'Where', value: scope?.id ?? '', options: places(data), onChange: setPlace })),
      h(SearchInput, { value: query, onChange: setQuery, placeholder: 'Find a permission…', label: 'Find a permission', className: 'w-full' })),
    ...groups.map((group) => h(Section, { key: `${scope.id} ${group.id}`, title: group.title },
      h('div', null, group.rows.map((row) => h('div', { key: row.permission, 'data-permission': row.permission },
        h(SettingRow, { label: row.label, htmlFor: `permission-${row.permission}`, description: inherited(row, who) ?? undefined },
          h(Select, { id: `permission-${row.permission}`, 'aria-label': row.label, value: stateOf(row.override), options: choices(row),
            disabled: !!locked || busy !== null, onChange: (state) => change(row.permission, state) }))))))),
    groups.length ? null : note('Nothing by that name here.'));
}
