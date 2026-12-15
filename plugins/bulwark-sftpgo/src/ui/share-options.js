// F7: the share options form (password and expiry), used by the picker and
// the Files page's share dialog. After Bulwark's Nextcloud plugin (AGPL-3.0).

import { createElement as h } from 'react';
import { Button, Checkbox, Field, Input, Row, Stack } from '@plugin-host/ui';
import { dateInDays, generatePassword } from '../lib/shares.js';

export function ShareOptions({ api, value, onChange, inMessage = true }) {
  const t = api.i18n.t;
  const set = (patch) => onChange({ ...value, ...patch });
  return h(Stack, { gap: 4 },
    h(Checkbox, {
      checked: value.usePassword, label: t('share.usePassword'),
      onChange: (on) => set({ usePassword: on, password: on && !value.password ? generatePassword() : value.password }),
    }),
    value.usePassword ? h(Field, { label: t('share.password') },
      h(Row, { gap: 2, wrap: false },
        h(Input, { type: 'text', autoComplete: 'off', spellCheck: false, value: value.password, onChange: (e) => set({ password: e.target.value }) }),
        h(Button, { variant: 'secondary', size: 'sm', icon: 'refresh', onClick: () => set({ password: generatePassword() }) }, t('share.newPassword')))) : null,
    value.usePassword && inMessage ? h(Checkbox, {
      checked: value.includePassword, onChange: (on) => set({ includePassword: on }),
      label: t('share.includePassword'), hint: value.includePassword ? undefined : t('share.sendSeparately'),
    }) : null,
    h(Field, { label: t('share.expiry'), hint: value.expireDate ? t('share.expiryHint') : t('share.noExpiry') },
      h(Input, { type: 'date', value: value.expireDate, min: dateInDays(1), onChange: (e) => set({ expireDate: e.target.value }) })),
  );
}

/** Whether the options can be used: a password, if one is wanted, of 8 or more characters. */
export function shareOptionsValid(value) {
  return !value.usePassword || String(value.password ?? '').trim().length >= 8;
}
