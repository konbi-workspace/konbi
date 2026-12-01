# konbi dev stack

The Stalwart stack on the dev server, using official images only. It covers mail, webmail,
files and sign-in, with LLDAP as the single place where accounts live.

| URL | Service | Signs in with |
|---|---|---|
| https://mail.dev.konbi.cc | Bulwark 1.22.1 + konbi patches (webmail; our image `konbi-bulwark:1.22.1-konbi25`) | **The one sign-in:** Authelia's page, LLDAP password (see [Signing in](#signing-in)) |
| https://stalwart.dev.konbi.cc | Stalwart 1.1.0 (JMAP, the webmail's connection) | LLDAP password |
| https://files.dev.konbi.cc | SFTPGo 2.7.6: shared links, API, admin. Its web client sends to Drive in the webmail | — (a link's own password; admin behind Authelia) |
| https://dav.dev.konbi.cc | SFTPGo WebDAV (replaces Stalwart's file storage) | LLDAP username + password |
| https://photos.dev.konbi.cc | Immich 3.4.2 (photos; inside Bulwark as **Photos**, bulwark-immich): web, mobile app server, API | the root sends to Photos in the webmail; a single photo or the mobile app: Authelia, started by itself (members of `files`); admin `admin@konbi.test`, `IMMICH_ADMIN_PASSWORD` |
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
 Stalwart    |   Authelia ── the sign-in ──► Bulwark, Photos
 (LDAP dir)  |   (LDAP)    └─ forward-auth ─► LLDAP UI, SFTPGo admin
     │       └─ sftpgo-hooks ─► SFTPGo (WebDAV passwords, auto-create users in `files`)
     └─ JMAP ──► Bulwark (opens the signed-in person's mailbox)
```

- **Stalwart** uses LLDAP as its only directory, and checks passwords by LDAP bind.
  - Mail accounts are the members of the `mail` group.
  - The primary address is `mail`, and aliases come from the `mailAlias1`…`mailAlias5` attributes.
- **Groups with a `mail` attribute** (e.g. `konbi@konbi.test`, the whole team) are Stalwart group accounts.
  Mail sent to them lands in a **shared mailbox** that every member can open. It isn't
  copied into each member's inbox.
- **Bulwark** has no password form: Authelia signs people in (see [Signing in](#signing-in)).
  Stalwart 1.x can use only one directory, and it uses LLDAP, so mail programs keep signing
  in with the LLDAP password.
- **Stalwart's file storage is off.** Its built-in `User` role has every `jmapFileNode*` and
  `davFile*` permission disabled. SFTPGo is the file store.
- **SFTPGo** accounts are created on first login for members of `files`, by `sftpgo-hooks`
  (P1). Someone who leaves `files` is disabled on their next login.
- **Group folders:** every LLDAP group a person belongs to (except `mail`, `files`, `lldap_*`)
  is a shared folder at the top of their Drive (`/konbi`; each person may move it into a folder of their own), one storage for all members
  (`/srv/sftpgo/groups/<group>`, SFTPGo folder `group-<group>`). The hooks keep them in line
  with LLDAP at each login and every minute (Drive's API key skips the login hooks). A new
  group whose name was another folder's gets the directory `<name> (2)`.
- **Where shared folders appear** (wiki decision 58): at the top of Drive, or wherever each
  person moved them. `sftpgo-hooks/places.py` keeps that per person (`shared-places.json` in
  `hooks-state`) and sets it as the virtual path on their SFTPGo user; SFTPGo refuses those
  moves itself, so Drive asks `POST /drive/move` (and `GET /drive/shared`) on port 8004,
  with the key `drive/projects`. To check the folder moved into, `sftpgo-hooks` mounts
  `sftpgo-data` **read-only** at `/srv/sftpgo`. No file moves and no permission changes.
  SFTPGo refuses to delete a folder that holds one.

## Signing in

People sign in once, on Authelia's page, and use one app: the webmail, with Mail, Drive and
Photos in it.

1. `https://mail.<domain>` has no form of its own. Its login page asks the webmail's server
   who holds the browser's Authelia session; without one it goes to `https://auth.<domain>`
   and comes back.
2. The server asks Authelia itself (`/api/authz/forward-auth` with the session cookie; it
   trusts no header from outside), then uses the `webmail@` account once to make an app
   password for that person's mailbox. The browser signs in with it. It opens that mailbox
   only and expires after 12 hours; so does the Authelia session ("Remember me": a month,
   and the webmail then renews by itself).
3. Signing out deletes the app password and ends the Authelia session.

- **The `webmail@` account can open every mailbox** (Stalwart permission `impersonate`,
  granted by `scripts/setup-stalwart.sh`). Its password, `WEBMAIL_SIGN_IN_PASSWORD` in
  `.env`, reaches only the webmail's server. Treat it like a root password.
- A mailbox keeps up to 20 app passwords; sign-in removes its own expired ones, and at the
  limit its own oldest. A person removed from LLDAP keeps an open session for up to 12 hours.
- `files.` and `photos.` send their web start pages to the webmail. Shared links, WebDAV,
  CalDAV, mail programs (IMAP, SMTP) and the Photos mobile app work as before.
- Admin pages (`ldap.`, SFTPGo's `/web/admin`) stay behind Authelia with 2FA
  and then their own login. The webmail's plugin admin (`/admin`) and `stalwart.` keep their
  own passwords.
- Code: the fork's `lib/konbi/sign-in.ts` and `app/api/auth/konbi/`; off unless the five
  `KONBI_*` settings of `bulwark` in `compose.yaml` are set. Check: `tests/e2e_login.py`.

## Usage

```sh
cd ~/konbi/infra/stack
./scripts/up.sh        # first run or re-converge: secrets, LLDAP seed, Stalwart config, all services
./scripts/test.sh      # end-to-end checks (SMTP, JMAP, WebDAV, browser sign-in)
docker compose logs -f <service>
```

The dev box has about 12 GB of RAM: while coding or building images,
`docker compose stop immich-machine-learning`, and start it again afterwards.
`docker compose up -d` without service names starts it too.

| File | What |
|---|---|
| `compose.yaml` | All services, pinned versions |
| `.env` (from `.env.example`) | Hostnames and generated secrets; never committed |
| `secrets/` | Authelia OIDC signing key and hashed client secret; never committed |
| `stalwart/plan-*.ndjson.tmpl` | Stalwart config as code, applied in recovery mode by `scripts/setup-stalwart.sh` (plan-3: users may browse the directory) |
| `scripts/seed-lldap.py` | LLDAP schema, groups, service accounts and test users |
| `authelia/configuration.yml` | Authelia: LDAP backend, access rules, session lengths, OIDC clients |
| `sftpgo-hooks/` | SFTPGo external-auth and pre-login hooks against LLDAP (`hooks.py`, port 8000); automatic plugin keys for Bulwark (`provision.py`, port 8003: Drive's two keys and Photos' Immich key); Drive's shared folders (`drive_service.py` and `places.py`, port 8004, where a key opens only the routes in `key_routes.py`); Photos' group albums and access (`group_albums.py`). No public route. To be split by app: wiki page **Services** |
| `caddy/Caddyfile` | TLS and routing; Authelia forward-auth on admin pages; `files.` and `photos.` start pages sent to the webmail |
| `draw/` | konbi draw: the editor pages Drive embeds (whiteboard, PDF viewer, Markdown, spreadsheet; Vite build, nginx image) and the protocol Drive speaks to them |
| `edentext/` | Shim loaded first in EdenText: in-memory storage and locks inside Bulwark's sandbox |
| `tests/` | Playwright browser checks (sign-in, SFTPGo, plugin connect, plugin M2, plugin page, share links, request files) |
| `scripts/sync-directory.py` | Puts every member of the LLDAP group `konbi` in Bulwark's directory and one card per member in the team address book (konbi@, written as alice in dev): Stalwart only creates an account on first use, so this asks it about each address over SMTP (nothing is sent). Run by `up.sh`; run it again after adding someone |
| `scripts/install-plugins.py` | Turns plugins on in Bulwark and installs `bulwark-sftpgo` (run by `up.sh` when the zip is built); leaves the calendar's own tasks on |
| `scripts/sftpgo-apikey.sh <user>` | Issues a user's Drive plugin key by hand, for a Bulwark without automatic keys (replaces their previous one) |

### Bulwark plugin (bulwark-sftpgo)

1. Build it: `cd ~/konbi/bulwark-sftpgo && npm run package` (or in `node:24` with Docker).
2. Install it: `python3 -I scripts/install-plugins.py`.
3. Nothing to connect: Bulwark gets each person's Drive key from `sftpgo-hooks/provision.py`
   the first time they open Drive (members of `files` only). The plugin's "sign in" connect is off here (`signIn`): konbi runs no
   service for it.
   For every automatic key, the person is the one the webmail says is signed in: a username,
   or their own address, looked up in LLDAP. An address is never cut at `@`, and one that is
   nobody's gets no key (`tests/test_provision.py`). Stalwart signs people in by the same rule
   (`filterLogin` in `stalwart/plan-1-base.ndjson.tmpl`): a username, or their own address,
   never `username@<mail domain>` unless that is their address.
4. Then: **Attach > From SFTPGo** in the composer, **Save to SFTPGo** on attachments
   (More actions), **Save message to SFTPGo** in the reader. `tests/e2e_m2.py` checks these.
5. **Drive** (the bulwark-sftpgo plugin) in the app bar opens the plugin's app: left menu with My files and Links (`/apps/sftpgo/files/...`). `tests/e2e_page.py` checks it.
6. Share links (picker, the app, its **Links** menu) and the large-attachment offer. `tests/e2e_share.py` checks them.
7. **Request files…** (composer Options): an upload link to a new folder. `tests/e2e_request.py` uploads through it from a signed-out browser.
8. **New document** and **Edit** (.docx, .odt) in the SFTPGo app open EdenText in place; Save writes the file back to SFTPGo. `tests/e2e_docs.py` checks it.
9. **PDF:** files open in konbi's viewer (selectable text, search, links). There are no PDF tools and no conversion to PDF since Stirling-PDF was removed (2026-11-30, wiki decision 135); EdenText still downloads a document as PDF. A stack that had it: `docker compose up -d --remove-orphans`.
10. **My files** in the menu is a folder tree; `tests/e2e_tree.py` opens three levels from it and checks the path stays unfolded.
11. Drag a file or folder onto a folder (in the tree or the list) to move it, shared folders too (into your own folders: only your view changes); `tests/e2e_move.py` checks it.
App bar order (Contacts, Drive, Photos): `scripts/order-plugins.sh` after installing a new plugin.

**Photos** (bulwark-immich 1.0): the Photos app (timeline, albums, places, search, favorites, archive, trash, shared links, upload), photos in mail (attach, share an album, save pictures), a group album per team group (`sftpgo-hooks/group_albums.py`, owner `IMMICH_SERVICE_EMAIL`), On this day. Each person's keys are given automatically. Setup: `python3 -I scripts/setup-immich.py`. Tests: `e2e_photos.py` (timings), `e2e_photos_app.py`, `e2e_photos_mail.py`, `e2e_photos_access.py` (only `files` members reach Immich; leaving `files` disables the Immich account, no quota).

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
| `stalwart`, `sftpgo` | `lldap_strict_readonly` | Service accounts (LDAP lookups) |
| `authelia` | `lldap_password_manager` | Service account (lookups and password changes) |

Authelia's dev notifier writes one-time codes, for setting up 2FA, to
`/config/notification.txt` in the `authelia` container:
`docker compose exec authelia cat /config/notification.txt`.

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
  `main`, upstream 1.22.1 plus what the core needs; wiki decisions 138 and 139): plugin pages keep their frame while their path
  changes, so moving between folders in Drive doesn't restart it. Its proxy limit per user and plugin is set by `PLUGIN_PROXY_RATE_LIMIT` (1500 here; 300
  upstream), for Photos' thumbnails. `PLUGIN_PROVISION` and `PLUGIN_PROVISION_SECRET` make it ask
  `sftpgo-hooks` for each person's plugin keys (HMAC-signed, naming the account Stalwart
  authenticated), and replace a key the server refuses. Plugin pages follow the install
  order in the app bar (Drive before Photos). An app's tooltip in the bar is its title
  alone (konbi20, decision 104). A page may ask to be **kept
  loaded** (`keepAlive`, konbi21; Drive does): it stays as it was while you use another
  app, its menu entry returns to the same place, and it is told it is out of sight (`active`),
  when it may not move the tab. At most 4 are kept; signing out or switching account drops them
  (`tests/e2e_keep_pages.py`). `compose.yaml` lists what Drive and Photos need there and in
  `PLUGIN_PROXY_PRIVATE_ORIGINS`. Mail's folder menu is headed like the other apps':
  the title and "+" for a new message (wiki decision 60). That is upstream's
  *Compose button* setting (Settings > Appearance > Sidebar), with "Top of the folder
  sidebar" as our default; people may move the button over the message list or to the left bar. A page a plugin names after itself
  is at `/apps/<plugin>` (decision 63). Build with
  `git archive HEAD | docker build -t konbi-bulwark:1.22.1-konbi25 -` in the clone (the
  Dockerfile sets a 6 GB Node heap).
  Removed on 2026-12-01 (konbi25): calls, account menu entries, plugins' settings page and
  menu-only actions, `openAppPage`, `runAppAction`, mail and calendar keywords, the UI kit's
  Avatar, a page's badge and place in the menu, a provisioning secret per service (the
  [removed parts](#removed-parts) used them). The image lands on `/mail/...` after sign-in, without the
  `/en/` the official one shows; both work.
- **Keyboard shortcuts inside plugin frames:** Ctrl+K and other Bulwark shortcuts
  don't work while focus is inside Drive; click outside it first.
- **Directory: a new member appears after `scripts/sync-directory.py`** (or their first
  sign-in or mail). Accounts removed or renamed in LLDAP stay in Stalwart until deleted
  there: the old `team@` group is still listed.
- **Calendar tasks** are the webmail's own: in the calendar, kept by Stalwart, and synced by
  phones and desktop apps over CalDAV at `https://stalwart.<domain>/dav/`.
- **Immich has no access to Drive's files** (it had a read-only mount for a trial until
  2026-12-01). Drive's **Add to Photos** copies a picture through Immich's API.
  `scripts/setup-immich.py` turns text recognition off: Photos never searches the text found
  in pictures (Immich's own apps lose that search).

## Face recognition

Photos' face recognition is **off as the stack comes**: on only if `.env` says
`PHOTOS_FACES=on`; `python3 -I scripts/setup-immich.py` applies it either way. Off: Immich
looks for no faces and loads no face model, and Photos has no **People**. Search by content
stays. Switching off keeps the faces and names already found.

Before switching it on: Immich's face models (`buffalo_l`, from InsightFace) are offered for
**non-commercial research only**. Commercial use needs a licence from InsightFace. Photos
added while it was off are examined after you run Immich's **Face detection** job
(`photos.<domain>`, Administration → Job queues).

## Checks

Unit tests of `sftpgo-hooks`, each run as
`docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/<file>`:

| File | What it checks |
|---|---|
| `test_drive_service.py` | Drive's service on port 8004, and which keys are handed out |
| `test_key_routes.py` | Which plugin key opens which route |
| `test_places.py` | Moving shared folders |
| `test_provision.py` | Whom a request for a key is for |
| `test_immich_keys.py` | Names of the Photos keys and accounts made for people |

`./scripts/test.sh` runs the checks against the running stack. In a browser,
`tests/e2e_keep_pages.py` (not part of it): Drive stays loaded while Calendar and Mail are
open, and the menu returns to the same place.

## Removed parts

AI, Projects, Tasks, Chat (with calls) and Newsletters were optional parts of the stack. They
are no longer in this repository; the tag `CORE-1.0RC` has their compose files, services,
scripts and tests. Their code stays there, and a part is brought back only when a customer
asks for it (wiki decision 141): its files from the tag, and in the webmail what it needs
(removed in konbi25).

A stack that ran one of them keeps what it made, unused. Nothing here deletes it:

- containers: `docker compose up -d --remove-orphans` removes any still there;
- the parts' volumes, and their lines in `.env`;
- the LLDAP accounts `konbi-projects` (in `lldap_admin`), `mail-sorter` (with Stalwart's
  `impersonate` permission), `tasks-mail` and `konbi-chat`: delete them in LLDAP and, for the
  mail accounts, in Stalwart;
- projects' groups, with their LLDAP attributes. A project made from a Drive folder had no
  shared folder of its own; its group now gets an empty one, like any group;
- their webmail apps: switch them off or remove them in the webmail's admin (`/admin`).
