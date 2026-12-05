// The chosen order of the lists, remembered (SPEC F26); sort-header.js chooses it.

import { createElement as h, useEffect, useState } from 'react';
import { DEFAULT_SORT, SORT_STORAGE, nextSort, validSort } from '../lib/sort.js';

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
