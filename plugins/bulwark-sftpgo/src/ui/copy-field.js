// A link to copy: tries the clipboard, and always leaves a field to select by hand.

import { createElement as h, useRef } from 'react';
import { Button, Field, Input, Row } from '@plugin-host/ui';

export async function copyText(api, text) {
  try {
    await navigator.clipboard.writeText(text);
    api.toast.success(api.i18n.t('share.copied'));
    return true;
  } catch {
    return false;
  }
}

export function CopyField({ api, label, hint, value }) {
  const t = api.i18n.t;
  const ref = useRef(null);
  const copy = async () => { if (!(await copyText(api, value))) { ref.current?.focus(); ref.current?.select(); api.toast.info(t('share.copyByHand')); } };
  return h(Field, { label, hint },
    h(Row, { gap: 2, wrap: false },
      h(Input, { ref, readOnly: true, value, onFocus: (e) => e.target.select() }),
      h(Button, { variant: 'secondary', size: 'sm', icon: 'copy', onClick: () => void copy() }, t('share.copy'))));
}
