// The person's picture, on Settings > Account.
import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Button, Loading, Stack, Text } from '@plugin-host/ui';
import { accountService, errorText } from '../lib/service.js';
import { toSrc } from '../lib/avatars.js';
import { squareJpeg } from '../lib/picture.js';

export function PhotoSection({ api }) {
  const t = api.i18n.t;
  const input = useRef(null);
  const [svc, setSvc] = useState(undefined);
  const [picture, setPicture] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    accountService(api).then(async (s) => {
      if (s) setPicture((await s.avatar()).avatar ?? null);
      setSvc(s);
    }).catch(() => setSvc(null));
  }, []);
  if (svc === undefined) return h(Loading, null);
  if (!svc) return null;
  const save = async (make) => {
    setBusy(true); setMsg(null);
    try {
      const next = await make();
      await svc.setAvatar(next);
      setPicture(next);
      setMsg({ tone: 'success', text: t(next ? 'photo.saved' : 'photo.removed') });
    } catch (err) { setMsg({ tone: 'danger', text: errorText(t, err) }); }
    finally { setBusy(false); }
  };
  const chosen = (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void save(() => squareJpeg(file)); };
  const round = { width: 72, height: 72, borderRadius: '50%', flex: 'none', objectFit: 'cover', background: 'rgba(128,128,128,.2)' };
  return h('div', { style: { padding: '8px 4px' } },
    h(Stack, null,
      h('h2', { style: { font: 'inherit', fontWeight: 600, fontSize: 18, margin: 0 } }, t('photo.title')),
      h(Text, { tone: 'muted' }, t('photo.intro')),
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' } },
        picture ? h('img', { src: toSrc(picture), alt: t('photo.title'), style: round }) : h('div', { style: round, 'aria-hidden': true }),
        h(Button, { variant: 'primary', disabled: busy, onClick: () => input.current?.click() }, t(busy ? 'saving' : 'photo.choose')),
        picture ? h(Button, { variant: 'ghost', disabled: busy, onClick: () => void save(async () => null) }, t('photo.remove')) : null,
        h('input', { ref: input, type: 'file', accept: 'image/*', hidden: true, 'data-testid': 'photo-file', onChange: chosen })),
      msg ? h(Alert, { tone: msg.tone }, msg.text) : null));
}
