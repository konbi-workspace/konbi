// The chosen order of the lists, remembered (SPEC F26), and the button that chooses it.

import { createElement as h, useEffect, useState } from 'react';
import { ToolbarButton } from '@plugin-host/ui';
import { DEFAULT_SORT, SORT_KEYS, SORT_STORAGE, nextSort, validSort } from '../lib/sort.js';
import { NewMenu } from './new-menu.js';

export function useSort(api) {
  const [sort, setSort] = useState(DEFAULT_SORT);
  useEffect(() => {
    let live = true;
    Promise.resolve(api.storage?.get(SORT_STORAGE)).then((s) => { if (live && s) setSort(validSort(s)); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const choose = (key) => {
    const next = nextSort(sort, key);
    setSort(next);
    Promise.resolve(api.storage?.set(SORT_STORAGE, next)).catch(() => {});
  };
  return [sort, choose];
}

export function SortButton({ api, sort, onChoose }) {
  const t = api.i18n.t;
  return h(NewMenu, {
    label: t('sort.button'),
    trigger: (m) => h(ToolbarButton, { icon: 'arrows-sort', label: t('sort.button'), compact: true, onClick: m.toggle }),
    items: SORT_KEYS.map((key) => ({
      id: key,
      icon: sort.key === key ? (sort.desc ? 'arrow-down' : 'arrow-up') : 'arrows-sort',
      color: sort.key === key ? 'var(--color-primary)' : 'transparent',
      label: sort.key === key ? t(`sort.${key}.${sort.desc ? 'desc' : 'asc'}`) : t(`sort.${key}`),
      onSelect: () => onChoose(key),
    })),
  });
}
