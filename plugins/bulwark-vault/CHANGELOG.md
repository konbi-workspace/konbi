# Changelog

## 1.4.2

- The side menu's entries have their icons back; only the section headings are words only.

## 1.4.1

- The side menu's first level is words only; the levels under it keep their icons.

## 1.4.0

- On a phone, one header: the webmail’s takes the view’s title, buttons and menus (needs konbi88).

## 1.3.2 (2026-12-13)

- The Vault's icon in the app bar is an open padlock while the vault is unlocked.

## 1.3.1 (2026-12-12)

- Left menu 256 px wide, as Mail and Calendar.

## 1.3.0 (2026-12-11)

- Vault's settings show what to type in a Bitwarden app (server address, email), where the server lets those apps in.

## 1.2.0 (2026-12-10)

- Credits in Settings: the software this app is built on, with licences and sources.

## 1.1.0 (2026-12-10)

- Vault is the first screen of the webmail's SECU side (konbi-bulwark's CORE / SECU list). On a
  webmail without sides it stays in the app bar with the other apps.

## 1.0.0 (2026-11-29)

- Account: change the master password and the key derivation rounds; two-step sign-in with
  an authenticator app and a recovery code; move the vault to a changed konbi address.
  "Your phrase" and "Delete your vault" are there too; Tools keeps check, import, export.
- French and German.
- Items marked "ask for the master password again" now ask.
- Fixed, from the security review ([docs/SECURITY-REVIEW.md](docs/SECURITY-REVIEW.md)): a
  lock during a download could leave decrypted items in memory; absurd derivation settings
  from a server are refused.
- Fixed: making the window narrow or wide no longer loses what is being typed.
- Needs `vault-service` 1.0.0.

## 0.4.0 (2026-11-29)

- Shared vaults: the named owner sets one up; people are added, then confirmed by an owner
  who compares their fingerprint phrase; collections with read or edit access; moving an
  item in; changing an item's collections.
- A second owner is asked for before a shared vault is used.
- Owners are shown who left konbi and what they could open, and the same after removing
  someone.
- Your own phrase under Tools.
- Needs `vault-service` 0.4.0 or later, and `VAULT_OWNER` set in the stack.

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
