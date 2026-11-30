# konbi dev stack

The Stalwart stack on the dev server, using official images only. It covers mail, webmail,
files and sign-in, with LLDAP as the single place where accounts live.

| URL | Service | Signs in with |
|---|---|---|
| https://mail.dev.konbi.cc | Bulwark 1.22.0 + konbi patches (webmail; our image `konbi-bulwark:1.22.0-konbi22`) | **Sign in with SSO** → Stalwart's login page, LLDAP password |
| https://stalwart.dev.konbi.cc | Stalwart 1.1.0 (JMAP, OAuth provider) | LLDAP password |
| https://files.dev.konbi.cc | SFTPGo 2.7.6 web client | **Sign in with OpenID** → Authelia, LLDAP password |
| https://dav.dev.konbi.cc | SFTPGo WebDAV (replaces Stalwart's file storage) | LLDAP username + password |
| (internal) `http://stirling-pdf:8080` | Stirling-PDF 3.3.0 (PDF tools for the SFTPGo plugin, API only) | API key `STIRLING_API_KEY`, held by Bulwark |
| https://photos.dev.konbi.cc | Immich 3.4.2 (photos; inside Bulwark as **Photos**, bulwark-immich): web, mobile app server, API | **Sign in with konbi** → Authelia (members of `files`); admin `admin@konbi.test`, `IMMICH_ADMIN_PASSWORD` |
| https://news.dev.konbi.cc | listmonk 6.2.0 (newsletters): public pages for recipients; `/admin` behind Authelia (`lldap_admin`, 2FA). The Newsletter plugin uses its API internally (`http://listmonk:9000`) | admin `LISTMONK_ADMIN_PASSWORD`; plugin token `LISTMONK_API_TOKEN` |
| https://draw.dev.konbi.cc | konbi draw 0.5.0 (built from `draw/`): Excalidraw 0.18 for whiteboards, `pdf.html` the PDF viewer (pdf.js 4.10: selectable text, search, links; Drive draws its controls; `tests/e2e_pdf_reader.py`; the reading pane beside Drive's list: `tests/e2e_drive_pane.py`), `md.html` the Markdown editor (Toast UI 3.2.2), all embedded by Drive | — (static, holds no drawings) |
| https://docs.dev.konbi.cc | EdenText 0.16.0 (word processor, embedded by the SFTPGo plugin) | — (static, holds no documents) |
| https://auth.dev.konbi.cc | Authelia 4.39.28 | LLDAP password (+2FA for admin pages) |
| https://ldap.dev.konbi.cc | LLDAP 0.6.3 admin UI | Authelia (group `lldap_admin`, 2FA), then LLDAP |
| IMAPS `:993`, SMTP submission `:465` | Stalwart | LLDAP password (self-signed cert in dev) |

`*.dev.konbi.cc` points at this server (DNS only, in Cloudflare), and Caddy gets Let's Encrypt certificates
for them. The mail domain is `konbi.test`, so no mail leaves the stack.

## How it fits together

```
           LLDAP  ── the only place accounts, aliases and groups are created
          /  |  \
 Stalwart    |   Authelia ── OIDC ──► SFTPGo web client
 (LDAP dir)  |   (LDAP)    └─ forward-auth ─► LLDAP UI, SFTPGo admin
     │       └─ sftpgo-hooks ─► SFTPGo (WebDAV passwords, auto-create users in `files`)
     └─ OAuth provider ──► Bulwark
```

- **Stalwart** uses LLDAP as its only directory, and checks passwords by LDAP bind.
  - Mail accounts are the members of the `mail` group.
  - The primary address is `mail`, and aliases come from the `mailAlias1`…`mailAlias5` attributes.
- **Groups with a `mail` attribute** (e.g. `konbi@konbi.test`, the whole team) are Stalwart group accounts.
  Mail sent to them lands in a **shared mailbox** that every member can open. It isn't
  copied into each member's inbox.
- **Bulwark** signs in through Stalwart's built-in OAuth provider. Stalwart 1.x can use only
  one directory, and it uses LLDAP, so Bulwark doesn't go through Authelia.
- **Stalwart's file storage is off.** Its built-in `User` role has every `jmapFileNode*` and
  `davFile*` permission disabled. SFTPGo is the file store.
- **SFTPGo** accounts are created on first login for members of `files`, by `sftpgo-hooks`
  (P1). Someone who leaves `files` is disabled on their next login.
- **Group folders:** every LLDAP group a person belongs to (except `mail`, `files`, `lldap_*`)
  is a shared folder at the top of their Drive (`/konbi`; each person may move it into a folder of their own), one storage for all members
  (`/srv/sftpgo/groups/<group>`, SFTPGo folder `group-<group>`). The hooks keep them in line
  with LLDAP at each login and every minute (Drive's API key skips the login hooks).

## Usage

```sh
cd ~/konbi/infra/stack
./scripts/up.sh        # first run or re-converge: secrets, LLDAP seed, Stalwart config, all services
./scripts/test.sh      # end-to-end checks (SMTP, JMAP, WebDAV, browser sign-in to Bulwark and SFTPGo)
docker compose logs -f <service>
```

| File | What |
|---|---|
| `compose.yaml` | All services, pinned versions |
| `.env` (from `.env.example`) | Hostnames and generated secrets; never committed |
| `secrets/` | Authelia OIDC signing key and hashed client secret; never committed |
| `stalwart/plan-*.ndjson.tmpl` | Stalwart config as code, applied in recovery mode by `scripts/setup-stalwart.sh` (plan-3: users may browse the directory) |
| `scripts/seed-lldap.py` | LLDAP schema, groups, service accounts and test users |
| `authelia/configuration.yml` | Authelia: LDAP backend, access rules, OIDC client for SFTPGo |
| `sftpgo-hooks/` | SFTPGo external-auth and pre-login hooks against LLDAP (`hooks.py`); automatic plugin keys for Bulwark (`provision.py`, port 8003: Drive's SFTPGo key, Photos' Immich key, Tasks, AI and Projects keys); the plugins' API (port 8004), where each plugin's key opens only its own routes (`key_routes.py`). No public route. To be split by app: wiki page **Services** |
| `caddy/Caddyfile` | TLS and routing; Authelia forward-auth on admin pages |
| `chat-service/`, `chat-relay/`, `chat/` | Chat's account service, live-update relay and settings (see Chat below) |
| `draw/` | konbi draw: the editor pages Drive embeds (whiteboard, PDF viewer, Markdown, spreadsheet; Vite build, nginx image) and the protocol Drive speaks to them |
| `edentext/` | Shim loaded first in EdenText: in-memory storage and locks inside Bulwark's sandbox |
| `tests/` | Playwright browser checks (sign-in, SFTPGo, plugin connect, plugin M2, plugin page, share links, request files) |
| `scripts/setup-listmonk.py` | listmonk: the **Newsletter plugin** role and the API user `bulwark`; prints its token for `.env` (run in the Docker network, see the script) |
| `scripts/sync-directory.py` | Puts every member of the LLDAP group `konbi` in Bulwark's directory and one card per member in the team address book (konbi@, written as alice in dev): Stalwart only creates an account on first use, so this asks it about each address over SMTP (nothing is sent). Run by `up.sh`; run it again after adding someone |
| `scripts/install-plugins.py` | Turns plugins on in Bulwark and installs `bulwark-sftpgo` (run by `up.sh` when the zip is built) |
| `scripts/sftpgo-apikey.sh <user>` | Issues a user's Drive plugin key by hand, for a Bulwark without automatic keys (replaces their previous one) |

### Bulwark plugin (bulwark-sftpgo)

1. Build it: `cd ~/konbi/bulwark-sftpgo && npm run package` (or in `node:24` with Docker).
2. Install it: `python3 -I scripts/install-plugins.py`.
3. Nothing to connect: Bulwark gets each person's Drive key from `sftpgo-hooks/provision.py`
   the first time they open Drive (members of `files` only), and a new one after
   **Disconnect**. The plugin's "sign in" connect is off here (`signIn`): konbi runs no
   service for it.
   For every automatic key (here and in `chat-service`), the person is the one the webmail
   says is signed in: a username, or their own address, looked up in LLDAP. An address is
   never cut at `@`, and one that is nobody's gets no key (`tests/test_provision.py`,
   `tests/test_chat.py`). Stalwart signs people in by the same rule (`filterLogin` in
   `stalwart/plan-1-base.ndjson.tmpl`): a username, or their own address, never
   `username@<mail domain>` unless that is their address. When the mail services act for
   someone, they name them by address (`tests/test_mail_access.py`).
4. Then: **Attach > From SFTPGo** in the composer, **Save to SFTPGo** on attachments
   (More actions), **Save message to SFTPGo** in the reader. `tests/e2e_m2.py` checks these.
5. **Drive** (the bulwark-sftpgo plugin) in the app bar opens the plugin's app: left menu with My files and Links (`/apps/sftpgo/files/...`). `tests/e2e_page.py` checks it.
6. Share links (picker, the app, its **Links** menu) and the large-attachment offer. `tests/e2e_share.py` checks them.
7. **Request files…** (composer Options): an upload link to a new folder. `tests/e2e_request.py` uploads through it from a signed-out browser.
8. **New document** and **Edit** (.docx, .odt) in the SFTPGo app open EdenText in place; Save writes the file back to SFTPGo. `tests/e2e_docs.py` checks it.
9. **Convert to PDF** (Office files, text, pictures) and **PDF tools** on a PDF: compress, rotate, merge, split, remove pages, page numbers, watermark, OCR, password. Bulwark calls Stirling-PDF with an admin credential (`pdfUrl`, `pdfApiKey`); results land next to the original. `tests/e2e_pdf.py` checks convert, compress, split, merge and protect.
10. **My files** in the menu is a folder tree; `tests/e2e_tree.py` opens three levels from it and checks the path stays unfolded.
11. Drag a file or folder onto a folder (in the tree or the list) to move it, shared folders too (into your own folders: only your view changes); `tests/e2e_move.py` checks it.
App bar order (Contacts, Tasks, Drive, Photos): `scripts/order-plugins.sh` after installing a new plugin.

**Tasks** (bulwark-vikunja 0.2.0, M1): Vikunja 2.8 (API only, no public site). `sftpgo-hooks/vikunja_connect.py` registers every LLDAP person with a mail address (random password kept in the `hooks-state` volume, needed to issue keys), keeps a team "konbi" with everyone so anyone can be assigned, and disables accounts of people who leave. Keys: provisioning `tasks/vikunja`. Test: `e2e_tasks.py` (alice makes a project and a task, assigns bob, bob sees it). Since 0.11.0 also `e2e_tasks_details.py` (subtasks, links, repeats, reminders, notes; with the project id printed by `prepare_tasks_many.py`, all 55 tasks of a long list).

**Photos** (bulwark-immich 1.0): the Photos app (timeline, albums, people, places, search, favorites, archive, trash, shared links, upload), photos in mail (attach, share an album, save pictures), a group album per team group (`sftpgo-hooks/group_albums.py`, owner `IMMICH_SERVICE_EMAIL`), On this day. Each person's keys are given automatically. Setup: `python3 -I scripts/setup-immich.py`. Tests: `e2e_photos.py` (timings), `e2e_photos_app.py`, `e2e_photos_mail.py`, `e2e_photos_access.py` (only `files` members reach Immich; leaving `files` disables the Immich account, no quota).

12. **Preview** on a file: text (editable), pictures, PDFs; `.md` files open in the Markdown editor. `tests/e2e_view.py` checks each.
13. **Image tools** on a picture: resize, rotate or flip, crop, convert, compress, remove metadata, in the browser. `tests/e2e_image.py` checks four of them.
K. **New > Whiteboard** and Edit on a `.excalidraw` file open konbi draw in place; Save as PNG/SVG next to it. `tests/e2e_draw.py` checks it.
L. **New > Spreadsheet** and Edit on `.xlsx`/`.xlsm` open `draw/sheet.html` (open-xlsx-editor 0.9.1) in place; Save writes the file back. A workbook goes to third-party code, so the page's policy lets it load only its own files and send nothing, and the image build accepts only the reviewed files of the package (checksums in `draw/Dockerfile`: review a new version before changing them). `tests/e2e_sheet.py` checks it.

Bulwark's admin dashboard is at https://mail.dev.konbi.cc/admin (password `BULWARK_ADMIN_PASSWORD`).

### Accounts

| User | Groups | Use |
|---|---|---|
| `admin` | `lldap_admin` | LLDAP admin; password `LLDAP_ADMIN_PASSWORD` |
| `alice` | `mail`, `files`, `konbi` | Test user with aliases `a@`, `contact@`; password `TEST_USER_PASSWORD` |
| `bob` | `mail`, `konbi` | Test user without file storage |
| `lip` | `mail`, `files`, `konbi`, `lldap_admin` | lip's own account; initial password `LIP_INITIAL_PASSWORD`, never reset by the seed |
| `stalwart`, `sftpgo`, `konbi-chat` | `lldap_strict_readonly` | Service accounts (LDAP lookups) |
| `authelia` | `lldap_password_manager` | Service account (lookups and password changes) |

Authelia's dev notifier writes one-time codes, for setting up 2FA, to
`/config/notification.txt` in the `authelia` container:
`docker compose exec authelia cat /config/notification.txt`.

## Vault (passwords)

The Vault plugin ([bulwark-vault](http://192.0.2.10:3000/konbi/bulwark-vault), its
SPEC.md) encrypts in the browser. Version 1.0.0, reviewed by its author only
(`docs/SECURITY-REVIEW.md`). **Backups are made by hand and stay on this server until
someone copies them away: put nothing in it that you can't lose.**

| Service | Is |
|---|---|
| `vaultwarden` | the store (official image, pinned). Its network has no way out and holds only `vault-service`; no web page of its own, no published port |
| `vault-service` | between Bulwark's plugin proxy and Vaultwarden (`vault-service/service.py`): each person's konbi key (port 8001, signed with a secret of the vault's own), a list of allowed routes (port 8000), account creation with sign-up closed, and disabling who left the `konbi` group |

Setting up on an existing install: add the empty `VAULT_*` and `LLDAP_VAULT_PASSWORD`
lines of `.env.example` to `.env`, then `sh scripts/gen-secrets.sh`,
`python3 -I scripts/seed-lldap.py`, `docker compose up -d --build vaultwarden vault-service
bulwark` and install the plugin. Bulwark must be `konbi21` or later.

**Backup**, while it runs: `sh scripts/backup-vault.sh [directory]` makes two encrypted files
in `backups/vault/<time>/` (database, key and files; settings and accounts' owners). Keep
them and a copy of `VAULT_BACKUP_PASSPHRASE` (`.env`) **off this server**.
`sh scripts/restore-vault.sh <directory> --replace` puts one back and replaces every vault;
then `sh scripts/up.sh`. Nothing runs on a schedule yet.

A forgotten master password can't be recovered. To let the person start again with an
empty vault, delete theirs, **for good**:
`docker compose exec -T vault-service python3 - <address> < scripts/delete-vault.py`.
Do the same when a person is removed for good, before their konbi name is given to anyone.
The only owner of a shared vault can't be deleted this way; `--with-shared` also deletes the
shared vaults that depend on them, with everything in them.

**Shared vaults:** set `VAULT_OWNER` in `.env` to the konbi mail address of who may create
one, then `docker compose up -d --no-deps vaultwarden vault-service`. In the app they add a
second owner first; each person added is confirmed by an owner who compares phrases.

**Upgrading Vaultwarden:** read the release notes, then `sh scripts/upgrade-vaultwarden.sh
<tag>` (backup, Bitwarden's client against the new release, a restore into a throwaway stack
running it); add `--apply` to change the pinned tag and restart. To go back, restore that
backup under the old tag.

## Known limits (dev)

- **LLDAP can't filter on list attributes**, so aliases use five single-value slots
  instead of one list. The fix belongs in `konbi-lldap`.
- **Groups deliver to a shared mailbox, not to each member's inbox.** Stalwart's
  distribution lists (`MailingList`) are internal-only, so they can't come from LLDAP.
- **CORS is permissive** on Stalwart, because Bulwark's browser code calls JMAP directly.
- **Re-applying Stalwart config restarts Stalwart.** It's applied in recovery mode, so there's no standing admin API key yet.
- **IMAPS and SMTP use Stalwart's self-signed certificate.**
- **Bulwark's admin login is rate-limited.** Installing the plugin many times in a row
  (`install-plugins.py`) can get HTTP 429; wait a minute.
- **EdenText runs inside Bulwark's plugin sandbox**, so its origin is opaque: no
  `frame-ancestors` (CSP can't name an opaque parent), CORS open on its static files, and
  `edentext/konbi-storage-shim.js` stands in for localStorage and Web Locks. A guard for
  this in EdenText itself would let the shim go (upstream issue to open).
- **Caddy renames `X-API-Key` to `X-SFTPGO-API-KEY`** on `files.`: Bulwark's credential
  proxy can't send SFTPGo's own header yet.
- **Bulwark is built from our fork** (`~/konbi/konbi-bulwark`, branch
  `main`, upstream 1.22.0 plus our changes; wiki decisions 120 and 121): plugin pages keep their frame while their path
  changes, so moving between folders in Drive doesn't restart it. Its proxy limit per user and plugin is set by `PLUGIN_PROXY_RATE_LIMIT` (1500 here; 300
  upstream), for Photos' thumbnails. `PLUGIN_PROVISION` and `PLUGIN_PROVISION_SECRET` make it ask
  `sftpgo-hooks` for each person's plugin keys (HMAC-signed, naming the account Stalwart
  authenticated), and replace a key the server refuses. Plugin pages follow the install
  order in the app bar (Drive before Photos), except one that asks for another place
  (`order`, konbi19: Projects is last, decision 98). An app's tooltip in the bar is its title
  alone (konbi20, decision 104; `tests/e2e_menu_tooltips.py`). A page may ask to be **kept
  loaded** (`keepAlive`, konbi21; Vault and Drive do): it stays as it was while you use another
  app, its menu entry returns to the same place, and it is told it is out of sight (`active`),
  when it may not move the tab. At most 4 are kept; signing out or switching account drops them
  (`tests/e2e_keep_pages.py`). A service in `PLUGIN_PROVISION` may have a secret of its own. Mail's folder menu is headed like the other apps':
  the title and "+" for a new message (wiki decision 60). That is upstream's
  *Compose button* setting (Settings > Appearance > Sidebar), with "Top of the folder
  sidebar" as our default; people may move the button over the message list or to the left bar. A page a plugin names after itself
  is at `/apps/<plugin>` (`/apps/projects`; decision 63). Build with
  `docker build -t konbi-bulwark:1.22.0-konbi22 ~/konbi/konbi-bulwark` (the Dockerfile
  sets a 6 GB Node heap). The image lands on `/mail/...` after sign-in, without the
  `/en/` the official one shows; both work.
- **Keyboard shortcuts inside plugin frames:** Ctrl+K and other Bulwark shortcuts
  don't work while focus is inside Drive; click outside it first.
- **listmonk can't send yet:** its SMTP still has the default placeholder. It needs a
  `newsletter@` account in Stalwart (bulwark-newsletter M0). In dev only the stack's own
  addresses (`konbi.test`) can receive.
- **Directory: a new member appears after `scripts/sync-directory.py`** (or their first
  sign-in or mail). Accounts removed or renamed in LLDAP stay in Stalwart until deleted
  there: the old `team@` group is still listed.
- **Immich is a spike:** no OIDC yet, no config file, accounts made by hand (alice, for API
  tests). Drive's storage is mounted read-only at `/drive` for the external-library test.

## Chat

[bulwark-chatto](http://192.0.2.10:3000/konbi/bulwark-chatto): Chatto 0.6.0 inside Bulwark
as **Chat**, for members of `konbi`. People read and write in rooms and direct messages there
(since 0.2.0), with notifications, presence, followed threads, search, members, pins,
invitations and personal settings (since 0.3.0), calls (since 0.4.0, once `CHAT_CALLS_URL`
is set, see Calls below) and management (since 0.5.0: rooms, roles, members, moderation, bots,
invite codes, server settings, system pages, event log and jobs). The plugin needs the Bulwark image from
`compose.yaml` (konbi18: UI kit 4, the call panel, plugins' entries in the account menu and their way to
their settings page)
or newer. Since 0.5.1 people set their Chat status from the webmail's account menu (the avatar
in the app bar). Their Chat settings are in the webmail's Settings, under
Add-ons → Chat.

| Service | What |
|---|---|
| `chatto`, `chat-nats`, `chat-init` | The chat server and its data (NATS) |
| `chat-service/` | Keeps the room group **Projects**: a room per project, for its team only (decision 91), and answers Projects with a room's latest messages (`/project-messages`, signed, port 8003). Lets everyone create rooms (set once; an administrator's later change stays). Accounts from LLDAP (read-only user `konbi-chat`), tokens for Bulwark's proxy (port 8003), live-update tickets and colleagues' mail addresses (8005), deactivation of people who leave. State: volume `chat-service-state` |
| `chat-relay/` | Live updates: `/chat-relay` on the mail host |
| `chat/subjects.sh` (`chat-subjects`) | Authelia identifiers for signing in to Chatto's own clients. **No network**; it holds Authelia's storage key and database |
| `chat-livekit` | The call server (LiveKit); `calls.<domain>` leads to its signalling |

Message search is on. Its index (volume `chat-search`) **holds message text unencrypted**;
it is made again from the messages when empty, isn't backed up, and a restore empties it.
`CHAT_SEARCH_LANGUAGES` in `.env` sets the languages (default `en,fr,de`); after changing it,
empty the volume.

Files are at most 25 MiB (what Bulwark's plugin proxy passes back in one piece). Videos are
made playable by Chatto itself, one at a time.

**Not public.** `chat.` and `calls.<domain>:8443` answer inside the Docker network only, and no
call media port is published. Setting `CHAT_PORT_SUFFIX=` (empty) in `.env`, then
`docker compose up -d caddy chatto authelia`, puts `chat.<domain>` on the public port: lip's
decision. Caddy refuses every password route there (Authelia sign-in only); check that list
(`caddy/Caddyfile`) at every Chatto upgrade.

`up.sh` includes Chat. Its secrets come from `scripts/gen-chat-secrets.sh`; set
`CHAT_VAPID_SUBJECT` (`mailto:…`) in `.env` to a contact address before real use. Plugin:
`cd ~/konbi/bulwark-chatto && npm run package`, then
`python3 -I scripts/install-plugins.py ~/konbi/bulwark-chatto/bulwark-chatto.zip`.

### Calls

Off as the stack comes: `CHAT_CALLS_URL` is empty, so the webmail offers no call, and no call
port is published. [`compose.calls.yaml`](compose.calls.yaml) opens calls to the outside
([agreed](http://192.0.2.10:3000/konbi/bulwark-chatto/issues/28) for the dev server, where
it is on). Two lines in `.env`, then `docker compose up -d`:

```sh
COMPOSE_FILE=compose.yaml:compose.calls.yaml
CALLS_PUBLIC_IP=<the server's public IPv4 address>
```

| Open to the internet | What for |
|---|---|
| 443/TCP, `calls.<domain>/rtc` | Signalling. Only `/rtc` paths, which need a token Chat gives a participant; LiveKit's server API answers 404 |
| 7882/UDP | Sound, camera and screen, the usual way |
| 7881/TCP | The same where UDP is blocked |
| 3478/UDP | TURN, LiveKit's own: a relay for networks that refuse the two above. Only participants get a password; it relays to no private address but the media server's own, and its relay ports (30000-40000) stay inside the container |

- The signalling address is public, `chat.<domain>` is not: Chatto's own apps outside the server
  still can't be used. If they are made public
  ([lip's decision](http://192.0.2.10:3000/konbi/bulwark-chatto/issues/31)),
  `CHATTO_LIVEKIT_URL` (now the inside address, port 8443) has to follow.
- LiveKit gets a second network, `calls` (`172.30.77.0/29`; `CALLS_NET=172.x.y` in `.env` if that
  is taken): TURN reaches the media server by that address. It also tells participants the
  container's private addresses, which lead nowhere from outside.
- Networks that allow only 443/TCP can't call: TURN over TLS is not set up.
- LiveKit warns that the host's UDP receive buffer is small for production
  (`net.core.rmem_max`, 5 MB suggested); not changed.
- To close: remove the two lines, then `docker compose up -d` and
  `docker network rm konbi_calls`.

### Backup and restore

```sh
sh scripts/backup-chat.sh                              # backups/chat/<time>/, while Chat runs
sh scripts/restore-chat.sh <that directory> --replace  # REPLACES Chat's data; then docker compose up -d
```

A backup holds messages, files, accounts, message keys, account passwords and Chat's lines of
`.env`, encrypted with `CHAT_BACKUP_PASSPHRASE`. **Keep the backups and a copy of that passphrase
off this server**; without the passphrase they can't be opened. Nothing runs it on a schedule yet.

### Checks

| Command | What it checks (and changes) |
|---|---|
| `docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_key_routes.py` | Which plugin key opens which route, unit tests |
| `docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_immich_keys.py` | Names of the Photos keys and accounts made for people, unit tests |
| `python3 -I tests/test_vault_service.py` | vault-service's rules, unit tests (no container needed) |
| `set -a; . ./.env; set +a; docker compose exec -T -e LLDAP_ADMIN_PASSWORD vault-service python3 - < tests/check_vault_service.py` | Live: keys, account creation with sign-up closed, others refused, the sign-in limit per person, a leaver disabled and back (temporary people, removed after) |
| `sh tests/run_vault_restore.sh` | The vault's backup restored into a throwaway stack: account, item, stored file and owners come back (makes a check account, removed afterwards) |
| `tests/e2e_vault_two.py`, then `python3 -I tests/check_vault_database.py <copy of vaultwarden's /data> <markers.txt>` | Two people apart, the lock time and generator settings; nothing of their items readable in the database (alice and bob must have no vault; delete them afterwards) |
| `sh tests/run_vault_shared.sh` | Shared vaults in a browser, two people: set up, add, confirm by phrase, move, read access, someone who left, delete (alice and bob must have no vault; makes alice the owner for the run and deletes both after) |
| `tests/e2e_vault_moving.py` | Vault in a browser: import, password check, files, earlier passwords, export and import back, deleting the vault (alice must have no vault) |
| `tests/e2e_vault_account.py` | Vault in a browser: new master password, two-step sign-in and recovery code, an item that asks again, French and German (alice must have no vault; delete it afterwards; takes some minutes, for the sign-in limit) |
| `out=$(mktemp -d); echo fr > $out/language; chmod 755 $out; sh tests/run_vault_shared.sh $out e2e_vault_tour.py` | Every Vault screen in French (or `de`), also at phone width: no English, nothing too wide (alice and bob must have no vault) |
| `tests/e2e_vault_lock.py` | In a browser with the clock moved forward: the vault locks after 15 minutes without use, also from another app (alice must have no vault; delete the account afterwards) |
| `tests/e2e_keep_pages.py` | In a browser: Drive stays loaded while Calendar and Mail are open, and the menu returns to the same place |
| `tests/e2e_vault.py`, `tests/e2e_vault_preview.py` | The Vault app in a browser: against the services (alice must have no vault; delete the account afterwards), and the screens on invented data with the preview build |
| `docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" chat-service python3 /tests/test_chat.py` | Account service, unit tests |
| `docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" chat-relay python3 /tests/test_chat_relay.py` | Relay, unit tests |
| `. ./.env && docker compose exec -T -e CHAT_CHECK_HOST=chat.$BASE_DOMAIN chat-service python - < tests/check_chat_accounts.py` | Accounts, leaving, usernames (own changes refused, others undone, a reused one), refused password routes (ends alice's and bob's Chat sessions) |
| `OUT=<dir> sh tests/run_chat.sh` | The app in a browser: rooms, live unread, reconnect, dark, phone (posts as bob, stops the relay for a moment) |
| `OUT=<dir> sh tests/run_chat_talk.sh` | Conversations in two browsers: writing, typing, drafts, "New" line, older messages, a failed send (posts about 80 test messages, stops Chatto for a moment) |
| `OUT=<dir> sh tests/run_chat_talk.sh e2e_chat_threads` | Replies, threads, reactions, edit, delete, suggestions, slow mode (posts about 30 test messages; makes bob an admin for a moment to set up the room `slow-check`, archived afterwards) |
| `OUT=<dir> sh tests/run_chat_talk.sh e2e_chat_rooms` | Browsing, joining and leaving rooms, new direct messages, notes to self, the room open last (the test user leaves `general` and joins again) |
| `OUT=<dir> sh tests/run_chat_talk.sh e2e_chat_format` | Emphasis, wide tables, `svg` and `ansi` blocks, links to rooms, people and messages (posts about 8 messages) |
| `OUT=<dir> sh tests/run_chat_talk.sh e2e_chat_interop` | The app beside Chatto's own web app, signed in through Authelia (posts 3 messages) |
| `OUT=<dir> sh tests/run_chat_talk.sh e2e_chat_daily` | Notifications and their rules, app bar count, pop-ups, presence and custom status set from the account menu, My threads (**deletes alice's notifications** first; posts about 8 messages; about 5 minutes) |
| `OUT=<dir> sh tests/run_chat_talk.sh e2e_chat_people` | Members, profiles, pins, a room notice, invitations (makes bob an admin for a moment to set up the room `people-check`, archived afterwards) |
| `OUT=<dir> sh tests/run_chat_talk.sh e2e_chat_find` | Search, the quick switcher, next unread (posts about 6 messages) |
| `OUT=<dir> sh tests/run_chat_talk.sh e2e_chat_settings` | Personal settings, in the webmail's Settings → Add-ons → Chat (changes alice's name, picture and time settings and puts them back) |
| `OUT=<dir> sh tests/run_chat_talk.sh e2e_chat_admin` | Administration of rooms and groups in two browsers, dark and phone (makes bob an admin for the run; creates a group and a link and removes them; leaves the room `admin-check` archived) |
| `OUT=<dir> sh tests/run_chat_talk.sh e2e_chat_roles` | Administration of roles, members, permissions and suspensions in two browsers, dark and phone (makes bob an admin for the run, deactivates alice for a moment; removes its roles and suspensions) |
| `OUT=<dir> sh tests/run_chat_talk.sh e2e_chat_server` | Administration of bots (their keys and webhooks used from outside the app), invite codes, server settings, system, event log and jobs, dark and phone (makes bob an owner for the run; removes what it made) |
| `OUT=<dir> sh tests/run_chat_talk.sh e2e_chat_files` | Files, pictures large, downloads, PDF preview, video, link previews (fetches Chrome for the video; the Chat server reads `https://example.com`; posts about 5 messages with some 4 MB of files) |
| `OUT=<dir> sh tests/run_chat_calls.sh` | Calls between the app and Chatto's web app: sound, camera, screen, encryption, muting, the bar across apps, permissions, dark and phone (restarts Bulwark to turn the webmail's calls on and off, and leaves it as the stack is set up; takes alice's call permissions in `general` away and back; `CALLS_URL=wss://calls.<domain>` to go by the public signalling address) |
| `LIVEKIT_CLIENT_DIR=<livekit-client/dist> sh tests/run_calls_public.sh` | Calls by their public name and address, with `compose.calls.yaml` on: what answers, sound and picture over UDP, over TCP only and through TURN only, and where TURN won't relay. Run on the server itself, so a firewall in front of it isn't tested |
| `sh tests/run_chat_restore.sh` | Backup, then restore into a throwaway stack (posts one message) |
| `sh tests/run_chat_signin_proof.sh` | Authelia sign-in to Chatto's web app (pauses `chat-service`, deactivates bob for the last step) |
| `tests/e2e_chat_design.py`, `tests/e2e_chat_proof.py` | The design screen and the test page, in a browser |
| `sh tests/run_chat_load.sh` | Memory: a throwaway Chat with 50 connections and 5,000 messages |

The M0 call proof and the push proof (M6) need Bulwark's proof image: see
`compose.chat-proof.yaml`, then `tests/run_chat_call_proof.sh` (replaced by `run_chat_calls.sh`)
or `tests/run_chat_push_proof.sh` (Firefox; test messages go through Mozilla's push service,
encrypted).

## Tasks on phones (CalDAV)

Only `https://tasks.<domain>/dav/` is public (Caddy); the rest of Vikunja stays internal. People sign in with a phone password made in Tasks › Phone & apps: `sftpgo-hooks` (`caldav_tokens.py`, port 8004) creates it in Vikunja for them, reached through Bulwark's proxy with the provisioned `tasks/caldav` credential. Test: `tests/e2e_tasks_caldav.py`.

## Project photos

All projects (archived ones under a drop-down, 0.10.0, decision 94) shows each project on its album's cover (bulwark-projects 0.5.0, wiki decision 61), and a project's page its newest photos and videos as thumbnails (0.6.0, decision 62). `sftpgo-hooks` serves `GET /project-covers`, `/projects/<slug>/cover`, `/projects/<slug>/photos` and `/photos/<id>` to members who use Photos, with the group-albums account's key (`group_albums.py`). Tests: `tests/check_project_photos.py` (access) and `tests/e2e_projects_grid.py`; both need the sample photos and video in the dev albums.

## Project summary

The card at the top of a project's page (bulwark-projects 0.8.0, wiki decisions 65 and 66; links in its text since 0.11.0, decision 95, checked by `tests/e2e_example.py`, as are the documents' file-type icons, decision 96). The page lists deadlines, events and documents itself; `sftpgo-hooks/ai_summary.py` has the local model write one sentence per latest email of the person in the project, and picks in code the actions that fit it (`POST /projects/<slug>/summary` starts it, `GET` reads it; kept in memory only). The icons open the AI and Tasks dialogs through `api.ui.runAppAction` (konbi-bulwark konbi15). Tests: `tests/test_ai_summary.py`, and `tests/e2e_project_summary.py`, which needs two emails of the test user in "Dupont villa", one proposing a visit on a day to come, and the AI running.

## Tasks emails

Vikunja's mailer sends to a small relay in `sftpgo-hooks` (`mail_relay.py`, port 2525, internal only). It drops mail for people who turned Tasks emails off (`/state/mail-optout.json`, set from Tasks › Updates) and passes the rest to Stalwart, logged in as `tasks@<mail domain>` (LLDAP user `tasks-mail`, password `TASKS_MAIL_PASSWORD`; hidden from the directory). Unauthenticated mail from a local address lands in Spam, hence the login. Test: `scripts/test.sh` (opt-out block).

## Local AI

The box has about 12 GB of RAM: while coding or building images, `docker compose stop ollama immich-machine-learning`, and start them again to test AI features (until then mail waits unsorted and drafts get no AI suggestion). `docker compose up -d` without service names starts them too.

`ollama` (ollama/ollama:0.40.16, internal only, 4 CPUs / 5 GB max) runs small models on the CPU; the model files are in the `ollama-models` volume (`docker compose exec ollama ollama pull ministral-3:3b` after a fresh install). The model is `AI_MODEL` in `compose.yaml` (`ministral-3:3b`, wiki decision 59); it leaves memory after 5 idle minutes. `sftpgo-hooks` uses it: `ai_drafts.py` (task from an email: title, deadline words, urgency) with `ai_dates.py` (French/English deadline words to a date, in code, never by the model), served at `POST /ai/task-draft` on port 8004 (the plugin's `caldav` credential). Nothing is logged but the user name. Wiki decisions 46 and 51.

To compare models, `tests/bench_ai.py` runs the three AI jobs on made-up French and English emails (command in the file); `tests/test_ai_dates.py` checks the date, time and title safeguards.

### Automatic mail sorting

`mail_sorter.py` (in sftpgo-hooks, every 60 s) puts one label on each new inbox email of every mail user who hasn't turned it off: `$label:action-needed`, `invoices`, `clients`, `newsletters`, `notifications` or `personal` (`ai_sort.py`; emails with a List-Unsubscribe header are Newsletters without asking the model), plus `$konbi-sorted` so it's looked at once. Nothing is moved or deleted, and nothing about the emails is logged. It signs in over IMAP as `<user>%sorter` with the `mail-sorter` LLDAP account (`MAIL_SORTER_PASSWORD`), which Stalwart lets act for users (permission `impersonate`, granted by `scripts/setup-stalwart.sh`; run it again after the first start, once the account is known to Stalwart). The switch and the tags are in the AI plugin (`bulwark-ai`). Opt-outs: `/state/mail-sort.json`. Wiki decision 52.

### Email → calendar event

`ai_events.py` at `POST /ai/event-draft` (same service): the model names the event and quotes the words giving day and time; `ai_dates.py` resolves them; length and place are kept only if written in the email. The AI plugin's "Add to calendar" fills its draft with it. Wiki decision 53.

## Projects

A project is an LLDAP group with the `konbiproject` attribute (wiki decisions 54 and 55, konbi/bulwark-projects). Its other attributes (`projectstatus`, `tasksproject`, `projectslug`, `projectcontacts`, `projectfolder`) are added by `scripts/seed-lldap.py`: re-run it on an existing stack. `sftpgo-hooks/projects.py` creates and renames projects (LLDAP admin account `konbi-projects`, `LLDAP_PROJECTS_PASSWORD`), turns existing group folders into projects, keeps their contacts, shares a Tasks project with the members (synced every 2 min) and serves the Projects plugin (`/projects…`, `/people` on port 8004, credential `projects/service`; routes in the module's docstring). The shared Drive folder and Photos album come from the existing group sync. A rename keeps the folder's directory, so a new group with the old name gets `<name> (2)`. Plugin service keys are one per person per plugin (`caldav_tokens.issue_for`).

A project can also be made from **any Drive folder** (decision 57): `sftpgo-hooks/project_folders.py` finds that folder again after a move by its inode and creation time, so `sftpgo-hooks` mounts `sftpgo-data` **read-only** at `/srv/sftpgo` (the paths SFTPGo uses). Such a project's group gets no shared folder (`hooks.drive_groups`). Drive asks about folders with its own provisioned credential `drive/projects` (`/project-folder`, `/project-folders`). After moving the data to another disk the stored paths are used again; a folder deleted, or restored on the same disk, shows as missing.

**Where shared folders appear** (decision 58): at the top of Drive, or wherever each person moved them. `sftpgo-hooks/places.py` keeps that per person (`shared-places.json` in `hooks-state`) and sets it as the virtual path on their SFTPGo user; SFTPGo refuses those moves itself, so Drive asks `POST /drive/move` (and `GET /drive/shared`, credential `drive/projects`). No file moves and no permission changes. SFTPGo refuses to delete a folder that holds one.

Each active project also has a **room in Chat** (group "Projects", decision 91), kept by `chat-service`. A project's page shows its latest messages (decision 92): `projects.py` asks `chat-service` (`CHAT_SERVICE_URL`, signed with `PROVISION_SECRET`).

A complete invented project with data in every app: `sh example-project/run.sh add` (and `remove`), see [example-project/](example-project/README.md) and `tests/e2e_example.py`.

An invented company talking in Chat (six people, eight rooms, about two weeks of conversation): `sh example-company/run.sh add` (and `remove`), see [example-company/](example-company/README.md).

`sftpgo-hooks/contact_categories.py` keeps a project's contacts and a category of the same name on their cards in step, in each member's address book (decision 100), through the same `mail-sorter` account. State: `contact-categories.json` in `hooks-state`; seconds between rounds: `CONTACT_SECONDS` (default 60). Tests: `tests/check_contact_categories.py` (live, command in the file; nobody should sign in as alice while it runs) and `tests/e2e_contact_categories.py` (browser: Contacts shows the category).

`sftpgo-hooks/mail_linker.py` adds new inbox and sent emails to projects by fixed rules (decision 56), reading mailboxes through the same `mail-sorter` account as mail sorting (`mail_access.py`); it needs no AI. State: `mail-link.json` in `hooks-state`.

Tests: `tests/e2e_project_mail_state.py` (browser: emails' read/unread icons, decision 99), `tests/e2e_project_open_icons.py` (browser: one icon in every box of a project's page, decision 102), `tests/e2e_project_clicks.py` (browser: a project stays on screen after it is clicked), `tests/check_mail_linking.py` (live: the rules; command in the file), `tests/e2e_projects_screens.py` (browser: switch, folder, phone, languages; needs `LLDAP_PROJECTS_PASSWORD`), `tests/test_projects.py` (unit, command in the file), `tests/check_project_folders.py` (live: adopt and rename), `tests/check_linked_folders.py` (live: a project from a folder follows moves), `tests/check_shared_places.py` (live: a shared folder kept in one's own folder), `tests/e2e_projects.py` (browser), `tests/e2e_project_folders.py` (browser: from Drive, move, save an attachment, task and event from a project email; needs `LLDAP_PROJECTS_PASSWORD`).
