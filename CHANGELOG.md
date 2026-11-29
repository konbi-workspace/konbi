# Changelog

## 0.3.0 (2026-11-29)

- Tools: import (Bitwarden JSON and CSV, Chrome, Firefox, KeePass), read in the browser;
  export to a password-protected file Bitwarden also imports; password check for weak and
  repeated passwords; delete the vault.
- Files attached to an item, up to 25 MB.
- Earlier passwords of a login.
- Needs `vault-service` 0.3.0 or later.

## 0.2.0 (2026-11-29)

- Passphrases: the generator proposes characters or words of the EFF list.
- Settings → Applications → Extensions → Vault: lock after 1 to 60 minutes, and what the
  generator proposes.
- Tests and packaging run on every push.

## 0.1.1 (2026-11-29)

First vault on konbi's dev server (milestone M0): create, unlock and lock; logins, cards,
identities and notes; folders, favourites, search, one-time codes, Trash; stays open across
a change of app and locks after 15 minutes without use.
