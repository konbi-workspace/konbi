import { useEffect, useRef, useState } from 'react';
import { effect } from '@chatto/client/reactivity';

export const NARROW = 760;                                // below it: one column at a time

export function useWidth() {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setWidth(window.innerWidth);
    window.addEventListener('resize', on); on();
    return () => window.removeEventListener('resize', on);
  }, []);
  return width;
}

/** The library's reactive value as React state. */
export function useReactive(read, deps) {
  const [, setVersion] = useState(0);
  const value = useRef(undefined);
  useEffect(() => effect(() => { value.current = read(); setVersion((v) => v + 1); }), deps);
  return value.current;
}

/** True once `value` has stayed true for `ms`: no warning for a blink. */
export function useLasting(value, ms) {
  const [lasting, setLasting] = useState(false);
  useEffect(() => {
    if (!value) { setLasting(false); return undefined; }
    const timer = setTimeout(() => setLasting(true), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return lasting;
}

/** A value of a store with subscribe(), read again at each change. */
export function useSubscription(store, read) {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const stop = store.subscribe(() => setVersion((v) => v + 1));
    setVersion((v) => v + 1);                             // it may have changed before this ran
    return stop;
  }, [store]);
  return read();
}

/** Whether the page can be seen: nothing counts as read behind another tab. */
export function useVisible() {
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', on); on();
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
}
