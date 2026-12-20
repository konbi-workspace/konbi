/**
 * konbi: the side menus' folded sections follow the account. Each menu kept
 * its state under a localStorage key; the value now lives in the synced
 * setting `foldedMenus` under that same key, and localStorage stays as this
 * browser's copy (and the source of what was folded before this existed).
 */
import { useEffect, useRef } from 'react';
import { useSettingsStore } from '@/stores/settings-store';

function local(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** The stored value: the account's, else this browser's. */
export function readFolded(key: string): string | null {
  const synced = useSettingsStore.getState().foldedMenus?.[key];
  return typeof synced === 'string' ? synced : local(key);
}

/** Keep a value (null removes it), here and with the account. */
export function writeFolded(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  } catch { /* storage unavailable */ }
  const state = useSettingsStore.getState();
  const current = state.foldedMenus ?? {};
  if (value === null ? !(key in current) : current[key] === value) return;
  const next = { ...current };
  if (value === null) delete next[key]; else next[key] = value;
  state.updateSetting('foldedMenus', next);
}

/**
 * Calls `apply` when another device changed the value (it arrived with the
 * account's settings). Changes made here are not reported back.
 */
export function useFoldedFromAccount(key: string, apply: (value: string | null) => void): void {
  const synced = useSettingsStore((s) => s.foldedMenus?.[key]);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    if (typeof synced !== 'string' || synced === local(key)) return;
    try { localStorage.setItem(key, synced); } catch { /* storage unavailable */ }
    applyRef.current(synced);
  }, [key, synced]);
}

/** A kept true/false, or `fallback` when there is none or it doesn't read. */
export function parseFoldedBool(value: string | null, fallback: boolean): boolean {
  if (value === null) return fallback;
  try { return Boolean(JSON.parse(value)); } catch { return fallback; }
}

/** A kept list of ids, empty when there is none or it doesn't read. */
export function parseFoldedSet(value: string | null): Set<string> {
  try {
    const list: unknown = JSON.parse(value ?? '[]');
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch { return new Set(); }
}
