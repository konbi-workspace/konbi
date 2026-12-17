// What the three tabs share.
import { createElement as h, useCallback, useEffect, useState } from 'react';

export const muted = 'var(--color-muted-foreground)';
export const border = '1px solid var(--color-border)';
export const card = { border, borderRadius: 10, padding: 16 };
export const small = { fontSize: 12.5, color: muted };
export const digits = { fontVariantNumeric: 'tabular-nums', fontWeight: 700 };
export const row = (gap = 8, more) => ({ display: 'flex', alignItems: 'center', gap, flexWrap: 'wrap', ...more });

/** A kept value, read again twice a second: the background frame writes it too. */
export function useKept(api, key, read) {
  const [value, setValue] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const load = useCallback(async () => {
    const kept = await api.storage.get(key);
    const at = Date.now();
    setValue(read(kept, at)); setNow(at);
  }, [api, key, read]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 500);
    return () => clearInterval(timer);
  }, [load]);
  const change = async (how) => {
    const kept = await api.storage.get(key);
    const at = Date.now();
    const next = how(read(kept, at), at);
    await api.storage.set(key, next);
    setValue(next); setNow(at);
  };
  return { value, now, change };
}
