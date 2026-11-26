// SFTPGo for Bulwark Mail (konbi). See SPEC.md.
//
// Every request to SFTPGo goes through the webmail's secret proxy with the
// "sftpgo" credential (an SFTPGo user API key), so the key never reaches the
// plugin. M1: connection and settings (F1). M2: attach from SFTPGo (F2),
// save attachments and messages to SFTPGo (F4). F6: the SFTPGo page.

import { getApi, setApi } from './lib/host.js';
import { emlName } from './lib/save.js';
import { SettingsSection } from './ui/settings-section.js';
import { PluginDialog } from './ui/dialog.js';
import { FilesPage, PAGE_ID } from './ui/files-page.js';

export async function activate(api) {
  setApi(api);
  const t = api.i18n.t;
  await api.ui.setPages([{ id: PAGE_ID, title: t('page.title'), icon: 'cloud' }]);
  await api.ui.setActions('composer-attach-menu', [{ id: 'from-sftpgo', label: t('actions.attach'), icon: 'cloud' }]);
  await api.ui.setActions('attachment-menu', [{ id: 'save-attachment', label: t('actions.saveAttachment'), icon: 'cloud-upload' }]);
  await api.ui.setActions('reader-actions', [{ id: 'save-message', label: t('actions.saveMessage'), icon: 'cloud-upload' }]);
}

/** Host-drawn entries: Attach > From SFTPGo, Save to SFTPGo (attachment or message). */
export async function onAction(api, { surface, actionId, context } = {}) {
  const t = api.i18n.t;
  if (surface === 'composer-attach-menu' && actionId === 'from-sftpgo') {
    const result = await api.ui.openDialog({ title: t('picker.title'), slot: 'plugin-dialog', fill: true, width: 760, extraProps: { view: 'picker', composerId: context?.composerId } });
    const n = Number(result?.attached) || 0;
    if (n) api.toast.success(t(n === 1 ? 'composer.attached_one' : 'composer.attached', { count: n }));
    return;
  }
  let props;
  if (surface === 'attachment-menu' && actionId === 'save-attachment') {
    if (!context?.emailId || !context?.blobId) return;
    props = { kind: 'attachment', emailId: context.emailId, blobId: context.blobId, name: context.name || 'attachment', size: Number(context.size) || 0 };
  } else if (surface === 'reader-actions' && actionId === 'save-message') {
    if (!context?.emailId) return;
    let email = null;
    try { email = await api.email.get(context.emailId); } catch { /* name falls back to "message" */ }
    props = { kind: 'message', emailId: context.emailId, name: emlName(email?.subject), size: 0 };
  } else {
    return;
  }
  const title = props.kind === 'message' ? t('save.titleMessage') : t('save.titleAttachment', { name: props.name });
  const result = await api.ui.openDialog({ title, slot: 'plugin-dialog', width: 640, extraProps: { view: 'save', ...props } });
  if (!result || typeof result.path !== 'string') return;
  try {
    await api.notifications.show({ title: t('save.savedTitle'), body: result.path, tag: 'sftpgo-saved', action: { label: t('save.open'), url: result.url } });
  } catch {
    api.toast.success(t('save.saved', { path: result.path }));
  }
}

// The host calls hooks with the payload only; the api comes from activate().
export const hooks = {
  onAction: (payload) => { const api = getApi(); return api ? onAction(api, payload) : undefined; },
};

export const slots = {
  'settings-section': { component: SettingsSection },
  'plugin-dialog': { component: PluginDialog },
  'app-page': { component: FilesPage },
};
