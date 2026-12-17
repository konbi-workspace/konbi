// Drive's side of the photo editor (SPEC F31; the editor itself is shared/photo-editor): the
// copy goes next to the original, which is never written over, and unsaved changes are
// guarded like the text editor's.

import { createElement as h } from 'react';
import { PhotoEditor } from '../../shared/photo-editor/src/editor.js';
import { editedName } from '../../shared/photo-editor/src/photo.js';
import { SftpgoError, errorText } from '../lib/errors.js';
import { askToLeave, holdUnsaved } from '../lib/leave.js';
import { parentPath } from '../lib/paths.js';
import { planUpload } from '../lib/save.js';

/** `bytes`: the picture's file. `tool`: the editor's (crop, rotate, flip) if opened for one. `onSaved(path)`: the copy's. `onClose()`. */
export function PhotoRetouch({ api, client, connection, path, name, bytes, tool, onSaved, onClose }) {
  const t = api.i18n.t;
  const save = async (out) => {
    try {
      const dest = await planUpload(client, parentPath(path), editedName(name, out.type));
      await client.upload(dest, out.bytes);
      api.toast.success(t('view.saved', { name: dest.split('/').pop() }));
      return dest;
    } catch (err) {
      if (err instanceof SftpgoError) connection.report?.(err);
      throw err;
    }
  };
  return h(PhotoEditor, { api, name, bytes, tool, onSave: save, onSaved, onClose, holdUnsaved,
    askToLeave: () => askToLeave(api, name), errorText: (err) => (err instanceof SftpgoError ? errorText(t, err) : undefined) });
}
