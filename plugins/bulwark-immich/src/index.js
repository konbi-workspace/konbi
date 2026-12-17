// Photos for Bulwark (konbi): Immich inside Bulwark. See SPEC.md.
//
// Every request goes through Bulwark's secret proxy with the "immich" credential, each
// person's own Immich key (given automatically by konbi's provisioning service).
// The app (app-page), and mail: attach from Photos, share an album in a message,
// save pictures from a message to Photos. No settings (SPEC F16).

import { getApi, setApi } from './lib/host.js';
import { getConnection, hasSite, serverOf } from './lib/connection.js';
import { createImmich } from './lib/immich.js';
import { mediaAttachments, saveAttachments } from './lib/mail.js';
import { isMedia } from './lib/upload.js';
import { PAGE_ID, openRoute } from './lib/routes.js';
import { EVERY, refreshBadge } from './lib/badge.js';
import { PhotosPage } from './ui/photos-page.js';
import { PluginDialog } from './ui/dialog.js';
import { withCredits } from './ui/credits.js';

export async function activate(api) {
  setApi(api);
  const t = api.i18n.t;
  await api.ui.setPages([{ id: PAGE_ID, title: t('page.title'), icon: 'photo' }]);
  await api.ui.setActions('composer-attach-menu', [{ id: 'from-photos', label: t('actions.attach'), icon: 'photo' }]);
  // Sharing by link needs a site of the server's own.
  const site = hasSite(await serverOf(api));
  if (site) await api.ui.setActions('composer-options-menu', [{ id: 'share-album', label: t('actions.shareAlbum'), icon: 'photo' }]);
  await api.ui.setActions('attachment-menu', [{ id: 'save-to-photos', label: t('actions.saveAttachment'), icon: 'photo' }]);
  await api.ui.setActions('reader-actions', [{ id: 'save-pictures', label: t('actions.savePictures'), icon: 'photo' }]);
  try {
    await api.ui.setActions('command-palette', [
      { id: 'open', label: t('commands.open'), icon: 'photo' },
      { id: 'albums', label: t('commands.albums'), icon: 'photo' },
      ...(site ? [{ id: 'links', label: t('commands.links'), icon: 'link' }] : []),
    ]);
  } catch { /* older host */ }
  // Not awaited: the app must not wait for Immich to start.
  void refreshBadge(api);
  setInterval(() => void refreshBadge(api), EVERY);
}

async function client(api) {
  const conn = await getConnection(api, await serverOf(api));
  return conn ? createImmich(api, conn.origin) : null;
}

function report(api, res) {
  const t = api.i18n.t;
  const parts = [t('upload.done', { count: res.uploaded.length })];
  if (res.duplicates) parts.push(t('upload.duplicates', { count: res.duplicates }));
  if (res.skipped.length) parts.push(t('upload.failed', { count: res.skipped.length }));
  return parts.join(' · ');
}

export async function onAction(api, { surface, actionId, context } = {}) {
  const t = api.i18n.t;
  if (surface === 'composer-attach-menu' && actionId === 'from-photos') {
    const result = await api.ui.openDialog({ title: t('mail.attachTitle'), slot: 'plugin-dialog', fill: true, width: 900, extraProps: { view: 'attach', composerId: context?.composerId } });
    if (result?.action === 'attached') {
      if (result.attached) api.toast.success(t('mail.attached', { count: result.attached }));
      if (result.tooLarge?.length) api.toast.error(t('mail.tooLarge', { count: result.tooLarge.length }));
    }
    if (result?.action === 'link' && result.html) {
      try { await api.composer.replaceSelection(context?.composerId, { html: result.html }); api.toast.success(t('mail.linkInserted')); }
      catch (err) { api.toast.error(err.message); }
    }
    return;
  }
  if (surface === 'composer-options-menu' && actionId === 'share-album') {
    const result = await api.ui.openDialog({ title: t('mail.albumTitle'), slot: 'plugin-dialog', width: 520, extraProps: { view: 'album' } });
    if (result?.action === 'link' && result.html) {
      try { await api.composer.replaceSelection(context?.composerId, { html: result.html }); api.toast.success(t('mail.linkInserted')); }
      catch (err) { api.toast.error(err.message); }
    }
    return;
  }
  if (surface === 'command-palette') {
    await openRoute(api, actionId === 'albums' ? 'albums' : actionId === 'links' ? 'links' : 'photos');
    return;
  }
  if (surface === 'attachment-menu' && actionId === 'save-to-photos') {
    if (!context?.emailId || !context?.blobId) return;
    const att = { blobId: context.blobId, name: context.name || 'attachment', type: context.type || '', size: Number(context.size) || 0 };
    if (!isMedia(att)) { api.toast.error(t('mail.notMedia')); return; }
    const immich = await client(api);
    if (!immich) { api.toast.error(t('dialog.notConnected')); return; }
    try { api.toast.success(report(api, await saveAttachments(api, immich, context.emailId, [att]))); }
    catch (err) { api.toast.error(err.message); }
    return;
  }
  if (surface === 'reader-actions' && actionId === 'save-pictures') {
    if (!context?.emailId) return;
    const immich = await client(api);
    if (!immich) { api.toast.error(t('dialog.notConnected')); return; }
    try {
      const email = await api.email.get(context.emailId);
      const atts = mediaAttachments(email);
      if (!atts.length) { api.toast.error(t('mail.noPictures')); return; }
      api.toast.success(t('mail.saving', { count: atts.length }));
      api.toast.success(report(api, await saveAttachments(api, immich, context.emailId, atts)));
    } catch (err) { api.toast.error(err.message); }
  }
}

// The host calls hooks with the payload only; the api comes from activate().
export const hooks = {
  onAction: (payload) => { const api = getApi(); return api ? onAction(api, payload) : undefined; },
};

export const slots = {
  'settings-page': { component: withCredits(null) },
  'app-page': { component: PhotosPage, fill: true },
  'plugin-dialog': { component: PluginDialog },
};

// Inside the plugin frame, form controls would use the browser's default font.
if (typeof document !== 'undefined' && !document.getElementById('konbi-photos-fonts')) {
  const style = document.createElement('style');
  style.id = 'konbi-photos-fonts';
  style.textContent = 'button,input,select,textarea{font-family:inherit;letter-spacing:inherit}';
  (document.head || document.documentElement).appendChild(style);
}
