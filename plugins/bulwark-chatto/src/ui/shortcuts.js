// Chat's keys, while Chat has the focus (the frame doesn't see the rest of the webmail's).
import { useEffect, useRef } from 'react';

/** switcher: Ctrl/⌘ K; search: Ctrl/⌘ /; next: Alt Shift ↓. */
export function useShortcuts(handlers) {
  const now = useRef(handlers);
  now.current = handlers;
  useEffect(() => {
    const on = (e) => {
      const command = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
      const what = command && e.key.toLowerCase() === 'k' ? 'switcher' : command && e.key === '/' ? 'search'
        : e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.key === 'ArrowDown' ? 'next' : null;
      if (!what || !now.current[what]) return;
      // Not over a window that waits for an answer.
      if (document.querySelector('[aria-modal=true]') && what !== 'switcher') return;
      e.preventDefault();
      e.stopPropagation();
      now.current[what]();
    };
    document.addEventListener('keydown', on, true);
    return () => document.removeEventListener('keydown', on, true);
  }, []);
}
