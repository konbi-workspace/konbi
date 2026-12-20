// "Edit info" on an MP3 (SPEC F38): its tags in a form, under the player. The file is read
// again when the form opens, and written back only if nobody changed it meanwhile.

import { createElement as h, useEffect, useRef, useState } from 'react';
import { Alert, Button, Field, Input, Loading, Row, Stack } from '@plugin-host/ui';
import { UPLOAD_LIMIT } from '../lib/client.js';
import { errorText, SftpgoError } from '../lib/errors.js';
import { FIELDS, readTags, writeTags } from '../lib/id3.js';
import { askToLeave, holdUnsaved } from '../lib/leave.js';
import { baseName, parentPath } from '../lib/paths.js';

export const COVER_LIMIT = 5 * 1024 * 1024;
export const canEditTags = (name) => /\.mp3$/i.test(name);

/** JPEG or PNG, by the file's first bytes; players read little else. */
function pictureType(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  return null;
}

function useAddress(picture) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    const made = picture ? URL.createObjectURL(new Blob([picture.bytes], { type: picture.type })) : null;
    setUrl(made);
    return () => { if (made) URL.revokeObjectURL(made); };
  }, [picture]);
  return url;
}

/** `onSaved(bytes)`: the file as it is now. `onClose`: nothing was written. */
export function TagEditor({ api, client, path, onSaved, onClose }) {
  const t = api.i18n.t;
  const name = baseName(path);
  const [file, setFile] = useState(null);              // {entry, bytes, tags} as read
  const [values, setValues] = useState(null);
  const [cover, setCover] = useState(undefined);       // undefined: unchanged; null: removed
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const picker = useRef(null);
  const shown = useAddress(cover === undefined ? file?.tags.cover ?? null : cover);

  // Moving elsewhere with changes in the form asks first, as for any file (F19).
  const dirty = useRef(false);
  dirty.current = !!values && (cover !== undefined || FIELDS.some((k) => values[k] !== file.tags[k]));
  useEffect(() => holdUnsaved({ dirty: () => dirty.current, ask: () => askToLeave(api, name) }), []);

  const current = async () => (await client.list(parentPath(path), { fresh: true })).find((e) => e.path === path);
  const say = (err) => (err instanceof SftpgoError ? errorText(t, err) : err.message);

  useEffect(() => {
    let live = true;
    (async () => {
      const entry = await current();
      if (!entry) throw new SftpgoError('not_found');
      if (entry.size > UPLOAD_LIMIT) throw new Error(t('tags.tooLarge'));
      const bytes = await client.download(entry, { limit: UPLOAD_LIMIT });
      let tags;
      try { tags = readTags(bytes); } catch { throw new Error(t('tags.unreadable')); }
      if (!live) return;
      setFile({ entry, bytes, tags });
      setValues(Object.fromEntries(FIELDS.map((k) => [k, tags[k]])));
    })().catch((err) => { if (live) setError(say(err)); });
    return () => { live = false; };
  }, [path]);

  const pick = async (chosen) => {
    if (!chosen) return;
    const bytes = new Uint8Array(await chosen.arrayBuffer());
    const type = pictureType(bytes);
    if (!type) { setError(t('tags.notPicture')); return; }
    if (bytes.length > COVER_LIMIT) { setError(t('tags.coverTooLarge')); return; }
    setError(null); setCover({ bytes, type });
  };

  const changes = () => {
    const out = Object.fromEntries(FIELDS.filter((k) => values[k] !== file.tags[k]).map((k) => [k, values[k]]));
    if (cover !== undefined && !(cover === null && !file.tags.cover)) out.cover = cover;
    return out;
  };

  const save = async () => {
    const made = changes();
    if (!Object.keys(made).length) { onClose(); return; }
    setBusy(true); setError(null);
    try {
      const now = await current();
      if (!now || now.modified !== file.entry.modified || now.size !== file.entry.size) throw new Error(t('tags.changed'));
      const bytes = writeTags(file.bytes, made);
      if (bytes.length > UPLOAD_LIMIT) throw new Error(t('tags.tooLarge'));
      await client.upload(path, bytes);
      api.toast.success(t('view.saved', { name }));
      onSaved(bytes);
    } catch (err) {
      setError(say(err));
      setBusy(false);
    }
  };

  const cancel = h(Button, { variant: 'secondary', onClick: onClose, disabled: busy }, t('common.cancel'));
  const box = { flex: 1, minHeight: 0, overflow: 'auto', width: '100%', maxWidth: 520, margin: '0 auto', padding: 12, boxSizing: 'border-box', textAlign: 'start' };
  if (!values) {
    return h('div', { style: box }, error
      ? h(Stack, { gap: 3 }, h(Alert, { tone: 'danger', icon: 'alert-triangle' }, error), h(Row, null, cancel))
      : h(Loading, { label: t('editor.loading') }));
  }
  const input = (key) => h(Field, { key, label: t(`tags.${key}`) },
    h(Input, { value: values[key], disabled: busy, autoComplete: 'off', onChange: (e) => { const v = e.target.value; setValues((all) => ({ ...all, [key]: v })); } }));
  return h('form', { style: box, 'data-testid': 'drive-tags', onSubmit: (e) => { e.preventDefault(); if (!busy) void save(); } },
    h(Stack, { gap: 3 },
      FIELDS.map(input),
      h(Row, null,
        shown ? h('img', { src: shown, alt: t('tags.cover'), 'data-testid': 'drive-tag-cover', style: { width: 72, height: 72, objectFit: 'cover', borderRadius: 8 } }) : null,
        h(Button, { variant: 'secondary', size: 'sm', icon: 'upload', disabled: busy, onClick: () => picker.current?.click() }, t(shown ? 'tags.replaceCover' : 'tags.addCover')),
        shown ? h(Button, { variant: 'secondary', size: 'sm', icon: 'trash', disabled: busy, onClick: () => setCover(null) }, t('tags.removeCover')) : null,
        h('input', { ref: picker, type: 'file', accept: 'image/jpeg,image/png', hidden: true, 'data-testid': 'drive-tag-file', onChange: (e) => { const f = e.target.files?.[0]; e.target.value = ''; void pick(f); } })),
      error ? h(Alert, { tone: 'danger', icon: 'alert-triangle' }, error) : null,
      h(Row, null, cancel, h(Button, { type: 'submit', icon: 'device-floppy', busy, disabled: busy }, t('editor.save')))));
}
