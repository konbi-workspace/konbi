// The Vault's entry in the app bar: a closed padlock, open while the vault is unlocked.
export function showPage(api, unlocked = false) {
  return api.ui.setPages([{ id: 'vault', title: api.i18n.t('page.title'), icon: unlocked ? 'lock-open' : 'lock', keepAlive: true, workspace: 'secu' }]);
}
