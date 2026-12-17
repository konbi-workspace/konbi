// The plugin's dialog (api.ui.openDialog with slot "plugin-dialog"). The
// `view` prop picks what it shows; each needs a working connection first.

import { createElement as h, useMemo } from 'react';
import { Button, DialogButtons, EmptyState, Loading } from '@plugin-host/ui';
import { getApi } from '../lib/host.js';
import { createClient } from '../lib/client.js';
import { connectionMessage, useConnection } from './connection-ui.js';
import { PickerDialog } from './picker-dialog.js';
import { SaveDialog } from './save-dialog.js';
import { ShareDialog } from './share-dialog.js';
import { OffloadDialog } from './offload-dialog.js';
import { RequestDialog } from './request-dialog.js';
import { UploadDialog } from './upload-dialog.js';
import { ImageDialog } from './image-dialog.js';
import { ShrinkDialog } from './shrink-dialog.js';
import { SignDialog } from './sign-dialog.js';
import { PagesDialog } from './pages-dialog.js';
import { FolderDialog } from './folder-dialog.js';
import { PeopleDialog } from './people-dialog.js';
import { TagEditDialog, TagsDialog } from './tags-dialog.js';

const VIEWS = { picker: PickerDialog, save: SaveDialog, share: ShareDialog, offload: OffloadDialog, request: RequestDialog, upload: UploadDialog, image: ImageDialog, shrink: ShrinkDialog, sign: SignDialog, pages: PagesDialog, folder: FolderDialog, people: PeopleDialog, tags: TagsDialog, tag: TagEditDialog };

/** Not connected (or the key stopped working): say so, offer Connect, keep Cancel in the footer. */
export function ConnectionDialogBody({ api, connection: c, onCancel }) {
  const t = api.i18n.t;
  if (c.status === 'loading') return h(Loading, { label: t('connect.checking') });
  const m = connectionMessage(t, c);
  const canConnect = ['disconnected', 'expired', 'error'].includes(c.status);
  return h('div', null,
    h(EmptyState, {
      icon: 'cloud', title: m.title, description: m.text,
      actions: canConnect ? h(Button, { icon: 'cloud', onClick: () => void c.connect() }, t(c.status === 'expired' ? 'connect.again' : 'connect.button')) : null,
    }),
    h(DialogButtons, { buttons: [{ id: 'cancel', label: t('common.cancel'), variant: 'secondary' }], onClick: () => (c.status === 'waiting' ? c.cancel() : onCancel()) }));
}

export function PluginDialog(props) {
  const api = getApi();
  const connection = useConnection(api);
  const client = useMemo(() => (connection.conn ? createClient(api, connection.conn.origin) : null), [connection.conn?.origin]);
  const View = VIEWS[props.view];
  if (!View) return null;
  if (connection.status !== 'connected' || !client) {
    const cancelled = props.view === 'offload' ? { action: 'attach' } : null;
    return h(ConnectionDialogBody, { api, connection, onCancel: () => props.onResult?.(cancelled) });
  }
  return h(View, { ...props, api, client, report: connection.report });
}
