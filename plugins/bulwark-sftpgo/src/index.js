// SFTPGo for Bulwark Mail (konbi). See SPEC.md.
//
// Every request to SFTPGo goes through the webmail's secret proxy with the
// "sftpgo" credential (an SFTPGo user API key), so the key never reaches the
// plugin. M1: connection (F1). M2: attach from SFTPGo (F2),
// save attachments and messages to SFTPGo (F4). F6: the SFTPGo page. No settings (F1).

import { getApi, setApi } from './lib/host.js';
import { emlName } from './lib/save.js';
import { linkBlock } from './lib/shares.js';
import { errorText } from './lib/errors.js';
import { shouldOffer } from './lib/offload.js';
import { requestBlock } from './lib/requests.js';
import { refreshCommands } from './lib/commands.js';
import { createElement as h } from 'react';
import { PluginDialog } from './ui/dialog.js';
import { CompressButton } from './ui/compress-button.js';
import { NetworkSettings } from './ui/network-settings.js';
import { FilesPage } from './ui/files-page.js';
import { PAGE_ID, SECTIONS, openRoute } from './lib/routes.js';
import { withCredits } from './ui/credits.js';

export async function activate(api) {
  setApi(api);
  const t = api.i18n.t;
  await api.ui.setPages([{ id: PAGE_ID, title: t('page.title'), icon: 'cloud', keepAlive: true, takesFiles: true }]);
  await refreshCommands(api);
  await api.ui.setActions('composer-attach-menu', [{ id: 'from-sftpgo', label: t('actions.attach'), icon: 'cloud' }]);
  await api.ui.setActions('composer-options-menu', [{ id: 'request-files', label: t('actions.requestFiles'), icon: 'cloud-upload' }]);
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
    if (result?.action === 'links' && Array.isArray(result.links) && result.links.length) {
      const block = linkBlock(t, result.links, api.i18n.getLocale?.());
      try {
        await api.composer.replaceSelection(context?.composerId, { html: block.html });
        api.toast.success(t(result.links.length === 1 ? 'composer.linksInserted_one' : 'composer.linksInserted', { count: result.links.length }));
      } catch (err) {
        api.toast.error(errorText(t, err));
      }
    }
    return;
  }
  if (surface === 'composer-options-menu' && actionId === 'request-files') {
    const result = await api.ui.openDialog({ title: t('request.title'), slot: 'plugin-dialog', width: 560, extraProps: { view: 'request' } });
    if (result?.action !== 'request' || !result.link?.url) return;
    try {
      await api.composer.replaceSelection(context?.composerId, { html: requestBlock(t, result.link).html });
      api.toast.success(t('request.inserted'));
    } catch (err) {
      api.toast.error(errorText(t, err));
    }
    return;
  }
  if (surface === 'command-palette') {
    // "connect": the app shows Connect when not connected.
    await openRoute(api, actionId === 'open-shares' ? SECTIONS.shares : '');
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

/**
 * F3: a file the user attaches in the composer (onBeforeBlobUpload hands over
 * its staged id). From 10 MB on, offer to put it in SFTPGo
 * and add a link instead. Returns the composer's ExternalAttachmentResult, or
 * undefined to attach as usual. Closing the dialog leaves the file out.
 */
export async function offerLargeUpload(api, payload) {
  const fileId = typeof payload === 'string' ? payload : payload?.fileId;
  if (typeof fileId !== 'string' || !fileId) return undefined;
  let file = null;
  try { file = await api.upfiles.get(fileId); } catch { return undefined; }
  if (!(await shouldOffer(api, file))) return undefined;
  const result = await api.ui.openDialog({
    title: api.i18n.t('offload.title'), slot: 'plugin-dialog', width: 560,
    extraProps: { view: 'offload', fileId, name: file.name, size: file.size },
  });
  if (result?.externalAttachment === true && typeof result.html === 'string' && typeof result.text === 'string') {
    return { externalAttachment: true, html: result.html, text: result.text, fileId };
  }
  if (result?.action === 'attach') return undefined;
  return { externalAttachment: true, html: '', text: '', fileId };
}

// The host calls hooks with the payload only; the api comes from activate().
export const hooks = {
  onAction: (payload) => { const api = getApi(); return api ? onAction(api, payload) : undefined; },
  onBeforeBlobUpload: (payload) => { const api = getApi(); return api ? offerLargeUpload(api, payload) : undefined; },
};

export const slots = {
  // Settings > Drive: one's own network folders (F23).
  'settings-page': { component: withCredits((props) => h(NetworkSettings, { ...props, api: getApi() })) },
  'plugin-dialog': { component: PluginDialog },
  // F53: "Compress" beside a heavy picture or PDF of a message being written.
  'composer-attachment-actions': { component: (props) => h(CompressButton, { ...props, api: getApi() }) },
  // fill: the frame takes the whole content area; the app scrolls its own parts.
  'app-page': { component: FilesPage, fill: true },
};

// Inside the plugin frame, form controls would use the browser's default font
// (Arial) instead of Bulwark's: make them inherit it, like the Mail app.
if (typeof document !== 'undefined' && !document.getElementById('konbi-drive-fonts')) {
  const style = document.createElement('style');
  style.id = 'konbi-drive-fonts';
  style.textContent = 'button,input,select,textarea{font-family:inherit;letter-spacing:inherit}';
  (document.head || document.documentElement).appendChild(style);
}
