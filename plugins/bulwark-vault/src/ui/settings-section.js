// Settings → Applications → Extensions → Vault: the lock time and what the generator
// proposes (SPEC 8).
import { createElement as h, useEffect, useState } from 'react';
import { Button, Loading, Section, Select, SettingRow } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { loadSettings, saveSettings } from '../lib/prefs.js';
import { realVault } from '../lib/session.js';
import { LOCK_MINUTES } from '../model/settings.js';
import { suggest } from '../model/password.js';
import { GeneratorOptions } from './generator.js';
import { Coloured, copy } from './parts.js';

/** What to type in a Bitwarden app, where the server lets them in. */
function Apps({ api }) {
  const t = api.i18n.t;
  const [info, setInfo] = useState(null);
  useEffect(() => { let live = true; realVault(api).status().then((s) => { if (live) setInfo(s); }, () => {}); return () => { live = false; }; }, []);
  if (!info?.apps) return null;
  const row = (label, value, testid) => h(SettingRow, { label, description: value },
    h(Button, { variant: 'secondary', size: 'sm', icon: 'copy', 'data-testid': testid, onClick: () => void copy(api, value) }, t('apps.copy')));
  return h('div', { 'data-testid': 'vault-apps' },
    h(Section, { title: t('apps.title'), description: t('apps.intro') },
      row(t('apps.server'), info.apps, 'apps-server'),
      row(t('apps.email'), info.email, 'apps-email'),
      h('div', { style: { fontSize: 13, color: 'var(--color-muted-foreground)', whiteSpace: 'pre-line' } }, t('apps.steps'))));
}

export function SettingsSection() {
  const api = getApi();
  const t = api.i18n.t;
  const [settings, setSettings] = useState(null);
  useEffect(() => { void loadSettings(api).then(setSettings); }, []);
  if (!settings) return h(Loading, { label: t('app.loading') });
  const change = (next) => {
    setSettings(next);
    saveSettings(api, next).catch(() => api.toast.error(t('error.save')));
  };
  return h('div', { 'data-testid': 'vault-settings' },
    h(Apps, { api }),
    h(Section, { title: t('page.title') },
      h(SettingRow, { label: t('settings.lock'), description: t('settings.lockHint') },
        h(Select, { value: String(settings.lockMinutes), 'aria-label': t('settings.lock'), 'data-testid': 'settings-lock',
          onChange: (v) => change({ ...settings, lockMinutes: Number(v) }),
          options: LOCK_MINUTES.map((m) => ({ value: String(m), label: t('settings.minutes', { count: m }) })) })),
      h('div', null,
        h('div', { style: { fontSize: 14, fontWeight: 500, color: 'var(--color-foreground)' } }, t('settings.generator')),
        h('div', { style: { fontSize: 12, color: 'var(--color-muted-foreground)', margin: '4px 0 10px' } }, t('settings.generatorHint')),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          h(GeneratorOptions, { api, options: settings.generator, set: (c) => change({ ...settings, generator: { ...settings.generator, ...c } }) }),
          h('div', { 'data-testid': 'settings-example', style: { fontSize: 14 } }, h(Coloured, { key: JSON.stringify(settings.generator), value: suggest(settings.generator) }))))));
}
