// Where the backups go: an SFTP server (this server's key to add there, then the destination's
// key to check) or S3-compatible storage.
import { createElement as h, useEffect, useState } from 'react';
import { Alert, Button, Card, Field, Input, Segmented, ToolbarButton } from '@plugin-host/ui';

const EMPTY = { host: '', port: '22', user: '', path: '', endpoint: '', bucket: '', accessKeyId: '', secretAccessKey: '' };

export function DestinationForm({ api, client, onDone, onCancel }) {
  const t = api.i18n.t;
  const [kind, setKind] = useState('sftp');
  const [value, setValue] = useState(EMPTY);
  const [key, setKey] = useState('');
  const [server, setServer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { client.sshKey().then(setKey).catch(() => setError(t('app.unreachable'))); }, [client]);

  const set = (name) => (e) => {
    setValue((v) => ({ ...v, [name]: e.target.value }));
    if (name === 'host' || name === 'port') setServer(null);
  };
  const field = (name, extra = {}) => h(Field, { label: t(`dest.${name}`), hint: extra.hint },
    h(Input, { value: value[name], onChange: set(name), type: extra.type || 'text', placeholder: extra.placeholder, autoComplete: 'off', 'data-testid': name }));
  const port = Number(value.port);

  const attempt = async (work) => {
    setBusy(true);
    setError(null);
    try { await work(); } catch (e) {
      setError(e.code === 'private address' ? t('dest.private')
        : e.status === 429 ? t('dest.tooMany')
        : e.code === 'running' ? t('dest.running')
        : e.status === 409 && e.code.startsWith('destination refused') ? t('dest.refused', { why: e.code.replace(/^destination refused: /, '').slice(0, 200) })
        : e.status === 409 ? t('dest.noAnswer') : e.status === 400 ? t('dest.invalid') : t('app.unreachable'));
    } finally { setBusy(false); }
  };

  const submit = (e) => {
    e.preventDefault();
    void attempt(async () => {
      if (kind === 'sftp' && !server) { setServer(await client.hostKey(value.host.trim(), port)); return; }
      await client.destination(kind === 'sftp'
        ? { kind, host: value.host.trim(), port, user: value.user.trim(), path: value.path.trim(), hostKey: server.line }
        : { kind, endpoint: value.endpoint.trim(), bucket: value.bucket.trim(), accessKeyId: value.accessKeyId.trim(), secretAccessKey: value.secretAccessKey.trim() });
      onDone();
    });
  };

  const filled = kind === 'sftp' ? value.host && port && value.user && value.path : value.endpoint && value.bucket && value.accessKeyId && value.secretAccessKey;
  return h(Card, { title: t('dest.title'), actions: h(ToolbarButton, { icon: 'x', label: t('common.close'), compact: true, onClick: onCancel }) },
    h('form', { onSubmit: submit, style: { display: 'flex', flexDirection: 'column', gap: 12 } },
      h(Segmented, { label: t('dest.kind'), value: kind, onChange: (k) => { setKind(k); setError(null); }, options: [{ value: 'sftp', label: 'SFTP' }, { value: 's3', label: 'S3' }] }),
      kind === 'sftp'
        ? [h('div', { key: 'h', style: { display: 'flex', flexWrap: 'wrap', gap: 8 } },
          h('div', { style: { flex: '3 1 220px' } }, field('host', { placeholder: 'backup.example.com' })),
          h('div', { style: { flex: '1 1 90px' } }, field('port'))),
        h('div', { key: 'u' }, field('user')),
        h('div', { key: 'p' }, field('path', { hint: t('dest.pathHint'), placeholder: 'konbi' })),
        h('div', { key: 'k', style: { fontSize: 13 } },
          h('div', { style: { marginBottom: 4 } }, t('dest.addKey')),
          h('code', { 'data-testid': 'ssh-key', style: { display: 'block', padding: 8, borderRadius: 8, background: 'var(--color-muted)', wordBreak: 'break-all', userSelect: 'all', fontSize: 12 } }, key)),
        server ? h(Alert, { key: 's', tone: 'info' }, t('dest.check', { fingerprint: server.fingerprint })) : null]
        : [h('div', { key: 'e' }, field('endpoint', { placeholder: 'https://s3.example.com' })),
          h('div', { key: 'b' }, field('bucket')),
          h('div', { key: 'i' }, field('accessKeyId')),
          h('div', { key: 's' }, field('secretAccessKey', { type: 'password' }))],
      error ? h(Alert, { tone: 'danger' }, error) : null,
      h('div', { style: { display: 'flex', gap: 8 } },
        h(Button, { type: 'submit', busy, disabled: !filled }, t(kind === 'sftp' ? (server ? 'dest.confirm' : 'dest.verify') : 'dest.save')),
        h(Button, { variant: 'secondary', onClick: onCancel }, t('common.cancel')))));
}
