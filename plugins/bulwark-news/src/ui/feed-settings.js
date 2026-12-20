// What Miniflux keeps for one source: its name and tag, and how its articles are read.
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Button, Field, Input, Loading, Select, SettingRow, Switch } from '@plugin-host/ui';

const RULES = ['hide_lines', 'scraper_rules', 'rewrite_rules', 'blocklist_rules', 'keeplist_rules', 'user_agent'];

export function FeedSettings({ api, client, feed, themes, onSaved, onClose }) {
  const t = api.i18n.t;
  const [form, setForm] = useState(null);
  const [failed, setFailed] = useState(null);
  useEffect(() => {
    let live = true;
    void client.feed(feed).then((f) => { if (live) setForm(f); }, () => { if (live) setFailed('app.failed'); });
    return () => { live = false; };
  }, [client, feed]);
  if (!form) return failed ? h(Alert, { tone: 'error' }, t(failed)) : h(Loading, { label: t('app.loading') });
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const field = (key, props = {}) => h(Field, { key, label: t(`feed.${key}`), description: key === 'title' ? undefined : t(`feed.${key}Hint`) },
    h(Input, { value: form[key], 'aria-label': t(`feed.${key}`), 'data-testid': `feed-${key}`, maxLength: 500, onChange: (e) => set(key, e.target.value), ...props }));
  const toggle = (key) => h(SettingRow, { label: t(`feed.${key}`), description: t(`feed.${key}Hint`) },
    h(Switch, { checked: form[key], 'aria-label': t(`feed.${key}`), onChange: (v) => set(key, v) }));
  const submit = async (e) => {
    e.preventDefault();
    setFailed(null);
    try {
      await client.setFeed({ ...Object.fromEntries(['title', 'theme', 'disabled', ...RULES].map((k) => [k, form[k]])), id: feed });
      await onSaved();
    } catch (error) {
      setFailed(error.code === 'refused value' ? 'feed.refused' : 'app.failed');
    }
  };
  return h('form', { onSubmit: submit, 'data-testid': 'feed-settings', style: { display: 'flex', flexDirection: 'column', gap: 12, padding: '12px 0', borderBottom: '1px solid var(--color-border)' } },
    form.error ? h(Alert, { tone: 'warning' }, form.error) : null,
    form.address ? h('div', { style: { fontSize: 12, color: 'var(--color-muted-foreground)', overflowWrap: 'anywhere' } }, form.address) : null,
    field('title'),
    h(Field, { label: t('add.theme') },
      h(Select, { value: themes.includes(form.theme) ? form.theme : '', 'aria-label': t('add.theme'), onChange: (v) => set('theme', v), options: [{ value: '', label: t('add.noTheme') }, ...themes.map((x) => ({ value: x, label: x }))] })),
    RULES.map((key) => field(key)),
    toggle('disabled'),
    failed ? h(Alert, { tone: 'error' }, t(failed)) : null,
    h('div', { style: { display: 'flex', gap: 8 } },
      h(Button, { type: 'submit' }, t('feed.save')),
      h(Button, { type: 'button', variant: 'ghost', onClick: onClose }, t('common.close'))));
}
