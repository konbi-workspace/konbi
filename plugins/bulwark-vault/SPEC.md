# bulwark-vault: specification

A **Vault** app inside Bulwark: passwords, cards, identities, secure
notes and one-time codes, personal and shared by a team, in konbi's design.
[Vaultwarden](https://github.com/dani-garcia/vaultwarden) 1.37.5 stores the data,
encrypted; the screens and the encryption are a Bulwark plugin.

Written from reading the source of Vaultwarden `1.37.5` and of `konbi-bulwark`, then built
(section 15 says how far). Statements marked *(to prove)* were checked in milestone M0.
lip delegated the open decisions on 2026-11-29 ("you can juge yourself"): the proposed
answers of section 18 stand until lip says otherwise (wiki decision 116).

Status (2026-11-30): **1.0.0 on konbi's dev server**, merged into `main`. M1 and M3 to M5
are closed; M2's own test is daily use. **Test data only** until backups leave the server
(konbi/infra#3). Not done: Argon2id (#7) and M6 (#22).

Asked by lip, 2026-11-29: "let's integrate a password vault into our stack", then "go on
on full spec and milestone".

## 1. Goal and rules

A person keeps their passwords in konbi, finds them next to Mail and Drive, and shares
some with their team or project without sending them in a message.

- **Bulwark's design comes first** (lip): same UI kit, colours, spacing, layouts, light
  and dark themes, phone layout. Selecting an item opens it beside the list, as Mail does.
- **Secrets are readable only in the browser.** Encryption and decryption happen in the
  plugin. No konbi service ever receives the master password, an encryption key or a
  stored secret in clear.
- **Everything inside the plugin.** Vaultwarden's own web pages are switched off.
- **The Bitwarden data format is kept**, so the data stays readable by Bitwarden's own
  clients: they can be offered later (M6), and konbi is not tied to this plugin.
- **No new public address** without lip's agreement. Until M6 nothing of the vault is
  reachable from outside except through the webmail.
- **Bulwark's checks stay as they are.** The plugin runs in the ordinary sandbox, passes
  the upload check unchanged, and asks no privileged access.
- Languages: English, French, German.

**What this does not do before M6:** fill passwords into other websites, or work on a
phone's password screen. A webmail page can't do that; it takes a browser extension or a
phone app, which need the vault at a public address.

## 2. Facts that shape the design

From the source (Vaultwarden `1.37.5`; `konbi-bulwark` in this repository's sibling).

| Fact | Consequence |
|---|---|
| Vaultwarden speaks Bitwarden's API; it stores ciphertext it cannot read. AGPL-3.0 | The server is used unmodified |
| Bulwark's plugin proxy drops the `Authorization` and `Cookie` headers a plugin sets, and adds the plugin's stored key itself (`lib/plugin-secrets/proxy.ts`) | A service of ours sits in front: the proxy signs in to it with a konbi key; the plugin passes the vault's session in a header of its own (6.1) |
| The proxy treats a `401` as a revoked konbi key: it drops it, asks for a new one and sends the request again (`keyRefused`) | Our service never passes Vaultwarden's `401` on: it answers `403` |
| The proxy drops `X-Forwarded-*` and `X-Real-IP` | Vaultwarden would see one address for everyone and share its sign-in limit; our service names a separate address per person (`IP_HEADER`) *(to prove)* |
| A plugin page is kept while its own path changes, and destroyed when the person opens another app (`plugin-pages-host.tsx`) | As Bulwark is, the vault locks on every change of app (5.4) |
| A plugin's background frame and page frames are separate and share only the host's storage | Keys stay in the page's memory; they can't be handed to another frame safely |
| Sandbox: opaque origin, `connect-src 'self'`, clipboard writing only, forms can't post, WebAssembly allowed through `unsafe-eval` | WebCrypto does the encryption; the clipboard can't be read back |
| With `SIGNUPS_ALLOWED=false` and no mail set up, an address invited through the admin API can still register (`register()`) | Accounts are created for konbi members only, with sign-up closed |
| `SIGNUPS_DOMAINS_WHITELIST`, if set, **overrides** closed sign-up | It stays empty |
| With `SSO_ONLY=true` the password sign-in is refused | `SSO_ONLY` stays off |
| Account recovery by an organisation is refused while mail is off, and turning mail on changes how an invited person registers | Recovery and the simple account creation exclude each other as they are (5.6) |
| Creating an organisation can be limited to named addresses (`ORG_CREATION_USERS`) | Only the vault's owner creates shared vaults |
| A save from an out-of-date copy of an item is refused, but only when the server's copy is at least 2 seconds newer | The plugin reloads and says so instead of overwriting; two saves within 2 seconds of each other can still overwrite, so the plugin saves one item at a time |
| `vaultwarden backup` writes a consistent copy of its SQLite database | Used by the stack's backup |

## 3. Architecture

```
 browser                      server (internal network only)
┌─────────────────────┐
│ Vault plugin        │   Bulwark plugin proxy       vault-service        vaultwarden
│ (sandboxed frame)   │──▶ adds the konbi key ──▶  who is it? allowed?  ──▶ stores
│ keys, encryption,   │                             creates accounts        ciphertext
│ screens             │   Bulwark ── /provision ──▶ stops leavers ──admin──▶
└─────────────────────┘                             └── LLDAP (read only)
```

| Part | Where | Does | Holds |
|---|---|---|---|
| Vault plugin | this repository | screens, key derivation, encryption, decryption | keys in memory while unlocked; nothing on disk |
| `vault-service` | `konbi/infra`, `stack/vault-service` | gives the plugin its key; checks every request; creates accounts; disables leavers | Vaultwarden admin token, a read-only directory user, hashes of the keys it issued |
| `vaultwarden` | `konbi/infra`, official image | accounts, items, folders, shared vaults, attachments | ciphertext, account addresses |

`vault-service` is its own container from the start, following the proposed rule "one
service per app" (wiki decision 110): it holds only the vault's access.

## 4. Deployment

- `vaultwarden`: image `vaultwarden/server:1.37.5` (pinned), no published port, volume
  `vaultwarden-data`, memory limit 256 MB *(to measure in M0)*.
- `vault-service`: Python, no published port, volume `vault-service-state`, memory limit
  128 MB.
- Bulwark: `PLUGIN_PROVISION` gains `vault/service` → `vault-service`'s `/provision`,
  with a secret of its own (section 10).
- No Caddy route, no Authelia rule, no new port.

Vaultwarden settings:

| Setting | Value | Why |
|---|---|---|
| `DOMAIN` | the internal address | used in links it builds |
| `SIGNUPS_ALLOWED` | `false` | accounts come from `vault-service` |
| `SIGNUPS_DOMAINS_WHITELIST` | unset | see section 2 |
| `INVITATIONS_ALLOWED` | `false` | no inviting of unknown addresses |
| `ORG_CREATION_USERS` | `VAULT_OWNER`, else `none` | shared vaults have one creator |
| `ADMIN_TOKEN` | random, stored as an Argon2 hash | used by `vault-service` only |
| `WEB_VAULT_ENABLED` | `false` | everything is in the plugin |
| `ENABLE_WEBSOCKET`, `PUSH_ENABLED` | `false` | the proxy has no WebSocket; push goes through Bitwarden's cloud |
| `SENDS_ALLOWED` | `false` | "Send" makes public links |
| `EMERGENCY_ACCESS_ALLOWED` | `false` | needs mail, not offered |
| `DISABLE_ICON_DOWNLOAD` | `true` | no request to a website tells it, or anyone, who has an account there |
| `PASSWORD_HINTS_ALLOWED`, `SHOW_PASSWORD_HINT` | `false` | a hint weakens the password |
| SMTP, SSO | unset | 5.6, M6 |

Settings saved from Vaultwarden's admin page override these; `vault-service` never saves
any, and nobody else can reach that page.

**Backup** (infra `scripts/backup-vault.sh`, while it runs): the database
(`vaultwarden backup`), `rsa_key.pem` and the attachments in one encrypted file; the vault's
lines of `.env` and `vault-service`'s state in another. Both use `VAULT_BACKUP_PASSPHRASE`,
which must also be kept off the server. `scripts/restore-vault.sh` opens and checks both
before it replaces anything. `tests/run_vault_restore.sh` restores into a throwaway stack
and finds the account, its item, a stored file and the owners there. Not decided: a
schedule, and where the copies go.

## 5. Accounts and access

### 5.1 Who

Everyone in the `konbi` group, one account each, under their konbi mail address.

### 5.2 Creating a vault

1. The person opens Vault. The plugin asks `vault-service` for the state of **their own**
   account: none, ready or disabled.
2. None: the screen "Create your vault" asks for a **master password** twice. At least 12
   characters, with a strength indication. It says plainly: it is not the konbi password,
   nobody at konbi can see it or recover it, forgetting it loses the vault.
3. The plugin derives the keys, makes the account's key pair and sends only what the
   server may keep (section 7).
4. `vault-service` invites the key owner's address through the admin API, then registers
   the account with the plugin's data. A request naming any other address is refused.

A creation that fails half way can leave an account without a password that can neither be
invited again nor register: `vault-service` deletes it (only when it has no password and no
item) and starts over *(to prove)*.

### 5.3 Unlocking

Master password → sign-in key derived in the browser → Vaultwarden session → the vault is
downloaded and decrypted in memory. Wrong password: one message, and Vaultwarden's rate
limit applies per person. The session needs both the konbi sign-in (the key the proxy
adds) and the master password.

A random device identifier is kept in the plugin's storage; it is not a secret.

### 5.4 Locking

Locking forgets the keys, the session and every decrypted value. It happens on **Lock**,
after 15 minutes without use (setting: 1 to 60), on sign-out, on reload and when the tab
is closed. Nothing survives it, and there is no offline use.

**Changing app doesn't lock.** The page asks to be kept loaded (`keepAlive`, webmail
konbi21), so it is there, still open, on return. Time spent in another app counts as time
without use; out of sight the page asks the server nothing, and on return it locks at once if
the time has passed, or else checks for changes. Signing out, switching account and the
webmail's own app lock drop the page. On an older webmail every change of app locks.

### 5.5 Leaving

Every 5 minutes `vault-service` compares the vault's accounts with the `konbi` group. An
account whose person is no longer in it is **disabled**, which ends its sessions; it is
enabled again if they return. Nothing is deleted automatically: deleting is an
administrator's act (as for the other apps, still undecided platform-wide).

Disabling removes access to the server, not what the person already saw. From M4 an
administrator gets the list of shared items the leaver could open, to change them.

### 5.6 A forgotten master password

Proposed for 1.0: **no recovery**. An administrator deletes the account with a script of
the stack, and the person starts again: personal items are lost, shared ones stay with
their vault. The plugin offers no deletion without the master password, so a stolen konbi
session can't destroy a vault. The creation screen advises writing the master password on
paper and keeping it safe.

The alternative, recovery by an administrator, lets administrators take over accounts,
needs mail set up in Vaultwarden and a different account creation. It is looked at again
with shared vaults (M4) if lip wants it.

### 5.7 An address change

The address is part of the key derivation: changing it in the directory does not move the
vault. `vault-service` remembers which account belongs to which person, so they still open
it under the old address. The Account screen then offers to **move the vault to the new
address**: it asks for the master password, wraps the account key anew and locks the vault.
`vault-service` allows no other address than the one the directory gives that person.

Which person is asking: the webmail names the signed-in account. A name with `@` is looked
up as a member's address (never cut at the `@`).

## 6. How data moves

### 6.1 Requests

Browser → `/api/plugin-proxy` → `vault-service` → Vaultwarden.

- `Authorization`: the konbi key, added by Bulwark; says **who** is asking.
- `X-Vault-Token`: the Vaultwarden session, set by the plugin; `vault-service` turns it
  into Vaultwarden's `Authorization`.
- Both must name the same person: the account in the session must be the one recorded for
  the key's owner. Vaultwarden checks the session's signature itself.

`vault-service` forwards **only listed routes**; anything else is `404`. The admin API is
never reachable through it.

| Route | From |
|---|---|
| `GET /me`, `POST /register` | M1 |
| `POST /identity/accounts/prelogin`, `POST /identity/connect/token` (password and refresh; the user name must be the caller's) | M1 |
| `GET /api/sync`, `GET /api/accounts/revision-date` | M1 |
| items: create, read, change, trash, restore, delete; folders | M2 |
| import; attachments; delete my vault (with the master password) | M3 |
| shared vaults: public key of an account; organisations (create, delete), members (list, add, confirm, change, remove), collections; items created in, moved into and between collections. `GET /people` (konbi's people and their vault, for owners and the named creator only) | M4 |
| master password and key derivation change, two-step sign-in | M5 |

### 6.2 Freshness

The plugin asks for the revision date when the page gets focus and every 60 seconds while
open, and downloads again only when it changed. Bulwark's proxy allows 300 requests a
minute per person and plugin; an import goes as one request.

### 6.3 Limits

Attachments up to 25 MB (setting). Item icons are drawn from the item's name and type.

## 7. Encryption

The plugin implements the Bitwarden format on the browser's WebCrypto, in one small
module (`src/crypto/`). No Bitwarden code is included.

| Value | How it is made | Leaves the browser |
|---|---|---|
| Master password | typed | never |
| Master key (32 bytes) | PBKDF2-SHA256 of the password, salted with the lower-cased address, 600,000 rounds; or Argon2id | never |
| Sign-in hash | one more PBKDF2 round of the master key with the password | yes: the server hashes it again and stores that |
| Stretched key (64 bytes) | HKDF-expand of the master key: one half encrypts, one half authenticates | never |
| Account key (64 random bytes) | encrypts the person's data | only encrypted by the stretched key |
| Key pair (RSA 2048) | receives shared vaults' keys | public part clear; private part encrypted by the account key |
| Shared vault key (64 random bytes) | encrypts that vault's items | only encrypted to each member's public key (RSA-OAEP) |
| Item fields | AES-256-CBC, then HMAC-SHA256 over IV and ciphertext; an item may have its own key | encrypted |

*(To prove, P1: every format above, including the RSA variant, against Bitwarden's
official command-line client in both directions. The table comes from Bitwarden's
published description and must not be relied on before that.)*

Rules: the authentication code is verified before anything is decrypted; derivation
settings weaker than 600,000 PBKDF2 rounds (or the matching Argon2id minimum) are refused,
so a tampered server can't ask for an easy hash; random values come from
`crypto.getRandomValues`; nothing secret is logged, stored or put in an
address; an item that fails to decrypt is shown as unreadable and left untouched.

Argon2id is not part of WebCrypto: it takes a WebAssembly build in the plugin (P5). New
accounts use PBKDF2 unless P5 shows Argon2id fits; the plugin must read whatever an
account is set to.

**What the server can still see:** account addresses, how many items each has and their
type, which folder or collection they are in (names encrypted), favourites, whether an item
asks for the master password again, dates (created, changed, trashed), sizes of
attachments, who belongs to which shared vault. Checked against the database of the dev
server: names, user names, passwords, addresses and notes are not readable there (infra
`tests/check_vault_database.py`).

## 8. Screens

The app bar's icon is a closed padlock, and an open one while the vault is unlocked (1.3.2).

Three panes, as Mail; stacked on a phone.

- **Left:** All items, Favourites; Logins, Cards, Identities, Notes; folders; shared
  vaults (M4); Trash; Lock at the foot.
- **Middle:** search, then the list: name, user name or website, a type icon. New item.
- **Right:** the item. Secrets hidden until revealed; a copy button on each value; the
  one-time code with its countdown; edit in place of the reading view.
- **Password generator:** opens under the password field being edited: characters (length
  and sets) or words of the EFF list (count, separator, capitals, a digit). It is not a dialog: Bulwark draws each dialog in a frame of
  its own, which can't be handed a secret.
- **Locked:** one centred field, the person's address, nothing of the vault behind it.
- **Create:** the master password twice, an indication of strength, and the warning that
  it can't be recovered, which has to be ticked.
- **Confirmations** (delete forever, delete a folder) are asked inside the page.
- **Account** (in the left pane): master password and rounds, two-step sign-in, the move to
  a changed address, the person's phrase, deleting the vault. These need the open vault, so
  they are here and not under Settings, whose frame has no keys.
- **Settings:** under Settings → Applications → Extensions → Vault (lock time, defaults
  of the generator).

M0 shows the first screens with sample data for lip to judge, before anything is built
on them. They come from a separate **preview build** (`npm run preview`), named "Vault
(preview)" and saying on every screen that nothing is saved. The normal build contains no
sample data, and the build fails if it does.

## 9. Features by milestone

| | Features |
|---|---|
| M1 | create, unlock, lock; the empty app; read the items there are |
| M2 | logins, cards, identities, notes; custom fields; folders; favourites; search; reveal and copy; generator; one-time codes; trash and restore; auto-lock; phone layout |
| M3 | import (Bitwarden JSON, CSV of Chrome, Firefox, KeePass), read in the browser; encrypted export; attachments; password history; weak and reused passwords; delete my vault |
| M4 | shared vaults with collections per team and project; roles (read, edit, manage); invite and confirm; move an item to a shared vault; what a leaver could open |
| M5 | change master password and key derivation; two-step sign-in; address change; French and German; security review; upgrade routine; 1.0 |
| M6 | browser extension and phone apps (Bitwarden's), autofill, sign-in through Authelia; **only if lip opens a public address** |

Not planned: Bitwarden "Send", emergency access, website icons, a check of passwords
against public leak lists (it needs an outside service; ask first), passkeys (looked at
with M6).

### The account (M5)

- **Master password:** the current one, then a new one (same rules as at creation) and/or
  another number of rounds (600,000, 1,000,000 or 2,000,000). The account key stays and is
  wrapped anew; every session ends and the vault locks.
- **Two-step sign-in:** an authenticator app (time-based codes). The key is shown as text
  and as a setup link to copy (no picture to scan). It is on only after a first code is
  accepted, and a recovery code is then shown. At unlock the code is asked after the
  password; "don't ask on this browser" skips it for 30 days. The recovery code signs in
  once and turns two-step sign-in off. E-mail codes and security keys are not offered
  (no mail in Vaultwarden; the plugin's sandbox).
- **An item marked "ask for the master password again"** (from an import) is drawn only
  after it has been typed.

### Shared vaults (M4)

- The person named in `VAULT_OWNER` creates the shared vault in the plugin (name proposed:
  "konbi"), with its first collection. Its key and key pair are made in their browser; the
  key is encrypted to their own public key, which the plugin works out from their private
  key and never takes from the server.
- A **second owner** is asked for: until there are two, only owners can be added and no
  item can be put in, so that one forgotten master password doesn't lose the shared vault.
- Roles: **owner** (every item; people, collections, deleting the vault) or **member** with
  **read** or **edit** access per collection. There is no manager of a single collection.
- Only people who have created their own vault can be added.
- Adding takes two steps, by design: the owner adds the person, who then **waits**; an owner
  **confirms** them after comparing their **fingerprint phrase** (five words, the same as
  Bitwarden's clients show), which both see in their Vault. Confirming encrypts the shared
  key to the very public key the phrase was computed from. No server can do it, because no
  server has the key.
- **Move:** a personal item is encrypted again for the shared vault (history, files,
  passkeys and anything else on it) and leaves the personal vault. It can't be moved back
  in this version.
- **Leaving:** owners are shown who left konbi (or whose vault is disabled) with the items
  they could open, and keep that list after removing someone. The shared key is **not**
  changed on removal: what the person already saw stays known, and the passwords are what
  to change.
- Collections follow teams and projects by hand. Following the directory and the Projects
  app automatically is not done.

## 10. Changes to konbi-bulwark

| Change | Needed for |
|---|---|
| `PLUGIN_PROVISION` entry for `vault/service` (configuration) | M1 |
| A provisioning secret of its own for a service. Today one secret signs every request: a service holding it could ask the others for anyone's key | M1 |
| Keep a plugin page alive, hidden, for a limited time, for pages that ask (proposed) | 5.4, M2 |

## 11. Configuration

| Variable | Of | Meaning |
|---|---|---|
| `VAULT_ADMIN_TOKEN` | `vault-service` | Vaultwarden's admin token (its hash goes to Vaultwarden) |
| `VAULT_PROVISION_SECRET` | `vault-service`, Bulwark | signs key requests for the vault only (section 10) |
| `VAULT_LLDAP_PASSWORD` | `vault-service` | read-only directory user `konbi-vault` |
| `VAULT_MEMBER_GROUP` | `vault-service` | `konbi` |
| `VAULT_OWNER` | `vault-service`, Vaultwarden | the konbi mail address of who may create the shared vault; empty: nobody |

The separate secret is the part of step 2 of the services split (wiki page Services) that
the vault needs first. Secrets are generated by the stack's setup script and never
committed.

Plugin settings: lock time (default 15 minutes), attachment size.

## 12. Behaviour and errors

| Case | What the person sees |
|---|---|
| Wrong master password | "That password doesn't open this vault"; nothing else about the account |
| Too many tries | wait, with the time |
| Session ended or account disabled | the locked screen, with the reason |
| `vault-service` or Vaultwarden down | "Vault isn't reachable"; Mail and the other apps are unaffected |
| Wrong code at the second step | "That code isn't right"; the password stays filled in |
| Item changed elsewhere meanwhile | the newer version is loaded; the person's edit is kept on screen to apply again |
| An item can't be decrypted | listed as unreadable; never overwritten |
| Not in `konbi` | "Vault isn't available for your account" |

## 13. Security

| Threat | What protects, and what doesn't |
|---|---|
| Database or backup stolen | Contents are encrypted. They are as safe as the master password: hence the length rule and slow derivation |
| Server administrator | Sees the metadata listed in 7, not contents. Can delete or disable accounts |
| **Webmail broken into** (the server, or script injected into the page) | **Not protected.** Whoever controls the code the browser loads can capture the master password at the next unlock. This is true of any web vault; an installed app (M6) narrows it |
| Another plugin | An ordinary plugin runs in its own sandbox and can't read the Vault page. A plugin given privileged access can reach the whole webmail page: install none that isn't trusted |
| konbi session stolen | Gives only encrypted data after the master password; without it, nothing but attempts, which are rate limited |
| `vault-service` broken into | It can create, disable and delete accounts, and sees sessions and sign-in hashes passing through, so it could download encrypted data; it cannot decrypt it. The plugin refuses weakened derivation settings (7). It runs without published ports, with only the vault's access |
| Same password for konbi and the vault | The webmail handles the konbi password, so the separation would be lost. The screens say so; it can't be enforced |
| Clipboard | A copied secret stays until something replaces it; the plugin overwrites it after 30 seconds when the browser allows *(to prove)* |
| Memory of an unlocked tab | Keys are in it. Auto-lock limits how long |

Logs hold person, route and result: never bodies, tokens or item names.

The written review made before 1.0, what it fixed and **what stays knowingly**:
[docs/SECURITY-REVIEW.md](docs/SECURITY-REVIEW.md). It is not an independent audit, and
none is planned (open question 8).

## 14. Code and upgrades

```
bulwark-vault/
  manifest.json            plugin "vault"
  src/crypto/              the format of section 7, no UI, no network
  src/api/                 requests through the proxy
  src/model/               items, folders, search, passwords, one-time codes
  src/lib/                 the open vault: real (session.js) or sample (preview build)
  src/ui/                  screens on @plugin-host/ui
  test/                    vectors, model, screens
  scripts/                 build, package
```

- Dependencies: as few as possible; none for the encryption except, if P5 says so,
  Argon2id.
- Upgrades of Vaultwarden: pinned tag. Read the release notes, then infra
  `scripts/upgrade-vaultwarden.sh <tag>`: backup, Bitwarden's client against the new
  release, the backup restored into a throwaway stack running it; with `--apply` it changes
  the tag, restarts and checks the services. Way back: restore that backup under the old
  tag. Security fixes are taken at once.
- Bitwarden is introducing a newer account format. The plugin refuses to open an account
  it doesn't understand rather than guess.

## 15. Milestones

| M | Content | Done when |
|---|---|---|
| **M0 Proofs** | P1 encryption in the sandbox; P2 the path through Bulwark; P3 account life; P4 staying unlocked; P5 Argon2id; P6 first screens | each is shown working on the dev stack or has a stated replacement; lip judges the screens and says go or no-go |
| **M1 Base** | stack services, `vault-service`, backup and restore, plugin shell, create, unlock, lock, CI | alice and bob each create and unlock their vault and can't reach each other's; a restore works |
| **M2 Personal vault** | section 9 | a person keeps their daily passwords in it with no other tool |
| **M3 Moving in** | section 9 | an export from a browser and from Bitwarden imports with matching counts, and an export reads back |
| **M4 Shared vaults** | section 9 | alice shares a login with a team; a non-member never receives it; a leaver loses access |
| **M5 Finish, 1.0** | section 9 | the review's findings are closed; every feature of 1 to 4 is checked in the three languages |
| **M6 Apps and autofill** | section 9 | a browser extension and a phone fill a password from the same vault. Starts only on lip's agreement to a public address |

No dates: M0 gives the first basis for an estimate.

M0's proofs:

| | Shows | If it fails |
|---|---|---|
| P1 | a plugin creates an account, unlocks and saves an item; Bitwarden's command-line client (a test tool in a throwaway container) reads it, and the other way round | stop: without the format there is no product |
| P2 | requests go through the proxy to `vault-service`; one person can't use another's session; the sign-in limit is per person; a `401` never reaches Bulwark | adapt `vault-service`, or a `konbi-bulwark` change |
| P3 | account created with sign-up closed; a half-made account recovers; a leaver is disabled and returns | create accounts another way, e.g. with mail on |
| P4 | the page stays unlocked across a change of app, and locks on time | the vault locks on every change of app |
| P5 | Argon2id: size in the bundle, time on a phone, accepted by the upload check unchanged | PBKDF2 only; accounts set to Argon2id are refused with an explanation |
| P6 | locked screen, list and item with sample data, light, dark and phone | redesign before M1 |

Results on the dev server, 2026-11-29:

| | Result |
|---|---|
| P1 | **shown**: 20 of 20 checks against Bitwarden's command-line client, both ways (`scripts/interop/run.sh`) |
| P2 | **shown**: 23 live checks of `vault-service` (infra `tests/check_vault_service.py`) and the app through the proxy (`tests/e2e_vault.py`, 16 checks) |
| P3 | **shown**: sign-up closed, a half-made account recovers, a leaver is disabled and returns (same live checks) |
| P4 | **shown**: stays unlocked across a change of app; the browser's clock moved forward shows use restarting the 15 minutes, the lock on screen and out of sight, and locked on return (`tests/e2e_vault_lock.py`, 7 checks) |
| P5 | **not tried**: the fallback applies. Accounts the app creates use PBKDF2; accounts set to Argon2id are refused with an explanation |
| P6 | **shown** and judged good by lip (2026-11-29): 16 screen checks, light, dark and phone (`tests/e2e_vault_preview.py`) |

Done (2026-11-29, on dev):

| | |
|---|---|
| M1 | alice and bob each create and unlock a vault and see nothing of the other's (infra `tests/e2e_vault_two.py`); a restore works; CI on every push |
| M2 | everything of section 9, with passphrases and the settings (lock time, generator); phone layout shown in the preview checks |
| M3 | everything of section 9: an import from a browser's file and an export that imports back, in the browser (infra `tests/e2e_vault_moving.py`); files, import and protected exports both ways with Bitwarden's command-line client |
| M4 | alice shares a login with bob, who reads it; read access doesn't write; someone who left is shown with what they could open and loses access when removed (infra `tests/run_vault_shared.sh`, 22 checks). Against Bitwarden's command-line client: the same fingerprint phrases, the shared vault, the moved item and its file (`scripts/interop/run.sh`, 61 checks) |

| M5 | the account changes, in the browser (infra `tests/e2e_vault_account.py`, 28 checks), through the live services (`tests/check_vault_service.py`, 34) and against Bitwarden's command-line client (`scripts/interop/run.sh`, 79: it signs in with the new password, with a code, under the new address). Every screen in French and German (`tests/e2e_vault_tour.py`, 31 screens each, also at phone width); the actions themselves are checked in English. Review written and its findings fixed. Upgrade routine tried once with 1.37.5, the newest release that day, so no change of version has gone through it yet |

How M3 behaves:

- **Import:** the file is read in the browser (10 MB at most), what it holds is shown before
  anything is added, and it goes in one request. Folders of the same name are reused.
  Entries in the file's Trash, SSH keys, and notes longer than the server takes are left out
  and named or counted. Importing twice adds twice.
- **Export:** only the password-protected form (no readable file is ever written), after the
  master password is typed again. Personal items outside the Trash; no attached files.
- **Files:** 25 MB each, encrypted under a key of their own; removed with a confirmation.
- **Delete my vault:** master password and a tick; checked in the browser and by the server.

## 16. Testing

- Unit: fixed vectors for every format of section 7; import files; the model.
- Interoperability: the command-line client reads what the plugin writes, and the reverse
  (P1, kept for upgrades).
- Live checks on dev, quick and targeted, with test accounts: one per milestone, plus the
  negative ones (other person's session, unlisted route, disabled account).
- Test passwords are generated per run and never printed.

## 17. Risks

| Risk | Answer |
|---|---|
| A mistake in our encryption module | small module, standard primitives only, official client as the reference, review before 1.0 |
| A forgotten master password loses a vault | said at creation; paper copy advised; export (M3) |
| Webmail compromise exposes passwords | section 13; lip accepts it or the vault should be a separate site |
| Without autofill (before M6), people keep using their browser's own passwords | say so at the go / no-go; M6 can move earlier |
| Vaultwarden is an independent project following Bitwarden's API | pinned versions, upgrade routine |
| One more service on a 12 GB server | two small containers, limits; measured in M0 |

## 18. Open questions (lip)

1. **Own app in Bulwark's design** (proposed), or Vaultwarden's own web pages? The second
   is far less work, looks like Bitwarden, and needs a public address.
2. **Public address** `vault.<domain>`, needed for autofill and phone apps: not now
   (proposed), or from the start?
3. ~~**Stay unlocked** across apps~~ Answered: lip asked for plugin pages to be kept loaded;
   built in konbi21 (5.4). Say if the vault should lock on every change of app instead.
4. **Forgotten master password**: no recovery in 1.0 (proposed)?
5. **Who gets Vault**: everyone in `konbi` (proposed, as Chat)?
6. **Who administers shared vaults**: lip (proposed)?
7. **Name** in the app bar: "Vault"?
8. **Outside security audit** before real passwords go in: not planned. Wanted?
9. **Go or no-go** after M0.
