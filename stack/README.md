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
| https://news.dev.konbi.cc (off: [optional](#optional-parts)) | listmonk 6.2.0 (newsletters): public pages for recipients; `/admin` behind Authelia (`lldap_admin`, 2FA). The Newsletter plugin uses its API internally (`http://listmonk:9000`) | admin `LISTMONK_ADMIN_PASSWORD`; plugin token `LISTMONK_API_TOKEN` |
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
  with LLDAP at each login and every minute (Drive's API key skips the login hooks).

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
- Admin pages (`ldap.`, SFTPGo's `/web/admin`, `news./admin`) stay behind Authelia with 2FA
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

| File | What |
|---|---|
| `compose.yaml` | All services, pinned versions |
| `.env` (from `.env.example`) | Hostnames and generated secrets; never committed |
| `secrets/` | Authelia OIDC signing key and hashed client secret; never committed |
| `stalwart/plan-*.ndjson.tmpl` | Stalwart config as code, applied in recovery mode by `scripts/setup-stalwart.sh` (plan-3: users may browse the directory) |
| `scripts/seed-lldap.py` | LLDAP schema, groups, service accounts and test users |
| `authelia/configuration.yml` | Authelia: LDAP backend, access rules, session lengths, OIDC clients |
| `sftpgo-hooks/` | SFTPGo external-auth and pre-login hooks against LLDAP (`hooks.py`); automatic plugin keys for Bulwark (`provision.py`, port 8003: Drive's SFTPGo key, Photos' Immich key, Tasks, AI and Projects keys); the plugins' API (port 8004), where each plugin's key opens only its own routes (`key_routes.py`). No public route. To be split by app: wiki page **Services** |
| `caddy/Caddyfile` | TLS and routing; Authelia forward-auth on admin pages; `files.` and `photos.` start pages sent to the webmail. An optional part's sites are in `caddy/parts/`, read only while it is on |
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
   the first time they open Drive (members of `files` only). The plugin's "sign in" connect is off here (`signIn`): konbi runs no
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
9. **PDF:** files open in konbi's viewer (selectable text, search, links). There are no PDF tools and no conversion to PDF since Stirling-PDF was removed (2026-11-30, wiki decision 135); EdenText still downloads a document as PDF. A stack that had it: `docker compose up -d --remove-orphans`.
10. **My files** in the menu is a folder tree; `tests/e2e_tree.py` opens three levels from it and checks the path stays unfolded.
11. Drag a file or folder onto a folder (in the tree or the list) to move it, shared folders too (into your own folders: only your view changes); `tests/e2e_move.py` checks it.
App bar order (Contacts, Tasks, Drive, Photos): `scripts/order-plugins.sh` after installing a new plugin.

**Tasks** (bulwark-vikunja 0.2.0, M1): Vikunja 2.8 (API only, no public site). `sftpgo-hooks/vikunja_connect.py` registers every LLDAP person with a mail address (random password kept in the `hooks-state` volume, needed to issue keys), keeps a team "konbi" with everyone so anyone can be assigned, and disables accounts of people who leave. Keys: provisioning `tasks/vikunja`. Test: `e2e_tasks.py` (alice makes a project and a task, assigns bob, bob sees it). Since 0.11.0 also `e2e_tasks_details.py` (subtasks, links, repeats, reminders, notes; with the project id printed by `prepare_tasks_many.py`, all 55 tasks of a long list).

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
| `stalwart`, `sftpgo`, `konbi-chat` | `lldap_strict_readonly` | Service accounts (LDAP lookups) |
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
  `rc2/core-only`, upstream 1.22.1 plus what the core needs; wiki decision 138): plugin pages keep their frame while their path
  changes, so moving between folders in Drive doesn't restart it. Its proxy limit per user and plugin is set by `PLUGIN_PROXY_RATE_LIMIT` (1500 here; 300
  upstream), for Photos' thumbnails. `PLUGIN_PROVISION` and `PLUGIN_PROVISION_SECRET` make it ask
  `sftpgo-hooks` for each person's plugin keys (HMAC-signed, naming the account Stalwart
  authenticated), and replace a key the server refuses. Plugin pages follow the install
  order in the app bar (Drive before Photos). An app's tooltip in the bar is its title
  alone (konbi20, decision 104; `tests/e2e_menu_tooltips.py`). A page may ask to be **kept
  loaded** (`keepAlive`, konbi21; Drive does): it stays as it was while you use another
  app, its menu entry returns to the same place, and it is told it is out of sight (`active`),
  when it may not move the tab. At most 4 are kept; signing out or switching account drops them
  (`tests/e2e_keep_pages.py`). `compose.yaml` lists what Drive and Photos need there and in
  `PLUGIN_PROXY_PRIVATE_ORIGINS`; `PART_PROVISION` and `PART_ORIGINS` in `.env`, written by
  `scripts/modules.py`, add what the optional parts that are on need. Mail's folder menu is headed like the other apps':
  the title and "+" for a new message (wiki decision 60). That is upstream's
  *Compose button* setting (Settings > Appearance > Sidebar), with "Top of the folder
  sidebar" as our default; people may move the button over the message list or to the left bar. A page a plugin names after itself
  is at `/apps/<plugin>` (decision 63). Build with
  `git archive HEAD | docker build -t konbi-bulwark:1.22.1-konbi25 -` in the clone (the
  Dockerfile sets a 6 GB Node heap).
  Removed on 2026-12-01 (konbi25): calls, account menu entries, plugins' settings page and
  menu-only actions, `openAppPage`, `runAppAction`, mail and calendar keywords, the UI kit's
  Avatar, a page's badge and place in the menu, a provisioning secret per service. **The
  Chat, Projects, Tasks and AI apps need them**: with this image those optional parts are not
  usable (`CORE-1.0RC` has them). The image lands on `/mail/...` after sign-in, without the
  `/en/` the official one shows; both work.
- **Keyboard shortcuts inside plugin frames:** Ctrl+K and other Bulwark shortcuts
  don't work while focus is inside Drive; click outside it first.
- **listmonk can't send yet:** its SMTP still has the default placeholder. It needs a
  `newsletter@` account in Stalwart (bulwark-newsletter M0). In dev only the stack's own
  addresses (`konbi.test`) can receive.
- **Directory: a new member appears after `scripts/sync-directory.py`** (or their first
  sign-in or mail). Accounts removed or renamed in LLDAP stay in Stalwart until deleted
  there: the old `team@` group is still listed.
- **Immich has no access to Drive's files** (it had a read-only mount for a trial until
  2026-12-01). Drive's **Add to Photos** copies a picture through Immich's API.
  `scripts/setup-immich.py` turns text recognition off: Photos never searches the text found
  in pictures (Immich's own apps lose that search).

## Optional parts

**Since konbi25 the webmail no longer has what the Chat, Projects, Tasks and AI apps call**
(see [Known limits](#known-limits-dev)). Switching those parts on is not supported with it.

Face recognition in Photos is optional too, and **off as the stack comes**: see
[Face recognition](#face-recognition) below.

AI, Projects, Tasks, Chat and Newsletters are optional, and **off as the stack comes**. All five
are off on konbi's dev server since 2026-11-30 (wiki decisions 126 to 128 and 131).

```sh
python3 -I scripts/modules.py status
python3 -I scripts/modules.py off ai projects tasks chat news # or on, with any of the five
```

Off, a part also leaves nothing behind in front of the stack: no address in Caddy
(`caddy/parts/`), no certificate asked for it, and no permission for the webmail to call it.
A stack that had parts on before 2026-12-01: run `modules.py on <those parts>` once, which
writes the webmail's new settings to `.env`.

| Part | Off: what goes | Off: what stays |
|---|---|---|
| `ai` (`compose.ai.yaml`) | the model server, mail sorting, the draft of a task or event from an email, the sentences on a project's page; the AI app | model files, each person's choice, labels already put on mail |
| `projects` (`compose.projects.yaml`) | the Projects app, mail added to projects by itself, the sync of their task lists and contact categories, Drive's project button | projects' groups, folders, task lists, tagged mail |
| `tasks` (`compose.tasks.yaml`) | Vikunja and its database, the Tasks app, its phone passwords, address (`tasks.<domain>/dav/`) and emails. **The calendar's own tasks come back** | Tasks' lists and tasks (not shown meanwhile, and not copied to the calendar) |
| `chat` (`compose.chat.yaml`) | Chat's services (about 0.45 GB idle), its app, calls and their ports, the conversation on a project's page | messages, accounts, settings |
| `news` (`compose.news.yaml`) | listmonk and its database, so `news.<domain>` and its pages for recipients. No webmail app yet | lists, subscribers, campaigns |

A part's switch is its file in `.env`'s `COMPOSE_FILE`, and its app in the webmail: off with
it, and never forced on, so each person may also switch it off (Settings → Add-ons), except
Tasks. Projects needs Tasks: switch them off together, or Tasks on first.

Tasks are in one place at a time. Without the Tasks part they are the webmail's own: in the
calendar, kept by Stalwart, and synced by phones and desktop apps over CalDAV at
`https://stalwart.<domain>/dav/`. Switching moves nothing across, in either direction.
 A command
restarts the services the part changes. It signs in to the webmail as administrator, which the
webmail allows 5 times in 15 minutes; refused, the command changes nothing. A stack from before 2026-11-30 loses these parts at
its next `docker compose up -d` unless they are switched on (data stays; where `.env` names
`compose.calls.yaml` without Chat, compose refuses to start). Checks of a part need it on.

### Face recognition

Off unless `.env` says `PHOTOS_FACES=on`; `python3 -I scripts/setup-immich.py` applies it
either way. Off: Immich looks for no faces and loads no face model, and Photos has no
**People**. Search by content stays. Switching off keeps the faces and names already found.

Before switching it on: Immich's face models (`buffalo_l`, from InsightFace) are offered for
**non-commercial research only**. Commercial use needs a licence from InsightFace. Photos
added while it was off are examined after you run Immich's **Face detection** job
(`photos.<domain>`, Administration → Job queues).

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

Chat is one of the [optional parts](#optional-parts), off unless switched on.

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
(`caddy/parts/chat.caddy`) at every Chatto upgrade.

`up.sh` starts Chat only where it is on. Its secrets come from `scripts/gen-chat-secrets.sh`; set
`CHAT_VAPID_SUBJECT` (`mailto:…`) in `.env` to a contact address before real use. Plugin:
`cd ~/konbi/bulwark-chatto && npm run package`, then
`python3 -I scripts/install-plugins.py ~/konbi/bulwark-chatto/bulwark-chatto.zip`.

### Calls

Calls are Chat's, so they need it on. As the stack comes no call port is published and the
webmail offers no call. [`compose.calls.yaml`](compose.calls.yaml) opens calls to the outside
([agreed](http://192.0.2.10:3000/konbi/bulwark-chatto/issues/28) for the dev server). Set the
address in `.env`, then run `python3 -I scripts/modules.py on chat`:

```sh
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
- To close calls and keep Chat: remove `compose.calls.yaml` from `COMPOSE_FILE` and the
  address, then `docker compose up -d` and `docker network rm konbi_calls`.
- Run `docker compose` here without `-f`, or `.env`'s files are left out (calls go silent).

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
| `docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_optional.py` | What Tasks and Drive are answered while Projects or AI is off, unit tests |
| `docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/test_immich_keys.py` | Names of the Photos keys and accounts made for people, unit tests |
| `tests/e2e_keep_pages.py` | In a browser: Drive stays loaded while Calendar and Mail are open, and the menu returns to the same place |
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

AI is one of the [optional parts](#optional-parts). The box has about 12 GB of RAM: while coding or building images, `docker compose stop immich-machine-learning` (and `ollama` where AI is on), and start them again to test AI features (until then mail waits unsorted and drafts get no AI suggestion). `docker compose up -d` without service names starts them too.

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
