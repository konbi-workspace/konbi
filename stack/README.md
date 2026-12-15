# konbi stack

Mail, calendar, contacts, files, photos and one sign-in, with LLDAP as the single place where
accounts live. `compose.yaml` is the stack as installed on a server ([Install](#install)); the
dev server adds `compose.dev.yaml`. The addresses below are the dev server's.

| URL | Service | Signs in with |
|---|---|---|
| https://mail.dev.konbi.cc | Bulwark 1.22.1 + konbi patches (webmail; our image `konbi-bulwark:1.22.1-konbi38`) | **The one sign-in:** Authelia's page, LLDAP password and a second factor (see [Signing in](#signing-in)) |
| https://stalwart.dev.konbi.cc | Stalwart 1.3.0 (JMAP, the webmail's connection) | LLDAP password |
| https://files.dev.konbi.cc | SFTPGo 2.7.6: shared links, API, admin. Its web client sends to Drive in the webmail | — (a link's own password; admin behind Authelia) |
| https://dav.dev.konbi.cc | SFTPGo WebDAV (replaces Stalwart's file storage) | LLDAP username + password |
| https://photos.dev.konbi.cc | Immich 3.4.2 (photos; inside Bulwark as **Photos**, bulwark-immich): web, mobile app server, API | the root sends to Photos in the webmail; a single photo or the mobile app: Authelia, started by itself (members of `files`); admin `admin@konbi.test`, `IMMICH_ADMIN_PASSWORD` |
| https://draw.dev.konbi.cc | konbi draw 0.7.0 (built from `draw/`): Excalidraw 0.18 for whiteboards, `pdf.html` the PDF viewer (pdf.js 4.10: selectable text, search, links, placing a signature for Drive's Sign; Drive draws its controls; `tests/e2e_pdf_reader.py`; the reading pane beside Drive's list: `tests/e2e_drive_pane.py`), `md.html` the Markdown editor (Toast UI 3.2.2), all embedded by Drive | — (static, holds no drawings) |
| https://text.dev.konbi.cc | EdenText 0.16.0 (word processor, embedded by the SFTPGo plugin) | — (static, holds no documents) |
| https://auth.dev.konbi.cc | Authelia 4.39.28 | LLDAP password and a second factor (authenticator app or security key) |
| https://ldap.dev.konbi.cc | LLDAP 0.6.3 admin UI | Authelia (group `lldap_admin`, 2FA), then LLDAP |
| SFTP `:2222` on `mail.` (not published on the dev server) | SFTPGo SFTP, over IPv4 | LLDAP username + password ([SFTP](#sftp)) |
| IMAPS `:993`, SMTP submission `:465` | Stalwart | LLDAP password (Let's Encrypt via Cloudflare DNS-01 when configured; otherwise self-signed) |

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
  A group's other addresses are in its own `mailAlias1`…`mailAlias5` attributes: an install
  gives konbi `postmaster@`, `webmaster@` and `info@` (only while it has none).
- **Bulwark** has no password form: Authelia signs people in (see [Signing in](#signing-in)).
  Stalwart 1.x can use only one directory, and it uses LLDAP, so mail programs keep signing
  in with the LLDAP password.
- **Stalwart's file storage is off.** Its built-in `User` role has every `jmapFileNode*` and
  `davFile*` permission disabled. SFTPGo is the file store.
- **SFTPGo** accounts are created on first login for members of `files`, by `sftpgo-hooks`
  (P1). Someone who leaves `files` is disabled on their next login.
- **Group folders:** every LLDAP group a person belongs to (except `mail`, `files`, `lldap_*`)
  is a shared folder in Drive's separate **Shared with me** list (`/konbi`; each person may move it into a folder of their own), one storage for all members
  (`/srv/sftpgo/groups/<group>`, SFTPGo folder `group-<group>`). The hooks keep them in line
  with LLDAP at each login and every minute (Drive's API key skips the login hooks). A new
  group whose name was another folder's gets the directory `<name> (2)`.
- **Where shared folders appear** (wiki decision 58): in Drive's separate **Shared with me**
  list, at the top of their SFTPGo path or wherever each person moved them. `sftpgo-hooks/places.py` keeps that per person (`shared-places.json` in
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
- **A second factor is required** (since 2026-12-14): the webmail, and Drive's and Photos' sign-in
  through Authelia (OIDC), ask for an authenticator app's code (TOTP) or a security key/passkey after
  the password. Someone without one sets it up at their first sign-in: Authelia mails a one-time
  code to their address in LLDAP (as `no-reply@`, through Stalwart), then shows the QR code. Lost
  phone: `docker compose exec authelia authelia storage user totp delete <user>` (and
  `... user webauthn delete <user> --all`), then they set it up again. Mail programs (IMAP, SMTP),
  CalDAV/CardDAV, WebDAV, SFTP, the Photos mobile app's server password and the Bitwarden apps
  still sign in with the password only. On dev, `tests/e2e_login.py` signs in with the password
  only and needs a second factor for alice before it passes again. Administrators see and reset
  everyone's second factor in Home > Administration ([Users & groups](#users--groups-people-accounts-and-groups)).
- Admin pages (`ldap.`, SFTPGo's `/web/admin`) stay behind Authelia with 2FA
  and then their own login. The webmail's plugin admin (`/admin`) and `stalwart.` keep their
  own passwords.
- Code: the fork's `lib/konbi/sign-in.ts` and `app/api/auth/konbi/`; off unless the five
  `KONBI_*` settings of `bulwark` in `compose.yaml` are set. Check: `tests/e2e_login.py`.

## Usage

On the dev server:

```sh
cd ~/konbi/infra/stack
./scripts/up.sh        # first run or re-converge: accounts, mail config, all services, plugins
./scripts/test.sh      # end-to-end checks (SMTP, JMAP, WebDAV, browser sign-in)
docker compose logs -f <service>
```

## Logs

Every container writes its log to the host's journal (`x-logs` in `compose.yaml`, driver `journald`; `tests/test_logs.sh` checks that every service has it). The journal outlives a container's recreation, so a deploy no longer wipes the logs, and `prepare-server.sh` bounds it at **1 GB and 90 days** (the oldest goes first); the disk stays for mail, photos and files.

| What | Where |
|---|---|
| A service's log | `docker logs <container>`, `docker compose logs <service>` or `journalctl CONTAINER_NAME=<container>` |
| Every visit (Caddy) | the `caddy` container, JSON lines with `"logger":"http.log.access..."`: address, method, path, status, time. Never the query (it can hold a share key or a token), cookies or authorisation headers |
| Mail (Stalwart): sign-ins, failures, deliveries, spam, bans | the `stalwart` container (a Stdout tracer, level info, set in `stalwart/plan-1-base.ndjson.tmpl`; before 2026-12-15 it logged nothing) |
| Sign-ins and second factors (Authelia), the SFTP server (SFTPGo), the helper services | their own containers |
| The system, the firewall's bans (fail2ban) | `journalctl`, `/var/log/fail2ban.log` |

**Private data.** These logs hold people's addresses (mail, IP) and the names of the files they open. They stay on the server, for at most 90 days, and are not part of the nightly export; say so in your privacy notice. To keep them shorter, lower `MaxRetentionSec` in `/etc/systemd/journald.conf.d/konbi.conf`.

**A server installed before this** keeps its old limits until it is brought along once: `sudo sh scripts/prepare-server.sh <addresses fail2ban never bans>` (safe to re-run; here it sets the journal), then `./scripts/up.sh` (Stalwart's tracer, and the containers re-created with the new log driver: Docker only changes a container's log driver when it is re-created, and a container's earlier log stays in its old driver and is lost with it).

Failures that are allowed to pass (a state file that is not valid JSON, Syncthing not answering, a recount of someone's space that fails) leave one line, at most every 10 minutes, in `docker compose logs sftpgo-hooks` (`sftpgo-hooks/notes.py`); a broken state file is also kept as `<file>.corrupt` before anything writes over it. Immich is capped at 1.25 GB of memory (`mem_limit`), about 770 MB at rest.

A new dev `.env`: `cat .env.example dev/env.example > .env`.

### Install

**Not for real data yet** ([Not ready for real use](#not-ready-for-real-use)). A server needs:

- DNS: `mail.`, `stalwart.`, `auth.`, `ldap.`, `files.`, `dav.`, `photos.`, `text.` and `draw.`
  under `BASE_DOMAIN` pointing at it, the mail domain's MX naming `mail.` (an IPv4 record only),
  and ports 25, 80, 443, 465, 993 and 2222 (SFTP) open;
- Debian 13, with an account that may use `sudo` and is reached over SSH;
- 4 GB of memory or more (the stack takes about 1.5 GB at rest).

**From forge.konbi.cc** (no build server needed; wiki decision 303). On the server:

```sh
mkdir -p ~/konbi && cd ~/konbi
curl -fsSL https://forge.konbi.cc/konbi/infra/archive/main.tar.gz | tar -xz --strip-components=1 infra/stack
cd stack && sudo sh scripts/prepare-server.sh <your address>   # once; then sign in again (docker group)
python3 -I scripts/configure.py && ./scripts/fetch.sh && ./scripts/up.sh
```

`fetch.sh` takes what `release.lock` names from forge: the plugins' zips (generic packages) and
konbi's images (its container registry), each checked against its SHA-256 or digest. On the build
server, `scripts/publish.sh` puts them there and rewrites `release.lock`, to be committed: run it
after building, before a release. An update is the same download, then `fetch.sh` and `up.sh`.

Or from the build server, where konbi's three images are built (the webmail `BULWARK_IMAGE`,
`konbi-draw`, `konbi-sftpgo-hooks`; nothing is built on the server) and the plugins are packaged:

```sh
ssh <host> sudo sh -s -- <this server's address> < scripts/prepare-server.sh   # once
scripts/deploy.sh <host> [label]  # all of it in one go: rollback copy, send.sh, up.sh, health check
scripts/send.sh <host>        # configuration, images, plugins -> ~/konbi/stack
```

Then on the server, in `~/konbi/stack`: run `python3 -I scripts/configure.py`, which asks for the domains, your
brand, the team's name, your username and, if you like, a color, a logo and a Cloudflare token, writes `.env` with
generated secrets and says which names don't resolve yet ([Settings and brand](#settings-and-brand)). Then run
`./scripts/up.sh`. It fills any missing secret, makes the first person (`ADMIN_USER`, password
`ADMIN_INITIAL_PASSWORD`, an administrator) and no test account, sets up the mail server and
Immich, and installs Drive and Photos.

| File | What |
|---|---|
| `compose.yaml` | All services, pinned versions: the stack as installed |
| `compose.dev.yaml`, `dev/` | What the dev server adds: images built here, Forgejo's address, quicker group albums; its `.env` values |
| `.env` (from `.env.example`) | Hostnames and generated secrets; never committed |
| `secrets/` | Authelia OIDC signing key and hashed client secret; never committed |
| `stalwart/plan-*.ndjson.tmpl` | Stalwart config as code, applied in recovery mode by `scripts/setup-stalwart.sh` (plan-3: users may browse the directory) |
| `scripts/up.sh` | Installs the stack or brings it back to what this folder says: runs the scripts below in order |
| `scripts/prepare-server.sh` | Makes a fresh server ready: Docker, a DNS resolver for the containers (the spam filter's blocklists refuse a hosting company's), fail2ban for SSH, swap |
| `scripts/prepare-backup.sh` and `scripts/backup.sh` | Configure a nightly, pull-based backup export; see [Backup and restore](BACKUP.md) for paths, monitoring and tested restore coverage |
| `scripts/deploy.sh <host> [label]` | The whole update of a server: rebuilds the hooks image, takes from the server the zips of plugins not built here, keeps a rollback copy there (`~/konbi/rollback-DATE-label`, the last 3), runs `send.sh` and `up.sh`, then checks that every container runs and none is unhealthy |
| `scripts/publish.sh` | On the build server: puts konbi's images and the plugins' zips on forge.konbi.cc and writes `release.lock` (commit it). A zip whose version is already there with other content stops it: raise the version |
| `scripts/fetch.sh` | On a server: takes from forge.konbi.cc what `release.lock` names, checks each checksum, removes zips it no longer names, and fails if `compose.yaml` names an image that was not published |
| `scripts/send.sh <host>` | Brings the committed configuration, konbi's images and the plugins to a server over SSH; removes old webmail images there (keeps the two newest and those in use) and untagged leftovers |
| `scripts/configure.py` | A server's first `.env`: asks for domains, brand, team and first person ([Settings and brand](#settings-and-brand)) |
| `scripts/brand-icons.sh` | A server's own icons, in `brand/icons` (run by `up.sh`) |
| `scripts/seed-lldap.py` | LLDAP schema, groups, service accounts and the first person; test users where `TEST_USER_PASSWORD` is set |
| `authelia/configuration.yml` | Authelia: LDAP backend, access rules, session lengths, OIDC clients |
| `sftpgo-hooks/` | SFTPGo external-auth and pre-login hooks against LLDAP (`hooks.py`, port 8000); automatic plugin keys for Bulwark (`provision.py`, port 8003: Drive's two keys and Photos' Immich key); Drive's shared folders (`drive_service.py` and `places.py`, port 8004, where a key opens only the routes in `key_routes.py`) and smaller copies of PDFs (`shrink.py`, [Shrinking PDFs](#shrinking-pdfs)); Photos' group albums and access (`group_albums.py`). No public route. To be split by app: wiki page **Services** |
| `signin/` | The sign-in page's look ([The sign-in page](#the-sign-in-page)): script, style, Geist fonts |
| `caddy/Caddyfile` | TLS and routing; Authelia forward-auth on admin pages; `files.` and `photos.` start pages sent to the webmail |
| `draw/` | konbi draw: the editor pages Drive embeds (whiteboard, PDF viewer, Markdown, spreadsheet; Vite build, nginx image) and the protocol Drive speaks to them |
| `edentext/` | Shim loaded first in EdenText: in-memory storage and locks inside Bulwark's sandbox |
| `icons/` | konbi's icon (konbi.cc's logo) for browser tabs and home screens: Caddy serves it at each app's own icon paths (`caddy/Caddyfile`). Made by `scripts/make-icons.sh` from `konbi.svg` (home screens) and `favicon.svg` (a thicker line, for tabs). The installed webmail's launch screen has the dark blue of the dark icon, `#0f172a` (`PWA_BACKGROUND_COLOR` in `compose.yaml`). A new version of an app may name its icons differently: `tests/test_icons.sh` |
| `tests/` | Playwright browser checks (sign-in, SFTPGo, plugin connect, plugin M2, plugin page, share links, request files) |
| `scripts/sync-directory.py` | Brings the address books up to date now ([Directory](#directory)) |
| `scripts/install-plugins.py` | Turns plugins on in Bulwark and installs Drive and Photos (the zips in `plugins/`, else those built next to this repository); leaves the calendar's own tasks on |

### The sign-in page

`auth.` is Authelia's own page, dressed as the landing page (`signin/`): dark ground, Geist, the sign's blue, and
konbi.cc's logo as a neon sign. The sign is **off** when the page loads; asking to sign in (button or Enter, both
fields filled) lights it, and the page leaves 1.6 s later; a refused password switches it off. Signed-in pages
(second factor, consent) show it lit; signing out, off. With another `BRAND_NAME`, that name is the sign.

Authelia takes no style of its own, so Caddy answers the request for its script with three lines that load it and
`signin/signin.js` (`caddy/Caddyfile`). The script's name belongs to Authelia 4.39.28: **after an Authelia update**,
change it there (`curl https://auth.<domain>/` shows the new one) and look at the page; `up.sh` warns when it no
longer matches, and the page is then plain Authelia. `signin.js` reads nothing typed: only whether both fields are
filled, and whether the sign-in was accepted.

### Settings and brand

`scripts/configure.py` writes `.env` once and never changes one that is set up. Unattended, give it the same names
as environment variables: `BASE_DOMAIN=acme.org ADMIN_USER=ada BRAND_NAME="Acme" python3 -I scripts/configure.py </dev/null`.

| Setting | Meaning | Without it in `.env` (older installs) |
|---|---|---|
| `BRAND_NAME` | The name people see: webmail, invitation and password mails and pages, "Sign in with ..." in Photos, group albums. In quotes; no `"`, `$`, `` ` `` or `\` | `konbi` |
| `DIRECTORY` | `open` or `private` ([Directory](#directory)) | `open` |
| `TEAM_NAME` | Everyone's group, shared folder, address book and address `<TEAM_NAME>@` (`configure.py` proposes `team`). **Set once**: changing it later moves nothing | `konbi` |
| `BRAND_COLOR` | The installed app's launch screen and the icons' dark ground (`#rrggbb`) | `#0f172a` |
| `ICONS_DIR` | `./brand/icons`: made by `scripts/brand-icons.sh` from `brand/logo.svg` or `.png` (square), else the name's first letter | `./icons` (konbi's) |

After changing the name, color or logo: `./scripts/up.sh` (it runs `setup-immich.py` too). `brand/` belongs to the
server: never committed, left alone by `send.sh`. Internal names stay `konbi` whatever the brand: the Compose
project, volumes, images, `KONBI_*` variables, and the webmail's sign-in app passwords ("konbi sign-in ...").

### Bulwark plugin (bulwark-sftpgo)

1. Build it: `cd ~/konbi/konbi-bulwark/plugins/bulwark-sftpgo && npm run package` (or in `node:24` with Docker).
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

**Photos** (bulwark-immich 1.0): the Photos app (timeline, albums, places, favorites, archive, trash, shared links, upload), photos in mail (attach, share an album, save pictures), a group album per team group (`sftpgo-hooks/group_albums.py`, owner `IMMICH_SERVICE_EMAIL`), On this day. Each person's keys are given automatically. Setup: `scripts/setup-immich.py` (run by `up.sh`; it writes the helper's Immich key into `.env`). Tests: `e2e_photos.py` (timings), `e2e_photos_app.py`, `e2e_photos_mail.py`, `e2e_photos_access.py` (only `files` members reach Immich; leaving `files` disables the Immich account, no quota).

12. **Preview** on a file: text (editable), pictures, PDFs; `.md` files open in the Markdown editor. `tests/e2e_view.py` checks each.
13. **Image tools** on a picture: resize, rotate or flip, crop, convert, compress, remove metadata, in the browser. `tests/e2e_image.py` checks four of them.
K. **New > Whiteboard** and Edit on a `.excalidraw` file open konbi draw in place; Save as PNG/SVG next to it. `tests/e2e_draw.py` checks it.
L. **New > Spreadsheet** and Edit on `.xlsx`/`.xlsm` open `draw/sheet.html` (open-xlsx-editor 0.9.1) in place; Save writes the file back. A workbook goes to third-party code, so the page's policy lets it load only its own files and send nothing, and the image build accepts only the reviewed files of the package (checksums in `draw/Dockerfile`: review a new version before changing them). `tests/e2e_sheet.py` checks it.

Bulwark's admin dashboard is at https://mail.dev.konbi.cc/admin (password `BULWARK_ADMIN_PASSWORD`).

### Accounts

| User | Groups | Use |
|---|---|---|
| `admin` | `lldap_admin` | LLDAP admin; password `LLDAP_ADMIN_PASSWORD` |
| `ADMIN_USER` (dev: your own name) | `mail`, `files`, `konbi`, `lldap_admin` | The first person; initial password `ADMIN_INITIAL_PASSWORD`, never reset by the seed |
| `alice` (dev only) | `mail`, `files`, `konbi` | Test user with aliases `a@`, `contact@`; password `TEST_USER_PASSWORD` |
| `bob` (dev only) | `mail`, `konbi` | Test user without file storage |
| `stalwart`, `sftpgo` | `lldap_strict_readonly` | Service accounts (LDAP lookups) |
| `authelia` | `lldap_password_manager` | Service account (lookups and password changes) |
| `webmail-signin` | `mail` | `webmail@`: opens a person's mailbox once signed in; it can open every mailbox ([Signing in](#signing-in)) |
| `directory-sync` | `mail`, the team, each group with an address | Writes the address books (`sftpgo-hooks/directory.py`); password `DIRECTORY_SYNC_PASSWORD`. As a member it can read what the team shares through konbi@; left out of the directory |

Authelia mails its one-time codes (setting up a second factor) to the person's address in LLDAP,
as `no-reply@` through Stalwart (`MAILER_PASSWORD`); it does not start if Stalwart refuses that account.

## Known limits (dev)

- **LLDAP can't filter on list attributes**, so aliases use five single-value slots
  instead of one list. The fix belongs in `konbi-lldap`.
- **Groups deliver to a shared mailbox, not to each member's inbox.** Stalwart's
  distribution lists (`MailingList`) are internal-only, so they can't come from LLDAP.
- **CORS is permissive** on Stalwart, because Bulwark's browser code calls JMAP directly.
- **Re-applying Stalwart config restarts Stalwart.** It's applied in recovery mode, so there's no standing admin API key yet.
- **IMAPS and SMTP certificate:** with a Cloudflare token, Stalwart gets its own Let's Encrypt certificate for `stalwart.<domain>` and `mail.<domain>`, the names mail programs are given (ACME DNS-01 through Cloudflare, `stalwart/dns-cloudflare.ndjson.tmpl`, contact `postmaster@<mail domain>`) and renews it itself. Without a token it keeps its self-signed one.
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
  `git archive HEAD | docker build -t konbi-bulwark:1.22.1-konbi38 -` in the clone (the
  Dockerfile sets a 6 GB Node heap).
  On phones, every app's floating button is 56 px (konbi26: Contacts and Files were 44 px;
  Drive 0.34.0 and Photos 1.5.0 add the same button for uploading). Since konbi27 a theme's
  component styles (Aurora Glass) also reach the UI kit in plugin frames, and the headers of
  Calendar, Tasks and Files have the plain background; Drive 0.34.1 and Photos 1.5.1 keep the
  phone's upload button round. Since konbi28 a plugin's Settings page can be hidden from some people (its slot's shouldShow): Admin (bulwark-admin) is a Settings page for administrators.
  Removed on 2026-12-01 (konbi25): calls, account menu entries, plugins' settings page and
  menu-only actions, `openAppPage`, `runAppAction`, mail and calendar keywords, the UI kit's
  Avatar, a page's badge and place in the menu, a provisioning secret per service (the
  [removed parts](#removed-parts) used them). The image lands on `/mail/...` after sign-in, without the
  `/en/` the official one shows; both work.
- **Keyboard shortcuts inside plugin frames:** Ctrl+K and other Bulwark shortcuts
  don't work while focus is inside Drive; click outside it first.
- **Calendar tasks** are the webmail's own: in the calendar, kept by Stalwart, and synced by
  phones and desktop apps over CalDAV at `https://stalwart.<domain>/dav/`.
- **Immich has no access to Drive's files** (it had a read-only mount for a trial until
  2026-12-01). Drive's **Add to Photos** copies a picture through Immich's API.
- **Photos has no search by content, no face recognition and no duplicate detection:**
  Immich's machine learning service is not in the stack, and `compose.yaml` and
  `scripts/setup-immich.py` switch it off in Immich (its own apps lose these too). Places,
  albums and dates are how photos are found. A stack that ran it removes the container with
  `docker compose up -d --remove-orphans`; its model volume (`<project>_immich-models`) can
  then be deleted.

### A server's own sites

Caddy also serves the `*.caddy` files of the stack folder's `extra/`, which belongs to the
server: never committed, left alone by `send.sh`. Files a site serves go in it too
(`/etc/caddy/extra/...` for Caddy). After a change: `docker compose restart caddy`.

## Directory

`.env` `DIRECTORY` says who finds whom. After changing it: `./scripts/up.sh`.

| | `open` (default) | `private` (a server whose people don't all know each other) |
|---|---|---|
| Mail server (JMAP, CalDAV/CardDAV) | lists every account to every account | shows a person their own account and their groups |
| Contacts | the team's book has every member | each group **with an address** has its members' cards, for its members; `mail`, `files`, `lldap_*` and the team list nobody |
| Calendar and mail sharing | pick any colleague | colleagues can't be picked from the server's list |
| Photos, sharing an album | every user is offered | other users aren't listed |
| New accounts (Users & groups) | the team ticked by default | the team not ticked: no team folder, mailbox, books or album unless given |

The Admin service keeps the books (`sftpgo-hooks/directory.py`, every minute). `directory-sync` joins each
group it writes for, and as a member can read what that group shares. When someone leaves a group, the same round makes the mail server empty its caches: left alone, it goes on
letting them into the group's mailbox and books (seen for over 10 minutes). And someone left with **no** group that
has an address kept the old ones for good (Stalwart 1.1.0 ignores an empty list), so the round empties them on the
mail server itself: `directory-sync` may read and change accounts there for that. Whoever is in the team shares its mailbox,
folder and address `<TEAM_NAME>@`: on a private server, take that into account before using them.

## Shrinking PDFs

Drive's **Reduce size** (PDF menu; light, medium, strong) saves a smaller copy beside the file. `shrink.py` (in
`sftpgo-hooks`) fetches it from SFTPGo with a key of the person made for that job and deleted after, so their
rights and quota apply; `pdf-shrink` rewrites it with **Ghostscript** (AGPL-3.0, Debian's package, unchanged; it
makes the `konbi-sftpgo-hooks` image about 80 MB larger).

Ghostscript reads whatever people upload, so `pdf-shrink` runs it apart: no secrets, no capabilities, 512 MB, one
CPU, one file at a time, on an internal network it shares with `sftpgo-hooks` only, whose ports refuse it.
Limits: 200 MB, 4 minutes per Ghostscript pass. Jobs are forgotten if `sftpgo-hooks` restarts.

## Sync with my devices (Syncthing)

Drive's **Sync** page (Drive SPEC F33) keeps folders of a person's Drive identical on their computers and
phone. `syncthing` (2.1.7, official image, MPL-2.0, unchanged) runs as SFTPGo's own user (`SFTPGO_UID`, 1000) on
the same files volume (`sftpgo-data`), and `sftpgo-hooks/devsync.py` is the only thing that talks to it:
Syncthing's web page and API sit on a network (`sync`) shared with `sftpgo-hooks` alone, with the key
`SYNCTHING_API_KEY` (made by `scripts/gen-secrets.sh`). Nothing public except **port 22000, TCP and UDP**, for the
devices: open it in the firewall (`SYNC_ADDRESS`, `tcp://mail.<domain>:22000`, is what the page shows).

- One Syncthing for everybody. A device is named `<user>/<name>`, a folder `<user>:<path in Drive>`, and a
  folder is shared with its owner's devices and the server only: a device sees nothing else.
- No public discovery, no relay, no NAT (decision of 2026-12-08): `devsync.ensure()` sets it at each call. A device
  connects straight to the server's address; devices never reach one another, only the server.
- Old versions of replaced or deleted files stay 30 days (`.stversions`, in the person's space; hidden in Drive and
  its search). Restoring is done by copying back by hand.
- Up to 10 folders and 5 devices per person; only their own folders (not the root, shared or network folders).
- Backups: the files are SFTPGo's, already saved (old versions included); `syncthing-config` (the server's device key and `config.xml`: the devices and folders) goes in `ram/volumes/` too, its index left out (`backup.sh`). Without it a restored server has a new ID and every device must be added again.
- Checked by `tests/test_devsync.py` (a stand-in Syncthing) and `tests/test_search.py`.

## SFTP

Members of `files` reach their Drive, shared folders included, over SFTP: `mail.<domain>`, port **2222**, LLDAP
username and password (one factor, as WebDAV). SSH keys aren't set up. Port 22 stays the server's own SSH.
The dev server doesn't publish the port.

SFTPGo's **defender** is on, with its default scores: repeated failed sign-ins ban an address for 30 minutes, on
SFTP, WebDAV and `files.` alike, so a device left with an old password can ban its own network. The private range
`172.16.0.0/12` (Docker's, where the webmail connects from) is never banned: `scripts/setup-defender.py`, run by
`up.sh`. Bans are listed and lifted in SFTPGo's `/web/admin`.

## Network folders

In **Settings > Drive** each person may add up to 5 folders of another **SFTP** server (name, address, port,
account, password or private key, folder there). It shows in their Drive, to them alone, with a server icon.
`mounts.py` makes an SFTPGo virtual folder `net-<user>-<id>`: SFTPGo keeps the secret, encrypted, and connects.
Removing it deletes nothing on the other server, and its files don't count in the person's Drive limit.

SFTPGo connects from inside the stack, so only **public addresses** are accepted; `.env` `DRIVE_NETWORK_HOSTS`
(`host:port`, comma-separated) lets people add private ones, such as the end of a tunnel. The server's host keys
are read when the folder is added and pinned: if they change, remove the folder and add it again. Folders an
administrator attached to a person are listed too, and can't be removed there.

## Sharing folders with people

A person shares one of their own folders with people or groups of LLDAP (Drive: a folder's menu, **Share with people…**), each with a right (read, or read and write) and optionally the right to share on (wiki decision 205, Drive SPEC F34). `sftpgo-hooks/shares.py` keeps `shares.json` in the state volume: the owner, the folder, its device and inode, who has it. SFTPGo gets a folder `share-<id>` mapped to the directory in the owner's home, and each person who has it gets it as a virtual folder in their Drive, with the permissions of their right, where they keep it (`places.py`, as a group's folder). Nothing is copied; the files count in the owner's space. A group is its members at that moment (`hooks.sync_folders`, every minute and at sign-in).

A share follows the folder itself: if it is moved, renamed or deleted, or another folder takes its path, it pauses (nobody has it) and resumes if the same folder returns. Stopping a share deletes nothing. Single files can't be shared: SFTPGo mounts folders only. Who a person may pick follows `.env` `DIRECTORY` ([Directory](#directory)): open, everyone who uses Drive and every team group; private, only the people of their own groups and those groups. Routes: `/drive/shares...` on port 8004 (module docstring of `drive_service.py`).

## Tags

**Tags…** in Drive puts coloured labels on files and folders, one's own or a group's, and **Tags** in its menu lists what carries each (wiki pages **Tags** and Decisions 236 and 241, Drive SPEC F42). A tag gives no access: each person is shown only items at a path of their own Drive which they may list. `sftpgo-hooks/tags.py` keeps them in `tags.db` in the state volume (saved by the nightly export with SQLite's online backup) and follows a renamed or moved file by its inode; Drive also reports its own moves, and an hourly pass marks what is gone and forgets it after 30 days. Network folders carry no tags. Checks: `tests/test_tags.py`.

The **Tags** app (`bulwark-tags`) shows these tags in a panel beside every app of the webmail, with their files and mails. It has its own key (`tags/service`), which lists tags and their items and makes one, nothing more.

## Drive's search

Drive searches a whole Drive by name through konbi's service (`GET /drive/search`,
`sftpgo-hooks/search.py`). There is no index: the files are walked on each question, for four
seconds at most and 200 results. The person's own files and shared folders are searched, not
network folders (another server holds them) or the trash. File contents aren't read.

## Drive's status bar

The space used and allowed under Drive's list comes from `GET /drive/usage`
(`sftpgo-hooks/usage.py`): SFTPGo's own counts for the signed-in person, which their key
can't ask it for, and what Photos holds where Admin shares one space between the two.

## Vault (SECU)

The webmail has two sides, **CORE** (Mail first) and **SECU**, chosen from the list that takes the place
of the Settings entry in the app bar (Settings is at its end). SECU holds the **Vault**
([bulwark-vault](https://git.dev.konbi.cc/konbi/bulwark-vault), its SPEC.md): passwords, cards, identities
and notes, encrypted in the browser. Reviewed by its author only (`docs/SECURITY-REVIEW.md`).

| Service | Is |
|---|---|
| `vaultwarden` | the store (official image, pinned). Its network has no way out and holds only `vault-service`; no web page of its own, no published port; a public name only with `VAULT_APPS_URL` |
| `vault-service` | between Bulwark's plugin proxy and Vaultwarden (`vault-service/service.py`): each person's key, a list of allowed routes, account creation with sign-up closed, and disabling who left the team |

- **Signing in:** the webmail's own sign-in (Authelia) is the only one: Bulwark asks `vault-service` for the
  signed-in person's key. Opening the vault then takes the **master password**, which never leaves the
  browser and can't be recovered.
- **Who:** members of the team group (`TEAM_NAME`) in LLDAP. A new member finds "Create your vault" on
  first opening; whoever leaves the group has their vault disabled within five minutes, and gets it back on
  return. `seed-lldap.py` makes the read-only account `konbi-vault`.
- **Shared vaults:** `VAULT_OWNER` (default: the administrator) may create them.
- **Backup:** in the nightly export (`backup.sh`: `vaultwarden-data`, `vault-service-state`).
- **A forgotten master password:** delete that vault, for good, so the person can start again:
  `docker compose exec -T vault-service python3 - <address> < scripts/delete-vault.py`.
- **Upgrading Vaultwarden:** read its release notes, change the pinned tag, and run
  `sh scripts/interop/run.sh` in konbi-bulwark/plugins/bulwark-vault against the new image first.
- **Bitwarden apps and extensions:** off by default. With `VAULT_APPS_URL=https://vault.<domain>` in `.env` (and its
  DNS record), Caddy serves Vaultwarden's app routes there (no admin page, no sign-up) and Vault's settings show
  what to type in the app. Anyone on the Internet can then try to sign in: the master password is the only
  protection, with the two-step sign-in for who turns it on. Leaving the team still disables the vault.

## VPN (SECU)

Browse with the server's address. SECU holds **VPN**
([bulwark-vpn](https://git.dev.konbi.cc/konbi/bulwark-vpn), its SPEC.md): each person of the team adds their
phone or computer, scans the code in the WireGuard app, and is connected.

- **Parts:** `wg-portal` (WG Portal 2.3.1, WireGuard in its own container) and `vpn-service`, which the app
  talks to through the webmail. WG Portal has no public page and nobody signs in to it.
- **To open:** UDP 51820 (`VPN_PORT`), nothing else. Devices connect to `mail.<domain>` (`VPN_ENDPOINT`).
- **Who:** the team's group. Who leaves it is cut off within a minute. Members of `lldap_admin` see and remove
  everyone's devices. `seed-lldap.py` makes the read-only account `konbi-vpn`.
- **Names and advertising:** devices ask `10.13.13.1`, where AdGuard Home 1.0.2 listens (on wg-portal's
  network, no public page, set up and driven by `vpn-service`). It asks the server's own resolver (`unbound`), or
  `VPN_DNS`; test a public resolver from the server first (Quad9 refused ours). Each person turns ad blocking on
  (the default) or off for their devices; `lldap_admin` keeps the sites it never blocks. No log of queries; only
  24-hour counts. DNS blocking leaves some advertising (a video's own, for one).
- **What passes** (`vpn/firewall.sh`): the internet only. Not the stack or any private network, not other
  devices, not other mail servers (port 25). IPv6 is taken into the tunnel and refused there.
- **Abuse:** the traffic leaves with the mail server's address; a misuse of it can cost the mail its reputation.
- **Known limit:** a device reaching this server's own public services (SFTP, SSH) arrives from a Docker address,
  which SFTPGo's defender never bans. Only the team's devices can do that.
- **Backup:** in the nightly export (`backup.sh`: `vpn-data`, `vpn-service-state`, `vpn-adguard-conf`). `VPN_DB_PASSPHRASE` in
  `.env` opens it.

## Settings and the directory

The accounts live in LLDAP, so the webmail runs with `MANAGED_ACCOUNTS=true`: Settings has no
mail-server password or two-step sign-in, no other accounts to add, no sending addresses to create or
delete (names and signatures stay editable; aliases are set in **Users & groups**), no API or
encryption keys, masked addresses, server name or account export. The **Account** app
(`bulwark-account`) takes their place: the person's picture on **Account**, the password on
**Security**. The picture is LLDAP's `avatar` attribute; the webmail shows it beside the person's
mail (with `DIRECTORY=private`, to the members of their groups only).

## The team's week

Calendar has a **Team** page (`/calendar/team`): one row per person, a week across. People's own
calendars share **free/busy only** (no titles) with the team group when they sign in
(`install-plugins.py` sets `organisation.calendars.freeBusyGroup`, again if emptied); titles
show for calendars shared with the team for reading. "+" in a cell starts an event with that
person invited. Made-up colleagues to try it: `python3 -I scripts/demo-team.py` on the server
(`… remove` deletes the accounts).

## Appointments

Each person has a public link, `https://meet.<domain>/rdv/<username>-<code>`, where anyone books a
free time: with a TALK video meeting or not. The webmail's Appointments page (plugin
`bulwark-booking`, its SPEC.md) sets the types and lists what is booked. `booking-service` computes
the free times from the person's calendars, writes the event and mails both sides.

It signs in as each person through `booking@<domain>`, which has Stalwart's `impersonate`
(`scripts/setup-stalwart.sh`): like the webmail's and the backup's accounts, its password opens
every mailbox. It is in `.env` (`BOOKING_MAIL_PASSWORD`), and this service is reachable from
outside (the `/rdv/` pages only). Its state is in the backup (`booking-service-state`).
Check: `python3 tests/test_booking.py`.

## Home and the app bar

The webmail's **Home** page (`/home`) lists every app. In **Settings > Appearance > Bar and Home**,
each person chooses the apps of the phone's bar (Mail, Home and up to five others, in their order),
those of the computer's rail, and whether the webmail opens on Home. The choices follow the account.

## On demand

Some heavy parts run only when used (wiki decisions 291 and 298). `switch`, the only container
with Docker's socket (no network, acts only on the services its `SWITCH` names, of this project),
starts them when their note is fresh and stops them once it is older than their delay:

| Services | Noted by | Stopped after |
|---|---|---|
| `meet-jicofo`, `meet-jvb` (~330 MB) | `meet-waker`, at each meeting's page and while a meeting is held | 15 min |
| `zerobyte` (~120 MB) | `backup-service`, before each call: the Backups app, a backup (polled every 5 s while it runs) | 10 min |

A deploy starts them all; they stop again after their delay. `docker compose logs switch` says
when. Zerobyte's own daily repository check does not run while it is stopped.

## Backups (SECU)

Zerobyte (`zerobyte`, Restic) keeps encrypted copies on servers elsewhere, and the **Backups** app
of the webmail (plugin `bulwark-backup`, served by `backup-service`) drives it.

- **Everyone** with a mail account backs up their own mail, contacts, calendars, Drive and photos to a
  destination they choose, and sees only that. Mail, contacts and calendars are first written as
  files (`.eml`, `.vcf`, `.ics`) in the `backup-people` volume, read from Stalwart as the person by
  the `backup-reader` account (`impersonate`): mail takes its size twice on the server. Not
  included: shared folders and address books, the Vault.
- **Administrators** (`lldap_admin`) also have the whole server: the nightly export of
  `scripts/backup.sh` (BACKUP.md) with the Drive and Photos files. Run
  `sudo scripts/prepare-backup.sh` once on the server, or there is nothing to send.
- **Destination:** one per backup, SFTP (the app shows that backup's own key to add there, and the
  destination's fingerprint to check) or S3-compatible storage. People who aren't administrators can
  only name a server on the Internet; `BACKUP_PRIVATE_HOSTS` names the exceptions (a NAS on the
  server's network). The address is checked when it is saved; an S3 name is looked up again at each
  backup.
- **When:** daily around 04:00 UTC by default, one backup at a time; 7 daily, 4 weekly and 6 monthly
  backups are kept. People's data is current at that moment; Drive and Photos files too.
- **A mail after each backup,** done or failed: to the person, or to the administrators for the
  server's (also when the nightly export is old or failed). Sent by `no-reply@` in the language the
  app was last opened in; a phone with the webmail's notifications announces it. No mail at all
  means the backup didn't run: the service or the server is down.
- **Recovery key:** one per backup, downloaded from the app and kept away from the server.
- **Looking inside:** browse a backup and download a file (25 MB at most). Restoring the whole
  server: BACKUP.md. A person's files are restored with Restic and their recovery key.
- Zerobyte has no public page: `backup-service` makes its one account and closes sign-up.
  `BACKUP_APP_SECRET` encrypts its settings: never change it.
- A server that can write to its backups can also destroy them if it is broken into. For the whole
  server, keep a second copy it can't write to: a backup server that fetches the export
  (BACKUP.md), or a destination with append-only or object-lock storage.

## TALK

The rail's TALK side: team chat now (Chatto), meetings (Jitsi) and notes (Memos) to come.

Chat is the `bulwark-chatto` plugin over Chatto 0.6.0 (`chat-nats`, `chat-init`, `chatto`,
`chat-service`, `chat-relay`).

- Who has it: the team group (`TEAM_NAME`). `chat-service` reads LLDAP (account `konbi-chat`,
  read-only), makes each member's Chatto account and deactivates it when they leave.
- Sign-in: the webmail's (Authelia). The plugin gets a token through Bulwark's proxy; the
  browser never sees it. Chatto's own web and mobile apps are not published.
- Calls: left to meetings (Jitsi, below); no LiveKit.
- Rooms at first start, everyone in them: général, annonces (administrators write), entraide,
  pause-café. Set once: renaming or archiving one is kept.
- Secrets: `scripts/gen-chat-secrets.sh` (run by `up.sh`).

Memos are Memos (`memos`), with no public address: the webmail's Memos page is the way in.
`chat-service` makes each member's account on first use (`memos.py`), the webmail's proxy
holds a token of theirs, and the account of someone who leaves is archived. A memo is the
person's own or the team's. Feed publishes articles there and Photos pictures, each as a private
memo, with a token of its own (`news/memos`, `photos/memos`).

**Chat on closed devices:** the push relay brings the webmail's worker
`{"@type":"StateChange","changed":{"chat":{"ChatMessage":"1"}}}` on a person's subscription (the
one mail uses), with no content. The worker then asks the webmail (`/api/push/chat`, with the
login's cookies), which asks `chat-service` (`/latest`): who wrote, where, the start of the
message, and the address the click opens. Signed out, or under "Push without sender and
subject" or the app lock, it only says "New message". `chat-service` reads each person's Chat
notifications every 8 seconds (`signals.py`): what is still unread one pass later is
signalled, at most every 25 seconds. That is Chatto's own choice of what deserves it (direct
messages, mentions, replies, invitations, and the person's settings; not plain messages in a
room), without reactions and followed threads. `backup-service` sends the signal
(`chatsignal.py`), as it may already open a person's mail account.
`scripts/test-chat-push.py` sends one by hand.

Meetings are Jitsi (`meet-web`, `meet-prosody`, `meet-jicofo`, `meet-jvb`).

- Address: `MEET_URL` in `.env`, `https://mail.<domain>:8443` unless set. For a name of their
  own, create the DNS record, then `MEET_URL=https://meet.<domain>` and run `up.sh`.
- Open to the world: that port, and UDP 10000 (sound and picture). Behind NAT, or if people
  join but hear nothing, set `MEET_PUBLIC_IP` in `.env`.
- TALK's rail has them as a page of their own, "Meetings": start one, make a link to send, join
  by link, and the last ones (kept by `chat-service`, with its state).
- Members open them in the webmail, with a 12 hour token from `chat-service`. A guest has the
  link only, and waits until a member is there. Nothing is recorded.
- On demand: `meet-jicofo` and `meet-jvb` (Java, about 330 MB) run only while meetings are
  held. Opening a meeting's page asks `meet-waker` (through Caddy), which shows "Starting the
  meeting…" until both are ready, then Jitsi's page. The `switch` (see "On demand" below)
  starts them and stops them 15 minutes after the last visit or meeting. A deploy starts them;
  they stop again 15 minutes later. `docker compose logs switch` says when.
- Nightly backup: Chatto's own, encrypted (`ram/db/chat/`), and `chat-service`'s state (BACKUP.md).

## Feed (once News)

Called Feed since bulwark-news 2.0.0 (ids, services and paths keep the name `news`, so that upgrades go on working). The webmail's third side: each person's own sources, sorted by tags (`bulwark-news`,
`news-service`). Everyone with a mail account has one; it starts from `news-service/feeds.txt` and
`themes.json`, and is worked on only while the person uses it (seen in the last week).

- `news-service` sorts with a small model in its image and keeps what is each person's: tags,
  suggestions, a key. Their feeds are in a Miniflux account of their own; RSS-Bridge makes feeds
  for sites without one. Miniflux and RSS-Bridge sit on a network that holds nothing else of the
  stack but `news-service`.
- Leaves the server: the pages of the sources and of the sites they link to, and, for a tag a
  person adds, its word to Bing News. For a category, its word to OpenStreetMap (is it a place?);
  for a category a person added, and for a place, its names to the feed searches of Feedly and
  WordPress.com. Pictures are fetched by the server, not by the browser.
- Translation (English, French, German, Japanese): titles and opened articles, into the reading language
  chosen in the app (by default the webmail's), by OPUS-MT models in the image, and
  FuguMT (S. Takahashi, CC BY-SA 4.0) for Japanese; French and German go through English to and
  from Japanese. Nothing leaves the
  server for it.
- **Podcasts** (`news-service/podcasts.py`): a person's shows are Miniflux feeds of their own, in a category
  that the news leave out (`reader.PODCASTS`); Miniflux fetches them and keeps the episodes and which are read.
  How far one was heard is kept in `podcasts/<person>.json`. The episode's sound and the show's picture come
  through the service (by pieces of 8 MB, ranges passed on), so no browser calls another site. The page keeps
  playing in the webmail's other apps, with five small bars in the app bar. A show is found by its feed's
  address or by name in the fyyd directory (a German, free directory without a key): only the typed words leave.
- **Explore** (`news-service/explore.py`): a directory in categories and sub-categories (`directory.txt`, then
  the lists `catalog.txt` and `feeds.txt`), filtered by language, kind (sites, podcasts) and "readable here" (free
  and not only excerpts). Each site is looked at once in the background (language, feed, paywall, the page's own
  description) and kept for everyone. "Follow" adds a source, or a podcast. Shown like the web's early directories:
  the front page lists the categories with their sub-categories as links, a category page lists its sites with a line
  about each. The podcasts have their own directory, `podcasts-directory.txt` ("feed | title | author | about |
  language" under "# Category" and "## Sub-category"), made once by looking the shows up by name (iTunes search, then
  each feed's own description: the server never asks iTunes); the typed search adds what fyyd knows.
  Article pictures: up to 12 MB are read (a larger hero image is made small here), not 2 MB.
- Kept two weeks: articles (Miniflux) and what was read. Saved with the nightly backup (BACKUP.md).
- Memory: `news-service` takes about 900 MB with its sorting model and up to 300 MB more with two
  translation models. Count it before putting it on a 4 GB server.
- Check: `tests/test_news_service.py` and `tests/test_podcasts_explore.py` (in the service's image).

## Photos without a public address

`PHOTOS_URL=http://immich-server:2283` and `PHOTOS_SITE=http://photos.invalid` in `.env` keep Photos inside the
stack: the webmail shows, uploads and edits as before, through its own proxy. There are then no shared links,
phone app, Immich site or sign-in with Authelia on it, and a video over 25 MB can neither be played nor
downloaded from the webmail. Needs bulwark-immich 1.11.0.

## DNS records

The mail server makes its DKIM keys itself and signs with them. Receivers need their public part
in the DNS.

**With a Cloudflare token** (`CLOUDFLARE_API_TOKEN` in `.env`, then `scripts/up.sh`), the mail
server publishes and keeps its records itself: DKIM, with new keys every 90 days; SPF
(`v=spf1 mx -all` on the mail domain, `v=spf1 a -all` on its own name); TLS reports. It
**replaces** what those names held. MX, DMARC and every other record stay yours. Make the token
for this alone: right to edit the DNS of the mail domain's zone only, usable from the server's
address only. Whoever holds it can change the whole zone. The mail domain must be the zone
itself, not a name under it. Removing the token from `.env` doesn't switch the domain back to
manual.

**Without it**, copy the `_domainkey` TXT records of the domain's zone file (`dnsZoneFile`, read
in recovery mode) to the DNS, and add on `stalwart.<BASE_DOMAIN>` the TXT record `v=spf1 a -all`.
A new installation has new keys; they aren't renewed.

## Users & groups: people, accounts and groups

Administrators (members of `lldap_admin`) have **Admin** in Settings > Add-ons (plugin
`bulwark-admin`, listed only for them; webmail konbi28 and later). It invites people, changes
their groups, addresses and limits, disables, enables and deletes them, and keeps a journal.

- **Service:** `admin-service` (same image as `sftpgo-hooks`, port 8005 inside the stack,
  `sftpgo-hooks/admin_service.py`). It alone holds the LLDAP administrator's password. Bulwark
  gives each administrator a key (`admin/service` in `PLUGIN_PROVISION`, only for `lldap_admin`
  members) and the service asks LLDAP on every call whether that person still is one.
- **Inviting** makes the LLDAP account (the person's outside address is the attribute
  `inviteEmail`), the groups, the mailbox (a probe that makes Stalwart create it), the Drive
  account and the Photos account, then a one-time link (7 days) to
  `https://mail.<domain>/invite/<token>`, a page of the service (port 8006) where the person
  chooses a password. **The service sends the invitation** to the outside address, from
  `no-reply@<domain>` (`MAILER_PASSWORD`), with the administrator as Reply-To, in their webmail language (en,
  fr, de); the page behind the link follows the reader's browser. If it can't, Admin shows the
  link once: "Write the invitation" opens the webmail's composer with it.
- **Home > Administration** (webmail konbi106, bulwark-admin 0.10.0): for administrators only, under
  the apps. **Second factor** lists each person's authenticator app and security keys (dates and
  counts, never a secret) and resets them for a lost phone (journaled; they set one up again at
  their next sign-in). Authelia has no API for it: admin-service reads and writes Authelia's
  SQLite database (`authelia-data` at `/authelia`, `sftpgo-hooks/admin_mfa.py`), so Authelia
  runs as the same user (`PUID`/`PGID` 65534 in `compose.yaml`). Then the servers' own consoles,
  opened in a new tab, each with its own sign-in: **Mail server** (`stalwart.`, `STALWART_ADMIN_URL`)
  and **File server** (SFTPGo's `/web/admin` behind Authelia, `SFTPGO_ADMIN_URL`).
  A step that fails is shown on the person and retried with "Try again".
- **Disable** removes the groups (remembered) and makes the password unusable; **enable** restores
  them and makes a new link. **Delete** removes the LLDAP account and leaves mail, files and photos
  in place: nothing removes them yet (the 30 days of the specification are not built).
- **Space:** one limit per person for mail, Drive and Photos together (5 GB by default, in
  Defaults or per person). Every 5 minutes (`SPACE_SECONDS`) `admin_quota.py` measures what each
  person holds in SFTPGo and Immich and sets each server's limit to that plus what is left of the
  total, so nobody can pass the total by more than they add between two rounds. The Drive limit is
  also written to `limits.json` (volume `admin-state`, read-only in `sftpgo-hooks`), which keeps
  SFTPGo's sign-in hook from putting the default back. **Mail is not counted** (Stalwart is left
  alone; it needs an account allowed to read and set quotas). People made before Admin have no
  space set: nothing limits them until an administrator sets one.
- **Not yet:** last sign-in is empty.
- **Journal:** `/admin-state/journal.jsonl` (volume `admin-state`), written before each change.
- Tests: `tests/test_admin_service.py` (LLDAP and the other servers faked), run like the others.

**Users & groups** (the plugin's name since 0.6.0) also manages groups: create, rename, delete, members and
addresses (`sftpgo-hooks/admin_groups.py`). A renamed group's shared folder stays on its directory; a deleted
group's files are kept under a `retired-<name>-<time>` folder in SFTPGo. `mail`, `files`, the team and `lldap_*`
can't be renamed or deleted.

## Password page

Everybody has **Password** in Settings > Add-ons (plugin `bulwark-account`): the current password,
the new one twice (10 characters or more). `admin-service` checks the current password by an
LDAP bind as the person (5 wrong tries in 10 minutes stop it), then sets the new one in LLDAP,
which Authelia, Stalwart and SFTPGo all check. The key (`account/service` in `PLUGIN_PROVISION`)
opens that one route and nothing of Admin. Authelia's own page (`auth.<domain>`) still works.
**Forgot your password:** the sign-in page's *Reset password* goes to `https://mail.<domain>/forgot`
(Authelia's `password_reset.custom_url`; its own reset stays off). Someone enters a username or an
address; if that account has an outside address on file (set when invited) and isn't disabled, a
one-time link (1 hour) is mailed there by `admin-service` as `no-reply@` (LLDAP account `mailer`,
`MAILER_PASSWORD`). The page answers the same whoever matched; 3 asks an hour per name, 10 per
address. The link opens the same page as an invitation. An administrator can still send a new
link (Admin, "New link to choose a password"). People made before Admin have no outside address:
set one in Admin first.

## Not ready for real use

This is a development stack, and the install instructions above are not a production deployment recipe. Before using it for real data, close or explicitly accept these operational gaps:

- **Mail delivery needs production DNS work.** Set the server IP's reverse DNS to
  `stalwart.<BASE_DOMAIN>` at the hosting provider and configure/verify MX, SPF, DKIM and DMARC
  for the real mail domain. Stalwart can publish DKIM and SPF through Cloudflare when configured;
  see [DNS records](#dns-records). The dev mail domain `konbi.test` cannot send real mail.
- **Second-factor codes and password resets go out by mail** through Stalwart as `no-reply@`
  (since 2026-12-14 for Authelia's codes). A code sent to an address on this server is read in
  the webmail, so set up a second factor while still signed in, or read it in a mail program.
  Password reset by mail needs an outside address on the account and working outbound mail.
- **Backups are implemented; the whole stack was restored once, in isolation.** On 2026-12-08 the export was
  pulled over SFTP and all 15 services booted from it on the build server, with their data checked (directory,
  mail, Drive files byte for byte, Photos originals, Syncthing identity). Not yet: the browser interface, mail
  sending, a restore from Zerobyte's Restic repository, and a restore onto a server with the real domain. See
  [Backup and restore](BACKUP.md) and `dev/restore/`.
- **The production release path is incomplete.** `send.sh` still takes images and plugin ZIPs from
  local builds and sibling repositories. The Compose deployment should use immutable registry and
  package artifacts; see the root [deployment artifact policy](../README.md#deployment-artifact-policy).
- **Updates are not rehearsed.** Practice an update and rollback on a disposable server, including
  configuration changes that require recreating Caddy or Authelia, before adopting a production
  release process.

## Checks

Unit tests of `sftpgo-hooks`, each run as
`docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" sftpgo-hooks python3 /tests/<file>`:

| File | What it checks |
|---|---|
| `test_drive_service.py` | Drive's service on port 8004, and which keys are handed out |
| `test_key_routes.py` | Which plugin key opens which route |
| `test_penpot_sync.py` | Penpot's accounts and shared team from LLDAP (Penpot faked) |
| `test_places.py` | Moving shared folders |
| `test_shares.py` | Folders shared with people and groups: rights, groups, re-sharing, a folder that moves, who may be picked |
| `test_search.py` | Drive's search by name |
| `test_provision.py` | Whom a request for a key is for |
| `test_immich_keys.py` | Names of the Photos keys and accounts made for people |
| `test_sync_directory.py` | Which team address book cards are added, changed and removed (on the host: `python3 -I tests/test_sync_directory.py`) |
| `test_install.py` | Which accounts an install makes, and how the Immich key is kept (on the host: `python3 -I tests/test_install.py`) |

`./scripts/test.sh` runs the checks against the running stack. In a browser,
`tests/e2e_keep_pages.py` (not part of it): Drive stays loaded while Calendar and Mail are
open, and the menu returns to the same place.

## Lists

**Set aside for now** (wiki decision 286): `send.sh` no longer ships `bulwark-lists`,
`install-plugins.py` turns it off, and `lists-service` runs only where `COMPOSE_PROFILES` says
`lists` (with the plugin's zip installed by hand). The volume `lists-data` stays.

A team's daily checklists and reports, in the webmail (`bulwark-lists`): today, filling in on a
phone (boxes, temperatures against their limits, a note, a photo), follow-up over seven days with a
spreadsheet of 30, and new lists from ready-made ones (in French),
dish sheets written by head office, and reports followed until someone says what was done. The hour
shown is the server's and nothing is erased (a place removed is archived).

`lists-service` is [PocketBase](https://pocketbase.io) (MIT, pinned release) with konbi's hooks
(`lists-service/pb_hooks`). Its own API and dashboard are closed: the hooks answer `/provision`
(Bulwark's, signed) and `/konbi` (the app's, with the person's key), and only the webmail reaches it.

**Who sees what.** `LISTS_ADMINS` (by default the administrator) makes places and names their
people: *staff* see and fill in their place's lists, a *manager* also follows and changes them.

Check the service: `docker build -t konbi-lists-service:1.2.0 lists-service && tests/lists_smoke.sh`.

## Documentation

help.konbi.cc (the help and the install guide) is no longer part of the stack: since 2026-12-14
it is built and served on forge.konbi.cc, from pages written through a Drive network folder
(docs repository, `forge/`).

## Bullets

**Set aside** (2026-12-14, wiki decision 294: "cool but too complex"). Off unless `.env` has
`COMPOSE_PROFILES` with `bullets` and `BULLETS_URL=https://bullets.<domain>` (and its DNS record);
without `BULLETS_URL`, Drive shows no Bullets. People's Bullets folders stay in Drive as plain
Markdown files; the volume `bullets-data` (settings, indexes) is kept.

SilverBullet 3 as each person's notebook, inside Drive: the **Bullets** folder of their Drive
opens as SilverBullet, whose pages are that folder's Markdown files (Drive SPEC F45, wiki decision 271).

- **Address:** `bullets.<domain>` (a DNS record, like `text.` and `draw.`). Nobody types it: Drive
  shows it, laid over its own page by the webmail (konbi92 or later).
- **Sign-in:** Authelia's (the webmail's session). SilverBullet keeps no accounts: Caddy lets a
  person reach `/<their name>/` only, and closes SilverBullet's own sign-in, dashboard, setup,
  shell, proxy, headless browser, MCP and revisions.
- **Spaces:** `bullets-service` (`sftpgo-hooks/bullets.py`) makes a person's space the first time
  they open it: folder `<their Drive>/Bullets`, written as SFTPGo's user (uid 1000). On an empty
  server it runs SilverBullet's setup first, with the administrator `konbi-admin` and
  `BULLETS_ADMIN_PASSWORD` (made by `scripts/gen-secrets.sh`). Someone without a Drive gets none.
- **Network:** `bullets` and `bullets-service` are on a network of their own with Caddy, with no
  way out. SilverBullet's dashboard answers only on its internal address (`http://bullets:3000`).
- **Backup:** the pages are Drive's files. The volume `bullets-data` (settings, spaces) is saved
  each night; its search indexes are not, they are rebuilt.
- **Test:** `docker compose run --rm --no-deps -T -v "$PWD/tests:/tests:ro" bullets-service python3 /tests/test_bullets.py`.

## Penpot

Penpot 2.20 (MPL-2.0): designs, prototypes and design systems, in the browser (wiki decision 272).
On the webmail's **Home** page only (not in its menu), shown inside it.

- **Turn it on:** a DNS record `penpot.<domain>`, then in `.env` `COMPOSE_PROFILES=penpot` and
  `PENPOT_URL=https://penpot.<domain>`; `./scripts/up.sh`. Off by default: it needs about 1.5 GB
  of memory (six containers: front, back, exporter, MCP, PostgreSQL, Valkey).
- **Turn it off:** take `penpot` out of `COMPOSE_PROFILES` and empty `PENPOT_URL` in `.env`, then
  `docker compose --profile penpot rm -sf penpot-frontend penpot-backend penpot-exporter penpot-mcp
  penpot-db penpot-valkey penpot-sync` and `./scripts/up.sh` (its tile leaves Home). Its volumes
  (`penpot-db`, `penpot-assets`) stay, and so does the last night's dump; turning it back on finds
  everything again.
- **Sign-in:** konbi's account only (OIDC, Authelia client `penpot`, no "allow?" page, the address
  and name in the ID token: claims policy `id-token-profile`). Penpot's own passwords and
  registration are off. Penpot's
  sign-in screen never shows: `signin/penpot.js` (loaded by Caddy through Penpot's first script,
  `js/event-callbacks.js`) starts konbi's sign-in by itself. Inside the webmail, when Authelia's
  session has ended, a button opens it in a tab (Authelia's page refuses to be framed) and Penpot
  opens by itself once it is done. Signing out of Penpot signs straight back in: sign out of konbi.
- **Accounts from LLDAP:** `penpot-sync` (`sftpgo-hooks/penpot_sync.py`, every minute) gives each
  person in LLDAP a Penpot account before their first sign-in (service accounts left out), with
  LLDAP's name. Everyone is in one shared team named after `TEAM_NAME`, LLDAP's administrators as
  its administrators, one of them its owner; each person also keeps their own drafts. Someone
  removed from LLDAP is blocked in Penpot, signed out (sessions and access keys deleted) and leaves
  the shared team; their files stay, and they are unblocked if they come back. Penpot accounts of
  its own (Claude's) are left alone. Accounts are made through Penpot's PREPL, which listens on
  the back's localhost only: `penpot-sync` shares the back's network. Once by hand:
  `docker compose run --rm penpot-sync python3 /app/penpot_sync.py --once`.
- **Teams:** other teams are made in Penpot, and anyone can be added since everyone has an account.
- **AI:** Penpot's MCP server is on: each person can make a key in Penpot (**Your account >
  Integrations**) for an assistant that reads and edits their files.
- **Backup:** its database (`pg_dumpall`, like Immich's) and `penpot-assets` (images, fonts),
  each night.
- **Network:** the front fetches Google fonts and Penpot's libraries through itself; telemetry is
  off.

## Removed parts

Some parts of the stack were optional in earlier releases. They are no longer in this
repository; the tag `CORE-1.0RC` has their compose files, services, scripts and tests. Their
code stays there, and a part is brought back only when a customer asks for it (wiki decision
141): its files from the tag, and in the webmail what it needs (removed in konbi25). Team chat
is back, without its calls ("TALK" above).

A stack that ran one of them keeps what it made, unused. Nothing here deletes it:

- containers: `docker compose up -d --remove-orphans` removes any still there;
- the parts' volumes, and their lines in `.env`;
- the service accounts they created in LLDAP (and, for mail accounts, in Stalwart): the
  names are in the compose files and scripts of the tag `CORE-1.0RC`; delete them in LLDAP
  and in Stalwart;
- the groups made for their projects, with their LLDAP attributes. A project made from a Drive
  folder had no shared folder of its own; its group now gets an empty one, like any group;
- their webmail apps: switch them off or remove them in the webmail's admin (`/admin`).
