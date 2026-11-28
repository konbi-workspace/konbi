// The message box (SPEC 7.1): one bordered field with its tools below. Enter sends on a
// computer, Shift+Enter starts a line; on a phone Enter starts a line.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Button, ToolbarButton, ToolbarSpacer } from '@plugin-host/ui';
import { mix } from './parts.js';

const MAX_ROWS = 8;

/**
 * `drafts` and `draftKey` keep what isn't sent. `tools`: [{ icon, label, onClick }].
 * `onTyping` hears each change that leaves text in the box.
 */
export function Composer({ placeholder, onSend, onTyping, drafts, draftKey, tools = [], narrow, children }) {
  const [text, setText] = useState(() => drafts?.peek(draftKey) ?? '');
  const [focus, setFocus] = useState(false);
  const touched = useRef(false);
  const field = useRef(null);
  useEffect(() => {
    let live = true;
    drafts?.load(draftKey).then((stored) => { if (live && !touched.current && stored) setText(stored); });
    return () => { live = false; };
  }, [drafts, draftKey]);
  // A computer's keyboard is ready at once; a phone's would cover the conversation.
  useEffect(() => { if (!narrow) field.current?.focus({ preventScroll: true }); }, []);

  const change = (value) => {
    touched.current = true;
    setText(value);
    drafts?.set(draftKey, value);
    if (value.trim()) onTyping?.();
  };
  const send = () => {
    const body = text.trim();
    if (!body) return;
    change('');
    onSend(body);
    field.current?.focus({ preventScroll: true });
  };
  return h('div', { style: { flex: 'none', margin: narrow ? '0 8px 8px' : '0 16px 16px', border: `1px solid ${focus ? 'var(--color-primary)' : 'var(--color-border)'}`, boxShadow: focus ? `0 0 0 2px ${mix('--color-primary', 20)}` : 'none', borderRadius: 8, background: 'var(--color-background)' } },
    children,
    h('textarea', { ref: field, value: text, rows: Math.min(MAX_ROWS, Math.max(1, text.split('\n').length)), placeholder, 'aria-label': placeholder, onFocus: () => setFocus(true), onBlur: () => setFocus(false), onChange: (e) => change(e.target.value),
      onKeyDown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !narrow && !e.nativeEvent?.isComposing) { e.preventDefault(); send(); } },
      style: { display: 'block', width: '100%', boxSizing: 'border-box', resize: 'none', border: 0, outline: 'none', background: 'transparent', color: 'inherit', font: 'inherit', fontSize: narrow ? 16 : 'inherit', padding: '10px 12px 4px', lineHeight: 1.5, fieldSizing: 'content', maxHeight: '40vh' } }),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: 2, padding: '4px 6px 6px' } },
      tools.map((t) => h(ToolbarButton, { key: t.label, icon: t.icon, label: t.label, compact: true, onClick: t.onClick })),
      h(ToolbarSpacer),
      h(Button, { size: 'sm', icon: 'send', disabled: !text.trim(), onClick: send }, 'Send')));
}
