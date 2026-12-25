# bulwark-sftpgo: specification

Status (2026-11-30): built up to 0.33.0 and on konbi's dev server; M1 to M5 done, 1.0.0
not released (section 10) · Owner: konbi · Plugin id: `sftpgo` · First draft 2026-11-26

## 1. Goal

Connect Bulwark Mail to SFTPGo so people can move files between mail and
their SFTPGo storage without downloading and re-uploading by hand:

1. attach files that live on SFTPGo to a message, as copies or as share links;
2. send large attachments as SFTPGo share links instead of attaching them;
3. save attachments, and whole messages, to SFTPGo;
4. ask someone to send files, with an SFTPGo upload link;
5. browse and manage SFTPGo files on a page inside Bulwark.

The Nextcloud plugin in
[bulwarkmail/plugins](https://github.com/bulwarkmail/plugins/tree/main/nextcloud)
covers the same use cases for Nextcloud. This plugin follows its UX and code
layout wherever SFTPGo allows, so users of both find the same things in the
same places.

### Out of scope (v1)

- Administering SFTPGo (users, groups, quotas, folders, event rules).
- Editing files in the browser.
- Syncing a mail folder with SFTPGo automatically. Saving is always an action the user starts.
- SFTPGo admin API keys. The plugin acts only as the SFTPGo user it is connected as.

## 2. Target versions

| Component | Version | Notes |
|---|---|---|
| Bulwark | 1.22.0 (our fork, `konbi/konbi-bulwark`) | `minAppVersion` **1.20.0**, for `optionalPermissions` and the composer API |
| SFTPGo | 2.7.x (our fork, `konbi/konbi-sftpgo`) | REST API v2, user scope only |
| Stalwart | any version Bulwark supports (`konbi/konbi-stalwart`) | not used by the plugin directly |
| Authelia | 4.39.x (`konbi/konbi-authelia`) | sign-in for SFTPGo (OIDC) and the admin pages (§4a) |
| LLDAP | 0.6.x | user and group directory, the single place accounts are created (§4a) |

## 3. Architecture

```
 Bulwark (browser)                Bulwark server              SFTPGo
 ┌──────────────────────┐        ┌──────────────────┐        ┌──────────────────┐
 │ plugin iframes       │ api.*  │ plugin proxy     │ HTTPS  │ /api/v2/user/*   │
 │ (background + slots) ├───────►│ adds the API key ├───────►│ /web/client/...  │
 │ no network of own    │        │ (never sent to   │        │ (share pages)    │
 └──────────────────────┘        │  the browser)    │        └──────────────────┘
                                 └──────────────────┘
```

- Every request to SFTPGo goes through `api.proxy.fetch('sftpgo', url, …)`.
  The plugin never sees the secret.
- Files move through the browser as bytes:
  - SFTPGo to mail: `proxy.fetch` with `responseType: 'arraybuffer'`, then
    `api.jmap.uploadBlob`, then `api.composer.attach`.
  - Mail to SFTPGo: `api.email.getAttachment` / `getRaw`, then a proxy `POST /user/files/upload`.
- The proxy can't reach private addresses by default. If SFTPGo runs on a
  LAN or the same host, the Bulwark admin must list its origin in
  `PLUGIN_PROXY_PRIVATE_ORIGINS`.

### Code layout (mirrors the Nextcloud plugin)

```
src/index.js              slots, hooks, activate: wiring only
src/lib/client.js         SFTPGo REST client (paths, errors, retries)
src/lib/connection.js     connect / disconnect / status
src/lib/paths.js          path joining, encoding, name de-duplication
src/lib/attach.js         SFTPGo to composer
src/lib/save.js           mail to SFTPGo
src/lib/shares.js         share links (read and upload scope)
src/lib/format.js         sizes, dates, link blocks for the message body
src/lib/errors.js         SFTPGo and proxy errors turned into user messages
src/ui/*.js               dialogs, picker, page (UI kit only)
test/*.test.mjs           unit tests against test-utils/fake-api.mjs
```

## 4. Authentication

SFTPGo's user REST API accepts two things: a short-lived JWT
(`Authorization: Bearer`, issued by `GET /api/v2/user/token` with Basic auth),
or an API key (`X-SFTPGO-API-KEY` header). The Bulwark proxy sets the auth
header itself and doesn't let a plugin set `Authorization`. That makes the
JWT unusable, so **the plugin authenticates with an API key**.

### v1: API key per user (works with unmodified SFTPGo)

Manifest credential:

```json
"credentials": {
  "sftpgo": {
    "label": "SFTPGo",
    "scope": "user",
    "inject": { "type": "header", "name": "X-API-Key", "prefix": "" }
  }
}
```

Bulwark only lets a credential put its secret into a fixed list of headers
(`Authorization`, `X-API-Key` and a few others; `CREDENTIAL_HEADER_NAMES` in
`lib/plugin-secrets/credentials.ts`). `X-SFTPGO-API-KEY` isn't on it, so the
plugin sends `X-API-Key` and the reverse proxy in front of SFTPGo renames it
(`request_header` in Caddy, see konbi/infra `stack/caddy/Caddyfile`). Once
Bulwark lists `X-SFTPGO-API-KEY` (konbi-bulwark issue), the manifest switches
to it and the rename goes away.

Bulwark also needs plugins turned on in the admin policy (`pluginsEnabled`).

Setting it up:

1. An SFTPGo admin enables **Allow API key authentication** on the user (or
   their group), and creates an API key with **scope user** that is
   associated with that user.
2. In Bulwark, with the admin setting `signIn` off, the user chooses
   **Connect** in the Drive app. The host's dialog asks for the server and the key.
   If the admin set `serverUrl` (see §7), the server is fixed and isn't asked.
3. The plugin checks the connection with `GET /api/v2/user/dirs?path=/` and
   shows "Connected to SFTPGo at files.example.com".

Upstream SFTPGo refuses API keys on `/user/profile` (and on password, 2FA
and logout routes). With an API key the plugin therefore can't read the
username, quota or the user's web client restrictions
(`shares-disabled`, `shares-without-password-disabled`). It learns
restrictions from the 403 that SFTPGo returns when an action isn't allowed.
S3 (§10) lifts this in our fork.

Drawback: SFTPGo only lets admins create API keys, so every user needs an
admin to issue one.

### v1.5: one-click sign-in through konbi-connect (built, then removed)

**Not used any more** (konbi wiki decisions 37 and 111): each person's key is issued by
itself (`sftpgo-hooks/provision.py`), so the connect service and its `/konbi-connect`
routes were removed on 2026-11-29. The plugin keeps its side, with the admin setting
`signIn` off. What follows is how it worked.

The same result as v2 below, without patching SFTPGo. A small service next to
SFTPGo (`connect.py` in konbi/infra `stack/sftpgo-hooks`, served under
`https://files.<domain>/konbi-connect/`) runs a login flow shaped like
Nextcloud's Login Flow v2:

1. **Connect SFTPGo** calls `api.proxy.connect('sftpgo', { mode: 'signin' })`;
   the host's dialog approves the server.
2. The plugin starts a flow: `POST /konbi-connect/flow` → `{ login_url,
   poll_endpoint, poll_token, code }`. Both addresses must be on the approved
   server, or the plugin refuses.
3. The plugin opens `login_url` and shows the code. The page sits behind
   Authelia (forward-auth sets `Remote-User`), shows the account and the same
   code, and asks **Allow**.
4. On Allow, the service creates a user-scope API key named "Bulwark Mail" for
   that account with SFTPGo's admin API (deleting the user's previous one, and
   creating the SFTPGo user if they never signed in there).
5. The plugin polls `POST /konbi-connect/poll` with `capture: { secret:
   'api_key', username: 'username' }`: 404 while pending, 200 once. The proxy
   stores the key; the plugin never sees it.
6. (Until 0.31.1 the plugin's page in Settings had **Disconnect**, which called
   `POST /konbi-connect/revoke`. Removed with that page, F1: keys are revoked in SFTPGo.)

Safeguards: `flow` and `poll` only answer requests from inside the stack's
network (Bulwark's server), so nobody on the internet can start a flow; flows
expire after 10 minutes and are single-use; the page names the account and the
code and protects its form with a per-flow nonce bound to the signed-in user;
Caddy drops client-sent `Remote-User` headers before Authelia sets them. The
remaining risk is the one every login flow has: a signed-in Bulwark user could
send their approve link to someone else and ask them to click Allow. The code
on both screens is there to make that obvious.

Admin config `signIn` (default true) turns this on; with it off, or when the
server has no `/konbi-connect` (404), users paste an admin-issued key (v1).
This covers what S1's login flow was for; S1 stays open only if we want it in
SFTPGo itself.

### v2: self-service sign-in (needs a patch in konbi-sftpgo)

This adds a Nextcloud-style login flow to our SFTPGo fork:

- `POST /api/v2/user/loginflow` returns `{ login_url, poll_token }`.
- The user opens `login_url` (`api.ui.openExternalUrl`), signs in to the
  SFTPGo web client and approves "Bulwark Mail". With the platform in §4a,
  the sign-in goes through Authelia, which handles 2FA and is usually
  already signed in.
- SFTPGo creates a user-scope API key named "Bulwark Mail (<date>)".
- The plugin polls `POST /api/v2/user/loginflow/poll` through the proxy with
  `capture: { secret: 'api_key', username: 'username' }`. The proxy stores
  the key, and the plugin never sees it.
- **Disconnect** revokes the key in SFTPGo, using a new
  `DELETE /api/v2/user/apikeys/self` endpoint.

v2 is the plugin's only change to SFTPGo itself. It is tracked separately
(see §10). It isn't needed to ship v1, but with Authelia (§4a) it is the
intended default.

## 4a. Identity and provisioning (platform)

This section describes the platform the plugin runs on, not the plugin
itself. The plugin has to fit into it, and it changes how §4 works.

### Roles

Running in the dev stack (`konbi/infra`, `stack/`) since 2026-11-26.

| Component | Role |
|---|---|
| **LLDAP** | The source of truth for people and groups. An admin creates a user once (uid, display name, `mail`, aliases, groups). |
| **Stalwart** | Uses LLDAP as its **only** directory (Stalwart 1.x accepts one): looks up accounts, aliases and groups, and checks passwords with an LDAP bind. It is also the **OAuth/OIDC provider for Bulwark**. Its built-in file storage is disabled (SFTPGo replaces it). |
| **Bulwark** | Signs users in through Stalwart's OAuth provider (`OAUTH_ISSUER_URL` = Stalwart), then talks JMAP to Stalwart with that token. |
| **Authelia** | Reads users from LLDAP. OIDC provider for **SFTPGo**; forward-auth with 2FA in front of the admin pages (LLDAP UI, SFTPGo admin). Not used by Bulwark or Stalwart. |
| **SFTPGo** | Web client signs in with Authelia (`username_field: preferred_username`). WebDAV checks LLDAP passwords through an external auth hook. A **pre-login hook** creates the SFTPGo user on first sign-in for members of `files` (`sftpgo-hooks` in `konbi/infra`). |
| **Forgejo** | Optional: an OIDC auth source with Authelia, so the team uses the same accounts. |

Why Bulwark doesn't sign in through Authelia: Stalwart can't use an LDAP
directory and an OIDC directory at the same time, and it needs LDAP to
find recipients, aliases and groups.

```
                     ┌──────────┐
     admin ────────► │  LLDAP   │  users, groups, aliases
                     └────┬─────┘
          LDAP bind +     │      LDAP bind + lookups
          lookups         │
   ┌──────────────────────┼─────────────────────┐
   ▼                      ▼                     ▼
┌────────────┐     ┌────────────┐        ┌─────────────┐
│  Stalwart  │     │  Authelia  │        │ sftpgo-hooks│
│ mail, OAuth│     │ OIDC, 2FA  │        │ WebDAV auth,│
└─────┬──────┘     └──┬──────┬──┘        │ create users│
 OAuth│+ JMAP     OIDC│      │forward-   └──────┬──────┘
      ▼               ▼      ▼auth              │
   Bulwark          SFTPGo ◄─┴─ LLDAP UI,  ◄────┘
                               SFTPGo admin
```

### One account, from creation to use

1. An admin adds `alice` to LLDAP with `mail: alice@konbi.cc` and the groups `mail` and `files`.
2. Stalwart sees her in the directory, so her mailbox exists.
3. Alice signs in to Bulwark on Stalwart's login page with her LLDAP password.
4. The first time she opens SFTPGo (directly, or through the plugin's
   **Connect**), Authelia signs her in, and the pre-login hook creates her
   SFTPGo user. Group `files` selects the quota and folder template.
5. Removing her from LLDAP (or from a group) blocks sign-in everywhere.
   Deprovisioning is covered below.

### What this changes for the plugin

- **Group gating:** only users in the LLDAP group `files` get an SFTPGo
  account. Others see "Your account has no SFTPGo storage" instead of
  **Connect**.
- **Sign-in:** the plugin still needs an SFTPGo API key, because the proxy
  rule from §4 still applies. With Authelia in front, the login flow (S1)
  becomes the normal path. The user approves "Bulwark Mail" on SFTPGo's page
  after one Authelia sign-in, which is usually already active, so it's one click.
- **Admin-issued keys (§4 v1)** stay as a fallback for setups without Authelia.
- **Username:** LLDAP `uid` = OIDC `preferred_username` = SFTPGo username.
  Stalwart accepts the uid at login but names the account after the
  primary address (`alice@konbi.cc`). The plugin can show "Connected
  as alice" from `proxy.accounts()` once S1 stores the username.

### Deprovisioning

- **Disabled in LLDAP** (removed from `mail` / `files`): Stalwart refuses sign-in
  and delivery; Authelia still signs her in, but the pre-login hook disables
  her SFTPGo user on the next login.
- **SFTPGo:**
  - Existing API keys would keep working, so a nightly sync job (`P2`)
    disables SFTPGo users who aren't in LLDAP's `files` group and deletes
    their API keys.
  - Their data is kept: konbi never deletes it (lip, 2026-11-26).
- **Bulwark:** the stored plugin credential is useless once the SFTPGo key is gone.

### Platform work items

| # | Content | Status |
|---|---|---|
| P1 | SFTPGo hooks: WebDAV passwords against LLDAP; create users in `files` on first login, disable those who left | done (`konbi/infra` `stack/sftpgo-hooks`) |
| P2 | Sync job LLDAP → SFTPGo: disable users, revoke API keys | open (konbi/infra#8) |
| P3 | Authelia: LLDAP backend, OIDC client for SFTPGo, 2FA for admin pages | done (`stack/authelia`) |
| P4 | Stalwart: LDAP directory on LLDAP, OAuth client for Bulwark, file storage off | done (`stack/stalwart`) |
| P5 | Compose for the whole stack behind Caddy with TLS, plus end-to-end tests | done (`stack/`, dev on `*.dev.konbi.cc`) |

## 5. Features

Each feature lists its UI surface, the SFTPGo calls it makes and the
permissions it needs. All strings shown to users live in `manifest.json` → `locales`
(`en` and `de` at launch).

### F1 Connection; no settings (0.32.0)
Asked by lip: "remove every setting from drive plugins".
- No preferences. (Since 0.38.0 the page in Settings holds network folders only, F23.) Until then, no page there (no `settings-section`, no `ui:settings-section`) and no
  personal preferences (no `settingsSchema`). Admin settings (§7) stay: Drive can't work
  without them.
- Where Drive isn't connected, the app and its dialogs say so with **Connect** (or **Connect
  again** when the key stopped working). In konbi's stack the key arrives by itself.
- **Fixed behaviour**, the former defaults: new links have a generated password and end after
  14 days (each share dialog can change both); attachments from 10 MB are offered as links;
  they go to `Mail attachments/<date>/`, request folders to `Mail attachments/Requests/`.
- There is no Disconnect any more: access ends by leaving the `files` group, or by revoking the
  key in SFTPGo.
- **Permissions:** `http:proxy`.

### F2 Attach from SFTPGo

- **Entry point:** **Attach > From SFTPGo** (`composer-attach-menu`) opens the
  picker dialog (`plugin-dialog`, `fill: true`).
- **Picker:**
  - Folder tree and breadcrumb (`GET /user/dirs?path=`), sorted folders first, then by name.
  - Filter box for the current folder.
  - Multi-select with total size.
  - Last folder remembered in `api.storage`.
- **Actions:**
  - **Attach copies:** for each file, `GET /user/files?path=` (arraybuffer),
    then `api.jmap.uploadBlob`, then `api.composer.attach`. Each file must fit
    the proxy's 25 MB buffered limit and the mail server's attachment limit.
    Larger files are greyed out with a hint to use a link instead.
  - **Share as link…:** opens the share options (F7), creates one read share
    per selection (`POST /user/shares`, scope 1, `paths` = selected files),
    and inserts a link block at the caret with
    `api.composer.replaceSelection`, so one Ctrl+Z removes it.
- **Link block:**
  - A heading line "Files shared with SFTPGo", then one line per file: name,
    size and URL `<origin>/web/client/pubshares/<id>`.
  - Expiry date if one is set.
  - The password only if **Put the password in the message** is ticked.
- **Permissions:** `ui:composer-toolbar`, `email:blob-write`, `compose:write`, `http:proxy`.

### F3 Large attachments as links

- **Hook:** `onBeforeAttachmentUpload` (intercept), for files of 10 MB
  or more.
- **Dialog:** "Send *name* (120 MB) as an SFTPGo link?" with three choices:
  - **Upload and share:** proceeds as described below.
  - **Attach as usual:** attaches the file normally.
  - **Cancel:** leaves the file out.
- **Upload:**
  - Reads the file with `api.upfiles.get`.
  - Sends it with `POST /user/files/upload?path=Mail attachments/<date>/<name>&mkdir_parents=true`.
  - Shows progress (`onProgress`), and the upload can be cancelled.
  - If a file of the same name exists, it uploads under the name with " (2)" (and so on) added.
  - Then creates a read share and inserts the link as in F2.
- **Limits:**
  - The proxy caps a request body at 100 MB. SFTPGo's REST API has no
    chunked or resumable upload, so files over 100 MB can't be offloaded in
    v1, and the dialog says so.
  - Chunked upload is an SFTPGo-side change (see §10).
- **As built (M3):** the dialog also offers **Leave it out**; closing it does
  the same. Files go to `Mail attachments/<YYYY-MM-DD>/`. The Files page's uploads use the same 100 MB limit.
- **Permissions:** `email:read`, `email:blob-read`, `http:proxy`.

### F4 Save attachments and messages to SFTPGo

- **Entry points:**
  - **Save to SFTPGo** in each attachment's menu (`attachment-menu`).
  - **Save message to SFTPGo** in the reader toolbar (`reader-actions`). It saves `<subject>.eml`.
- **Folder picker:** same component as F2, in folder mode, with **New
  folder** (`POST /user/dirs?path=`). It opens on the last folder used.
- **Save:**
  - Reads the content with `api.email.getAttachment` / `getRaw` (25 MB
    plugin limit), then `POST /user/files/upload`.
  - If the name exists, it adds " (2)".
  - A toast confirms, with an **Open in SFTPGo** action.
- **Permissions:** `email:read`, `email:blob-read`, `ui:toolbar`, `ui:notifications`, `http:proxy`.
- **As built (M2):** the confirmation is a notification with an **Open in SFTPGo**
  link to the folder in the web client. Message file names drop characters
  Windows can't use (`<>:"\|?*`), since people sync these folders over WebDAV.

### F5 Request files (upload link)

SFTPGo-specific; Nextcloud has no equivalent in its plugin.

- **Entry point:** **Request files…** in the composer's Options menu (`composer-options-menu`).
- **Dialog:**
  - Target folder. The default is `Mail attachments/Requests/<recipient or subject>/`, created if missing.
  - Expiry and password (F7).
  - Optional "max uploads" (`max_tokens`).
- **What it does:** creates a write share (scope 2, `paths` = [folder]) and
  inserts "Upload your files here: <url>" into the message.
- **As built (0.7.0):** plugins can't read the composer's recipients or
  subject, so the folder name is suggested as "Request <date> <time>" and is
  editable. The folders go to "Mail attachments/Requests". The link
  is SFTPGo's upload page, `/web/client/pubshares/<id>/upload`; the visitor
  can't see what is already in the folder. The Shares page marks upload links.
- **Permissions:** `ui:composer-toolbar`, `compose:write`, `http:proxy`.

### F6 SFTPGo page

> **Changed in 0.8.0 (lip, 2026-11-26):** one app instead of two pages. A
> single nav-rail entry **SFTPGo** (`files`) opens an app laid out like
> Bulwark's Contacts and Calendar: a left menu (header with the app name and
> Upload; **Home** (the title opens the root) with the top-level folders; **Links** with
> **Share links** and **Upload links** and their counts; the signed-in account
> at the bottom) and the folder or link list on the right. On phones the menu
> opens from a button in each view's toolbar. URLs:
> `/apps/drive/files/<folder>[/<file>]`, `/apps/drive/files/~shares[/<id>]`,
> `/apps/drive/files/~uploads[/<id>]`. The slot declares `fill: true` so the
> app fills the content area and scrolls its own parts. The text below is the
> original plan.

- **Navigation:**
  - Two pages through `api.ui.setPages`: `files` (nav-rail entry **SFTPGo**)
    and `shares`, both drawn in the `app-page` slot with Bulwark's UI kit.
  - Users never see SFTPGo's own web client or an embedded frame of it. The
    only exceptions are public share links and **Open in SFTPGo**.
- **Clean URLs:**
  - Every view has a Bulwark URL that can be bookmarked and shared. Back and
    Forward work, and a reload keeps the place.
    - `/apps/drive/files` is the root folder.
    - `/apps/drive/files/Projects/2026/report.pdf` is a folder, or a file
      opened in the details panel.
    - `/apps/drive/shares` and `/apps/drive/shares/<shareId>` show the share list and one share.
  - The slot gets the part after the page id as `path`. The plugin moves
    between views with `api.ui.openPage(pageId, path)`, never with internal
    state alone.
  - Path segments are percent-encoded. `.` and `..` are rejected (the host
    enforces this too), and paths are limited by the host's maximum length.
  - Other features link here. For example, the toast after F4's save opens
    `/apps/drive/files/<folder>`.
- **Toolbar:** breadcrumb, filter, **Upload** (button and drag and drop;
  progress, cancel and retry per file), **New folder** and **Refresh**.
- **File list:** name, size, modified; folders first.
- **Selection actions:**
  - **Download** (`api.ui.downloadFile`; the host refuses HTML, SVG and executables).
  - **Share link…** (F7).
  - **Attach to new message**: `api.compose.open` with the files attached.
  - **Rename** (`POST /user/file-actions/move`).
  - **Delete**, with a confirmation (`DELETE /user/files` / `/user/dirs`).
  - **Open in SFTPGo** (`openExternalUrl` to the web client).
- **Shares page** (`/apps/drive/shares`):
  - Lists `GET /user/shares` with name, paths, scope, expiry, uses and last use.
  - **Copy link** and **Revoke** (`DELETE /user/shares/{id}`).
- **Phone layout:** a single column, with actions in a menu.
  As built: the UI kit has no menu, so on phones the toolbars use icon-only
  buttons and the filter opens from a search button; Refresh and the Shares
  button are left out (the bottom bar has Shares). Since 0.34.0, uploading is a round button
  at the bottom right of a folder, as the webmail's own; hidden while a file is selected.
- **Permissions:** `ui:app-page`, `ui:download-file`, `compose:open`, `http:proxy`.
- **As built (0.4.0, ahead of M3 at lip's request):** the Files page with clean
  URLs, upload (button and drop, one at a time, up to 24 MB each), new folder,
  rename and delete for files and for the folder shown, download, attach to a
  new message, Open in SFTPGo. A URL to a file opens its folder with the file
  selected; one to something gone opens its folder. Not yet: the Shares page
  and Share link… (M3, with F7), uploads over 24 MB, a phone menu for actions.

### F7 Share options (shared by F2, F3, F5, F6)

- **Name:** the share's `name` is "Bulwark - <message subject or file name>"
  (SFTPGo refuses `/`, `:` and control characters in share names; they become `-`),
  so shares made from mail are easy to tell apart in SFTPGo.
- **Description:** "Created from Bulwark Mail".
- **Password:**
  - On by default.
  - Always on if the user has `shares-without-password-disabled`. With S3
    the plugin reads this up front and locks the toggle. Without S3 it
    remembers the 403 from SFTPGo and locks the toggle from then on.
  - Generated as 16 characters, excluding look-alike characters.
- **Expiry:** 14 days ahead; an empty date means never.
- **As built (M3):** one share per file, so each link can be revoked on its own.
  Shares made from mail have the description "Created from Bulwark Mail".
  The "locked toggle" and "hide when sharing is disabled" parts below wait
  for S3; until then SFTPGo's 403 shows as an error.
- **Disabled sharing:** if the user has `shares-disabled`, every
  "Share"/"Request" entry is hidden and **Attach copies** stays. This is
  known up front with S3; otherwise the plugin learns it from the first 403.
  The result is cached in `api.storage`.

### F8 Command palette

These go in the command palette (`ui:commands`):

- **SFTPGo: Open files** (F6, `/apps/drive/files`)
- **SFTPGo: Shares** (F6, `/apps/drive/shares`)
- **SFTPGo: Connect** (F1, shown only while not connected)

### F9 Documents (EdenText), built in 0.9.0

> Added 2026-11-26 (lip): "create and open new word files inside sftpgo plugin";
> EdenText gets no app of its own in the menu.

- **New document** in a folder's toolbar (and in an empty folder): asks for a
  name (`.docx` unless the user types `.odt`), picks a free name, and opens the
  editor at `/apps/drive/files/~edit/<path>`, which creates the file in SFTPGo
  at once.
- **Edit** on a selected `.docx`, `.odt`, `.dotx`, `.ott`.
- The editor is [EdenText](https://github.com/stffnb/edentext) (AGPL-3.0, browser
  only), served by the stack at `text.<domain>` and embedded with `?embed=1`
  (embed protocol 1). The plugin is the host of the file: it loads the bytes from
  SFTPGo (`load`), and on Save or Ctrl+S exports in the file's own format
  (`export`), uploads it back and sends `markSaved`. The toolbar shows Opening /
  Saved / Unsaved changes; **Download as PDF**; closing with unsaved changes asks
  first.
- Admin setting `editorUrl`; its origin must be in the manifest's
  `frameOrigins`.
- **Sandbox:** the editor frame inherits Bulwark's plugin sandbox (opaque origin).
  Messages go to `*` and are matched by window. On the server: no
  `frame-ancestors`, CORS on EdenText's static files, and a shim loaded first for
  localStorage and Web Locks (`infra/stack/edentext/`).
- EdenText's "Powered by EdenText" link and logo stay visible (its §7(b) term).
- Limits: one editor at a time per file (the last save wins); files up to 24 MB.

Since 0.28.1 (asked by lip: EdenText 0.16.0): the editor is told `ai: false` and `dictation: false` on every `init`; nothing of a document or a voice goes to an outside service.


### F10 PDF tools (removed in 0.33.0)

Built in 0.10.0 on Stirling-PDF: **Convert to PDF** and compress, rotate, merge, split, remove
pages, page numbers, watermark, OCR and passwords. **Removed on 2026-11-30** (lip; konbi wiki
decision 135): Stirling-PDF was as heavy as mail, files and sign-in together, and the parts of
it that konbi used need a paid licence in production. Opening and reading PDFs (F14) doesn't
use it, and EdenText still downloads a document as PDF (F9). Nothing replaces the tools yet.

### F11 Folder navigation in the left menu (dropdown tree), built in 0.11.0

> Asked 2026-11-26 (lip): "drop down navigation inside folder". Issue #28.

Today the left menu lists Home and the top-level folders only. To reach
`Projects/2026/Clients`, people click through the list. The menu becomes a tree:

- Every folder in **Home** has a chevron. Clicking it opens or closes the
  folder in place and shows its subfolders, indented one level, loaded when first
  opened (one `client.list`, folders only), with a small spinner meanwhile.
- Clicking a folder's **name** opens it on the right, as today. Opening a folder
  by any route (list, breadcrumb, URL, Back) unfolds the tree down to it, and that
  row is highlighted.
- Folders with no subfolders show no chevron once loaded.
- The open/closed state is remembered per user for the session; a reload keeps
  the current folder's path unfolded.
- After an upload, new folder, rename, move or delete, the affected branch
  reloads; a branch that errors shows a retry row.
- Drag a folder in the menu (or a row of the list) onto a folder to move it (0.25.1 for
  menu folders). Shared folders: F18.
- Keyboard: Up/Down between rows, Right opens (or goes to the first child), Left
  closes (or goes to the parent), Enter opens the folder (the tree pattern).
- Phones: the same tree in the overlay menu; choosing a folder closes the menu.
- Limits: 200 subfolders per branch shown, then "Show all in the list".

Done when: a folder three levels down is reachable from the menu without the
list, the path to the current folder is always unfolded, and `tests/e2e_tree.py`
checks both.

### F29 Audio and video (0.43.0)
Asked by lip: "add a small audio/video player".
- `.mp3 .m4a .aac .ogg .oga .opus .wav .flac .weba` and `.mp4 .m4v .mov .webm .ogv` are
  previews (F14, F19): the browser's own player, in the reading pane and full size. Nothing
  starts when a file is opened (F30 for a folder's songs).
- The bytes come through the proxy like every preview (the key stays on the webmail server),
  so the file is fetched whole before it plays: up to 200 MB, with the progress shown; over
  25 MB only after "Open it here". No streaming.
- A file the browser can't play (unknown codec, damaged) shows its details and says so.
- With the player focused, the keys are its own (arrows seek); they don't change file.
- Full screen for video needs the webmail to allow it to the plugin's frame (konbi38); without
  that the button is left out.
- Checked by `test/preview.test.mjs`, `test/browse.test.mjs` and `test/drive-app.test.mjs`.

### F30 The folder's songs (0.49.0)
Asked by lip: "remove webamp, it's not a good choice; choose the lightest, fastest, most
integrated into the Drive plugin" (it replaces 0.48.0's Winamp player).
- Under a song: the folder's songs, in the order of Drive's list, the open one marked; not
  shown for a single song. F29's player, no library, nothing from konbi draw.
- Choosing a song selects it in Drive (in the pane or full size) and plays it; at its end the
  next one follows, and playing stops after the last. Opening a sound or video file starts
  it (0.62.0, lip: "lecture auto à l'ouverture du fichier"; it started nothing before). A browser
  that refuses to start leaves the player's own button.
- Only the open song is fetched. A song over 25 MB in the pane still waits for "Open it here".
- Checked by `test/drive-app.test.mjs`.

### F31 Photo editor (0.50.0)
The editor is shared with Photos (0.50.1): `shared/photo-editor`, the repository
`konbi-photo-editor`. Drive's part is `ui/photo-retouch.js`: where the copy goes, leaving,
and errors.

Asked by lip: "build the photo editor into Drive".
- A picture's preview (png, jpg, webp, bmp, avif; not gif, which may be animated, nor svg)
  has "Retouch" in its Image menu (F54), in the pane and full size. F16's other tools keep their form.
- **Crop, Rotate, Flip** (0.98.0) open it on that tool: the frame takes the keyboard, or the two
  buttons stand out, and a line says what to do. A GIF too (the copy is a still PNG); not a picture
  over 50 MB, which isn't shown. On a narrow screen Cancel and Save a copy have their own row.
- Rotate left and right, mirror, crop by dragging the box or its handles (arrows move it,
  Shift + arrows resize it), brightness, contrast, saturation (double-click: back to 0), a
  smaller longest side. The preview follows; "Undo all changes" starts again.
- **Save a copy** (Ctrl/Cmd+S): `name (edited).ext` next to the original, never over it nor
  over an earlier copy; then the copy is shown. Same format; bmp and avif become PNG.
- JPEG: quality 92; the original's EXIF is kept (date, camera, GPS), marked upright, with the
  new size and without its old thumbnail. Other formats lose metadata.
- Leaving with unsaved changes is asked about.
- All in the browser, no library, nothing new on a server. Over 16384 px a side is refused.
- Checked by `shared/photo-editor/test/photo.test.mjs` and `test/drive-app.test.mjs`.

### F25 Several items (0.44.0), no trash (0.45.0)
- **Deleting** asks once and is for good. 0.44 had a trash; lip had it removed ("not a good
  feature"): don't bring it back unasked.
- **Several items:** a checkbox on each row; the bar then has Move to, Copy to, Delete and a
  menu (Duplicate, Compress to zip, one share link, Download as zip, Select all). One failure
  doesn't stop the others; it is named. Dragging a ticked row moves all ticked.
- **Never moved or deleted:** a shared folder or one holding it (the file server refuses), and
  a network folder or (delete) one holding it: SFTPGo 2.7.6 **would** move it, carrying
  everything off the other server. The plugin refuses, and refuses every move and folder
  deletion while konbi's service doesn't answer.

### F26 Copy, move, sort (0.44.0)
- Duplicate, Copy to and Move to (a folder dialog) use SFTPGo's copy and move. Nothing is
  written over; Rename onto an existing name is refused.
- Sort: name, date or size, either way; folders first; remembered (plugin storage). Chosen
  in the list's column header (0.47.0, `ui/sort-header.js`; asked by lip: no separate button). The pane's
  and the full view's previous and next follow it.

### F27 Folder upload (0.44.0)
- "Choose a folder" or a drop on the upload area. The top folder gets a free name; inside,
  names and empty folders are kept; `.DS_Store` and `Thumbs.db` are skipped, files over
  100 MB left out and counted. At most 2000 files a folder. Retry goes on where it stopped.

### F28 Search all of Drive (0.44.0; one box since 0.46.0)
Asked by lip: "i want the search to replace the filter and also try incorporate network and
shared folder".
- The folder's box is the search: from two letters, results take the list's place (the folder
  on screen first); clearing it, or opening another folder, goes back. One letter filters.
  Without konbi's service it only filters. Dialogs' boxes still filter.
- Own and shared folders: konbi's `GET /drive/search` (infra `sftpgo-hooks/search.py`),
  200 results at most.
- Network folders (those konbi's `/drive/mounts` names): another server holds them, so the
  plugin lists them itself, nearest first, 3 at a time, 300 folders or 20 s at most, kept 3
  minutes (`lib/net-search.js`). It says when it stopped early or a server didn't answer.
- File contents aren't searched.

## 6. Permissions summary

```json
"permissions": [
  "http:proxy", "ui:composer-toolbar", "ui:toolbar",
  "ui:app-page", "ui:download-file", "ui:commands",
  "email:read", "email:blob-read", "email:blob-write",
  "compose:open", "compose:write"
]
```

`email:read` covers every message in the account. The manifest description
must say why it's needed: "to save attachments and messages you choose, and
to offer large attachments as links".

## 7. Configuration

**Drag to move (0.12.0):** a row of the list can be dragged onto a folder in the
tree, onto Home, or onto a folder row; it is moved there (`file-actions/move`)
with a toast. Hovering a closed folder for 0.7 s opens it. A drop onto the
item's own folder, onto itself or into its own subfolder does nothing. Drags
carry a private type, so files dropped from the computer still go to upload.
`tests/e2e_move.py` checks a drop on the tree and on a folder row.

**Name:** users see the plugin as **Drive**; the id stays `sftpgo`.

### Admin (`configSchema`)

| Key | Type | Default | Meaning |
|---|---|---|---|
| `serverUrl` | string | "" | Fixed SFTPGo address, e.g. `https://files.example.com`. Empty: each user enters one. |
| `webClientUrl` | string | "" | Public base for share links, if it differs from `serverUrl` (e.g. API on an internal name). |
| `maxAttachMb` | number | 25 | Upper bound for "Attach copies", at most the proxy's 25 MB. |

### User

None (F1).

## 8. Error handling

`errors.js` maps every failure to one plain sentence and, where possible,
an action:

| Cause | Message (en) | Action |
|---|---|---|
| 401, or 403 on the key | SFTPGo doesn't accept the connection any more. | Connect again |
| 403 permission | You aren't allowed to do this in that folder on SFTPGo. | none |
| 413 / quota | Your SFTPGo storage is full. | none |
| 404 | The file or folder no longer exists on SFTPGo. | Refresh |
| 429 / `retry-after` | SFTPGo is busy. Try again in N s. | auto-retry once |
| `res.proxyError` blocked address | Bulwark can't reach this SFTPGo server. Ask your admin. | none |
| network / timeout | SFTPGo didn't answer. | Retry |
| a folder listing over 20 s (a network folder whose server is gone) | The server holding this folder isn't answering. Try again later. | Retry |
| over size limit | *name* is too large to attach (max 25 MB). Share it as a link instead. | Share as link |

Other rules:

- GETs are retried once on network errors, with backoff. Uploads are retried only when the user chooses to.
- A folder listing is cancelled after 20 s (`LIST_LIMIT`), with no second try. A network folder's tunnel can stay open with nobody behind it; SFTPGo then waits minutes for the SSH greeting and the proxy up to 10 min, so each such listing would keep the spinner on and hold one of the 8 places, until all of Drive waited (0.87.2).
- The plugin keeps within the proxy's limits: 300 requests a minute and 8 in parallel. Uploads and downloads are queued at most 3 at a time.

## 9. Security and privacy

- The API key stays on the Bulwark server, and nothing secret goes into `api.storage` or settings.
- Path handling:
  - Every path is normalised in `paths.js`.
  - `..` is rejected.
  - Names are cleaned of `/`, control characters and leading dots before upload.
- Share passwords are shown once. They're never stored, except in the message
  body when the user ticks the box.
- The plugin never creates write shares except through F5, which the user starts explicitly.
- `tier: untrusted`. No `httpOrigins`, `frameOrigins` or `apiPostPaths`.

## 10. Milestones

| # | Content | Done when |
|---|---|---|
| M0 | Scaffold (done), CI on Forgejo Actions | `npm test` + build run on every push. Runs on the `konbi-dev` runner since 2026-11-28; attaching the zip to releases is still to do |
| M1 | F1 + client, errors, paths, plus one-click sign-in (F1b via konbi-connect) | **done 2026-11-26**: connect, folder listing and error mapping tested against a real SFTPGo (`tests/e2e_plugin.py` in konbi/infra) |
| M2 | F2 attach copies + F4 save | **done 2026-11-26**: files go both ways in the e2e test (`infra/stack/tests/e2e_m2.py`) |
| M3 | F7 + share links in F2, F3 | **done 2026-11-26**: links open on the SFTPGo share page (`infra/stack/tests/e2e_share.py`) |
| M4 | F6 page + shares tab, F8 | **done 2026-11-26**: page usable on desktop and phone (`tests/e2e_page.py` checks 400 px) |
| M5 | F5 request files | **done 2026-11-26**: upload link accepts a file from a logged-out browser (`tests/e2e_request.py`) |
| M6 | 1.0.0 release | zip attached to a Forgejo release, README with screenshots |
| S1 | konbi-sftpgo: login flow + self-revoke (v2 auth) | not needed: keys are issued automatically (konbi-sftpgo#1, closed) |
| S2 | konbi-sftpgo: chunked or resumable upload API | uploads over 100 MB possible |
| S3 | konbi-sftpgo: allow read-only `GET /user/profile` with a user API key | settings show username, quota and restrictions |

## 11. Testing

- **Unit tests** (Vitest + jsdom):
  - `lib/*` with `fakeApi` handlers for `proxy.fetch`, `jmap.uploadBlob` and `composer.*`.
  - UI factories rendered against the kit stand-in.
  - Coverage target: 80 % of `src/lib`.
- **Contract fixtures:** recorded SFTPGo responses (`/user/dirs`,
  `/user/files`, shares, errors) in `test/fixtures/`, refreshed against the
  pinned SFTPGo version.
- **End to end** (Playwright, later milestone):
  - Uses the P5 stack (LLDAP, Authelia, Stalwart, Bulwark, SFTPGo), seeded
    with one LLDAP user in groups `mail` and `files`.
  - Also tests one user without `files`, for the group gate.
  - Covers the flows in M2 to M5.
- **CI:** Forgejo Actions with a Docker runner; zips are built on tags and attached to the release.

## 12. Open questions

Answered, or settled by what was built:

1. **Auth:** keys are issued automatically (konbi wiki decision 37); no S1.
2. **LLDAP groups:** `mail` and `files`; no quota tiers (lip, bulwark-sftpgo#17).
3. **LLDAP fork:** `konbi-lldap` exists; the stack runs the upstream image unchanged.
4. **Deprovisioning:** konbi doesn't delete a removed person's data (lip, #18).
6. **Publishing:** not to the Bulwark extension directory (lip, #20).
7. **Languages:** English and French are enough (lip, #21). French is built since 0.36.0 (#55);
   the German texts stay.
8. **Share URL:** no link out to another app's page; share links get a konbi page (lip,
   #22). Not built yet (#56): today they open SFTPGo's share page.

Still open:

5. **Deployment:** the dev server's hosts are settled (`*.dev.konbi.cc`); production
   ones are not (#19).

### F12 Zip and unzip, built in 0.13.0

- **Compress to zip** (selected file) and **Compress folder to zip** (the open
  folder, not Home): SFTPGo's `POST /user/streamzip` builds the archive; the
  plugin uploads it next to the original as `<name>.zip` (or `<name> (2).zip`)
  and selects it.
- **Extract** on a `.zip`: downloaded (24 MB limit), read in the browser
  (stored and deflate entries), written into a new folder `<name>` (or
  `<name> (2)`) next to the zip, subfolders kept. Leading folders shared by
  every entry are dropped (SFTPGo's zips hold full paths).
- Safety: entries with `..` are skipped, absolute paths made relative,
  `__MACOSX` and `.DS_Store` skipped; refuses over 5000 entries, over 512 MB
  unpacked, ZIP64, encryption, other compression methods (`zip_failed` with
  the reason).
- Done when: `tests/e2e_zip.py` zips a folder with a subfolder and extracts it
  with the same content. Later: bigger zips (streaming), choosing several
  items, extracting into the current folder.

### F13 Whiteboards (konbi draw), built in 0.14.0

- konbi draw is Excalidraw 0.18 built from npm into a static page
  (`infra/stack/draw`, served at `draw.<domain>`), the EdenText way: the plugin
  holds the file and talks to the frame with `{konbidraw: 1, id, type}`
  messages: `init` (locale, theme), `load` (bytes), `new`, `export`
  (`excalidraw`, `png`, `svg`), `markSaved`; events `ready`, `dirty`,
  `saveRequest` (Ctrl+S).
- New > Whiteboard asks for a name and opens `~edit/<name>.excalidraw`, which
  creates the file at once. Edit opens any `.excalidraw` file.
- Save as PNG / SVG writes the picture next to the drawing (a free name).
- Not yet: live co-editing, version history (ExcaliDash territory), the
  shared library.
- Done when: `tests/e2e_draw.py` draws a rectangle, saves, exports a PNG and
  reopens it.

### New menu (0.14.0)

One **New** button in the toolbar (and the empty state) opens a menu: Folder,
Document, Whiteboard. Arrow keys move, Escape or a click outside closes.

### Folder actions (0.14.1)

The open folder's Share, Compress to zip and Rename sit behind one **Folder
actions** (⋯) button, the same menu as New; Delete stays visible. No Refresh
button: the list and the tree reload after every change.
A selected file has the same: **File actions** (⋯) with Share, Compress to zip
and Rename (0.14.2); Extract on a .zip stays a button.
Since 0.14.3 the file menu also has Attach to new message (and, until 0.33.0, Convert to
PDF) and Delete (last, in red).

### Speed (0.15.0)

- Folder listings are shared: one request per folder at a time, reused for 3 s,
  dropped on any change; reloads after a change bypass it.
- Moving inside the app must not rebuild the frame: Bulwark 1.21.2 re-created
  the page for every path; konbi-bulwark keeps it (PluginPagesHost in the apps
  layout). Measured: folder click to list ~0.1 s, no new frame, no restart.
- Known: keyboard focus stays in the frame, so Bulwark shortcuts (Ctrl+K) only
  work after clicking outside Drive.

### F14 Preview (0.17.0)
**Preview** on a selected file opens it in place (`~view/<path>`), never in SFTPGo's pages:
- **Text** (txt, log, csv, json, code…): a monospace editor; **Save** (or Ctrl+S) writes it back.
  Over 2 MB it is read-only, over 20 MB not opened. UTF-8, else Latin-1; binary files refused.
- **Pictures** (png, jpg, gif, webp, svg, bmp, avif): fitted, click for full size.
- **PDF** (reader since 0.27.0, asked by lip; wiki decision 97): the konbi PDF viewer (pdf.js
  4.10 with its viewer components, `pdf.html` on the draw host, 0.4.0), sent the bytes by
  postMessage; pages render as they scroll in. Chrome's own viewer doesn't run in the plugin
  sandbox.
  - Text is **selected and copied** with the mouse or finger and the usual keys.
  - Controls in Drive's toolbar: page number (type one to go there), zoom out and in, fit the
    width (at first, up to 200 %) or the whole page, **search** (Ctrl+F; Enter and
    Shift+Enter move between matches, all marked; Escape closes). The wheel scrolls; Shift or Ctrl + wheel and Ctrl +/−/0
    zoom. Narrow screens leave out the percentage and the fit buttons.
  - Links: within the document; web pages in a new tab; mail addresses in a new message.
    Other kinds of address in a file are ignored.
  - Not yet: thumbnails and outline, printing, filling forms, typing a password. A scanned
    page has no text to select: konbi has no OCR for PDFs (F10).
  - Checked by `infra/stack/tests/e2e_pdf_reader.py` and `test/pdf-view.test.mjs`.

### F15 Markdown editor (0.18.0)
`.md` files open in the **konbi Markdown editor** (Toast UI Editor 3.2.2, `md.html` on the draw
host), embedded like EdenText and the whiteboard (protocol key `konbimd`: init, load, new,
export md|html, markSaved; events ready, dirty, saveRequest). WYSIWYG or Markdown with a side
preview (switch at the bottom, remembered), toolbar for headings, bold, lists, task lists,
tables, links, images, code. Save or Ctrl+S writes the Markdown back. **New > Markdown document**.

### F16 Image tools (0.19.0)
**Image tools** (in the Image menu since 0.97.0, F54) on a selected picture (png, jpg, webp, gif, bmp, avif), done
in the browser (canvas): nothing goes to a server, and it's instant.
- **Resize**: by percent, or to a maximum width/height keeping proportions.
- **Crop, Rotate, Flip**: in the photo editor (F31) since 0.98.0, to see the result first; always a copy.
- **Convert**: PNG, JPEG (white behind transparency) or WebP, with a quality.
- **Compress**: quality and an optional longest side; PNG becomes WebP (JPEG where the browser
  can't encode WebP).
- **Remove metadata**: re-encodes, dropping EXIF and GPS (every tool does this too).
EXIF orientation is applied first. The result goes next to the picture (`photo (resized).jpg`),
or replaces it when the tool allows and the format stays. Over 16384 px a side is refused.
Animated GIFs keep only their first frame.

### F17 Projects (0.25.0; konbi Projects, wiki decision 57)
Only on a server with konbi's projects service (credential `projects`, scope user, header
`Authorization: Bearer`, provisioned as `drive/projects`); without it nothing below appears.
Drive asks and links; the **Projects** app creates and shows projects.
- **Folder view** (not the home folder): `GET /project-folder?path=` → button **Create
  project** (`free`: opens `projects/new/folder/<path>`), or **Project: <name>** (`project`,
  `inside`: opens it); nothing for `closed`, `contains`, `taken`. Icon only under 1100 px.
- **Save to Drive** (attachment or message) from an email tagged `$label:p-<slug>`:
  `GET /project-folders`, opens on the first such project's folder I can see, with a button
  per project. A folder picked by the person wins; saving into a project folder doesn't
  change the remembered folder.
- Sent to the service: folder paths. Never file names or contents.

### F18 Shared folders in their own list (0.26.0; konbi, wiki decision 58)
Asked by lip: folders have no fixed place; "Dupont villa" couldn't be put in "Projets".
- Shared folders appear in a separate **Shared with me** list, outside **Home**. Their
  mount paths are hidden from Home and personal folder listings; opening a list entry takes
  the person directly to that shared folder. WebDAV and phones keep using the SFTPGo path.
- Each person may still keep a shared folder in one of their **own** folders: drag it from
  the separate list, or drop it on Home to bring it back. No file moves and nobody's access
  changes; others see no difference.
- A folder of mine that holds shared folders can be moved and renamed; they go along.
- Refused, with the reason: into another shared folder (only I would see it there),
  renaming a shared folder (the project is renamed instead), deleting it, and deleting a
  folder that holds one ("Move that out first").
- The file server refuses these moves itself, so Drive asks konbi's service when it does:
  `POST /drive/move {from, to}`, `GET /drive/shared` (credential `projects`). Without the
  service, Drive cannot show the separate shared-folder list or move these folders.
- Known limits: share links made to files inside it stop working after a move; a file
  program that empties folders one file at a time (SFTP) can delete shared files inside a
  folder being deleted, as it can inside any shared folder.

### F19 Reading pane (0.28.0; konbi, wiki decision 101)
Asked by lip: "if there's a preview or an edit action, why not autoload the action on a right
pane, like email".
- Selecting a file Drive can preview (F14) opens the preview beside the list; one it can edit
  (documents F9, Markdown F15, whiteboards F13) opens the editor there. Other files keep the
  selection buttons above the list. The file's URL is unchanged
  (`/apps/drive/files/<folder>/<file>`), so a link to a file opens it.
- The pane's one bar: name, editor state, Save and exports, the file's actions (PDF and image
  tools, download, "..."), **Open full size** (`~view/` or `~edit/`), Close. A PDF adds its
  reader's controls on a second bar.
- Beside the pane the list shows two lines per file (date and size under the name); its bar
  keeps the path, Filter, New, and a menu (upload, the folder's project, share, zip, rename,
  delete). Clicking the open file keeps it open. The list does the same, pane or not, where
  Drive has less than 720 px (half a screen, a small window: 0.87.1, lip: "en vue moitié
  d'écran vaut mieux cacher les colonnes d'attributs en liste, on voit même plus le nom du
  fichier"): no Tags, Size and Modified columns, so the name keeps its room.
- The divider is dragged or moved with the arrow keys; double-click resets. The width is
  remembered (plugin storage).
- The pane needs 760 px for list and pane; narrower, selecting works as before and
  Preview / Edit open the full view. A window made narrower keeps a file with unsaved
  changes open.
- **Unsaved changes:** moving to another file, folder or page of Drive asks "Close without
  saving?"; rename, delete and moving the open file wait until it is saved. The browser's
  Back button and closing the tab don't ask.
- A file over 25 MB is fetched into the pane only after "Open it here".

**0.35.0** (asked by lip: improve the preview further) changes the above:
- **Every file** opens in the pane; without a preview or editor it shows its details: size,
  date, folder, share links to copy, Download, Share link, Attach.
- **Without room for the pane** a click opens the file full size (`~view/`, `~edit/`), which
  has the file's actions; Close goes back to the folder.
- **Keys:** beside the list ↑ and ↓ move through the files (folders skipped), Escape closes
  the pane. Full size ← and → go to the previous and next file, Escape closes. Keys stay with
  text fields, menus, the divider and the viewer's own frames.
- **Large files:** over 24 MB (the proxy's limit for one answer) a file is fetched with
  `Range` in 16 MB pieces, up to 200 MB (editors 100 MB). Pieces of two versions are refused.
- Pictures and PDFs fetched once are kept in memory (96 MB, 32 MB each; keyed by path, date
  and size; emptied by any change); the neighbours up to 10 MB are fetched ahead. Text and
  editors always fetch.
- **Pictures** (F14): the wheel or a drag moves, Shift or Ctrl + wheel and pinch zoom (0.36.1), a button turns the view only.
- Checked by `test/drive-app.test.mjs`, `test/browse.test.mjs` and `test/client.test.mjs`.

### F20 Drive stays loaded (0.29.0; konbi, wiki decision 113)
Asked by lip: "keep plugin pages loaded if [the numbers] agree".
- Drive's page asks to be kept (`keepAlive`, webmail konbi21): using another app and coming
  back by the menu returns to the same place, with the open file, PDF page and uploads as
  they were. The folder is listed again on return.
- Choosing Drive while in Drive goes to Home. Signing out or switching account drops it.
- Check: infra `tests/e2e_keep_pages.py`.

### F21 Spreadsheets (0.30.0; konbi, wiki decision 124)
Asked by lip: "ok create the xlsx plugin", after a trial of open-xlsx-editor against IronCalc.
Built into Drive like the other editors, not as a plugin of its own: Drive holds the files.
- `.xlsx` and `.xlsm` open in the reading pane or full size; **New > Spreadsheet** makes an
  empty `.xlsx`. Save or Ctrl+S writes the file back; what is still being typed in a cell is
  entered first. Unsaved changes are asked about as for documents.
- The editor is `open-xlsx-editor` 0.9.1 (MIT) on the page `sheet.html` of konbi draw, in
  Drive's sandboxed frame. The page may load only its own files and sends nothing
  (Content-Security-Policy). Only the reviewed files of the package are built (checksums).
- Carlito, which has Calibri's widths, comes with the page.
- Saving rewrites only the parts that changed. Formulas a file stores with an empty result
  are worked out on opening.
- Look: one-line ribbon in the webmail's colours; on a phone, cells and formula bar only.
- **Save As** (F12) downloads a copy (xlsx, xlsm, csv or txt).
- Limits: the editor's menus are English only; charts not held by two cells (as some
  programs write them, not Excel) are kept but not shown; `.xls` and `.ods` aren't edited;
  two people saving the same file overwrite each other; the package is weeks old, reviewed
  only for what it can reach (network, storage, links, markup).
- Check: infra `tests/e2e_sheet.py`.

### F22 Reduce a PDF's size (0.37.0)
Asked by lip: a PDF shrinker without Stirling PDF.
- **Reduce size…** in a PDF's menu: light, medium (at first) or strong (Ghostscript's presets, pictures down to
  about 300, 150 or 72 dpi). Text stays text.
- Done on the server (`pdf-shrink`, asked through konbi's service with the `projects` credential:
  `POST /drive/shrink`, then `GET /drive/shrink/<job>`), so it goes on if the window is closed.
- The result is a copy "name (small).pdf" (the word in the person's language); the original is never changed.
  Not at least 3 % smaller: nothing saved. Up to 200 MB; one file per person, one at a time on the server.
- A file that is damaged, locked with a password, or that would lose pages is refused. A digital signature
  isn't valid in the copy. Without the service, the dialog says the server can't do it.
- Checked by `test/shrink.test.mjs` and `infra/stack/tests/test_shrink.py`.

### F23 Network folders (0.38.0)
**Not accessible** (0.95.0, konbi/infra#79): a network folder whose listing fails or takes more than 20 s keeps its icon and gets a "not accessible" badge, in the menu and in the lists, until it answers again. Each one shown is asked in turn, one request at a time, every minute while the page is visible.
Asked by lip: a person should be able to add an SFTP folder of their own in Drive's settings, shown with a
network folder's icon.
- **Settings > Drive** (`settings-page`): the list of my network folders, and a form: name, server, port
  (22), account, password or private key (with passphrase), folder on that server (`/`).
- The folder appears at the top of my Drive, to me only, with a **server icon** in the list, the menu's tree
  and the folder pickers. It isn't renamed, moved or deleted from Drive's pages: **Remove** in Settings, which
  deletes nothing on the other server.
- Done by konbi's service (`projects` credential: `GET`/`POST /drive/mounts`, `DELETE /drive/mounts/<id>`):
  a virtual folder of the file server, which keeps the secret encrypted and connects. The plugin keeps nothing.
- The folder is opened once when added; if it doesn't open, nothing stays. The server's host keys are
  remembered and shown; a server whose key changed is refused (remove it and add it again).
- Public addresses only, unless the administrator allows a private "host:port" (`DRIVE_NETWORK_HOSTS`).
  Up to 5 per person. A name already used in Drive is refused; a group's folder of that name, appearing
  later, goes beside it as "name (2)". Files there don't count in my Drive's limit.
- A folder an administrator attached is listed too, without its sign-in details, and can't be removed here.
- Without konbi's service, the page says network folders aren't available.
- Checked by `test/network.test.mjs` and `infra/stack/tests/test_mounts.py`.
- Its server icon has one colour (the theme's info blue) in the menu and in the lists (0.43.1).

### F32 Status bar (0.51.0)
Asked by lip: "add a status bar at the bottom of drive list pane with information about disk
usage, space used and allowed, that sort of useful feature".
- The foot of the left menu is one line as tall as the bar under the list (0.54.0, lip: "the
  footer should take as much heigh as the status bar"); what doesn't fit is in its tooltip.
- The space is at the foot of the left menu (0.52.0, lip: "move the usage part as a footer of
  the left panel"), in every view; the folders and links scroll above it. A meter, "used of
  limit" and what Photos takes of a shared space (Admin). 90 %: amber, "Almost full"; all of it: red, "Storage full". No limit: the used figure
  alone. On phones it is in the menu.
- Under the list, always in sight, the list scrolling above: on its left the number of files in
  all (0.53.0, lip: "remove the free space and move back the count to the right pane"; what is
  free is no longer said); on its right, the folder's items and the size of its files (not of what its folders hold); with ticked rows, the selection's.
  Nothing there during a search. The phone's upload button sits above the bar.
- In a network folder the bar says "not counted" (SFTPGo counts neither its files nor their size).
- The space comes from konbi's service, `GET /drive/usage` -> {used, quota, files,
  max_files, photos?} (SFTPGo doesn't tell a person's own key), asked again at each new
  listing and change. Without the service, no space figures.
- The bar and the menu's foot are Photos' too (0.51.1): `shared/photo-editor/src/status-bar.js`; Drive's part is
  `ui/status-bar.js`.
- Checked by `test/usage.test.mjs`, `shared/photo-editor/test/status.test.mjs`, and
  `tests/test_usage.py` in konbi/infra.

### F33 Sync with my devices (Syncthing; 0.55.0, for CORE-1.0RC3)
Asked by lip, 2026-12-08: add Syncthing to Drive.
- **What it is.** A folder of my Drive can be kept identical on my computers and phone. Drive shows it: a
  **Sync** page in the left menu (no preferences, no redirect to Syncthing's own page). Syncthing is
  the engine, never shown.
- **The Sync page.** (1) *This server*: its device ID, to copy and as a QR code (0.55.1, lip: drawn in the page, black on white; for Syncthing's Add device on a phone). (2) *My devices*: add one
  (its ID, a name), remove one, and for each its state (connected, last seen). (3) *Synced folders*: the Drive
  folders I chose, with state (up to date, syncing n %, out of sync, paused) and a count of conflicts.
  A folder's menu also has **Sync with my devices** / **Stop syncing**.
- **Beta (0.60.0, lip: "marque en bêta pour RC3").** Sync is shown as beta in the menu, the page's bar and a note: it was tried end to end with test devices and a phone, but few people have used it, adding a device is long, and no more is built on it until someone has used it from a computer to the end. Revisit the approach (for example a WebDAV sync client) if adding a device stays painful.
- **Guided (0.59.0, lip: "the computer can't find the server").** With no public discovery a device finds the server only by the address typed in its entry for the server (Advanced > Addresses; `dynamic` finds nothing). The page's "Add a device" is four steps (install, add the server with ID, QR code and **address**, look for the device, share a folder with the server); while looking it says how many minutes nothing has reached the server (`looked_for` in `GET /drive/sync`) and what to check.
- **Devices found (0.56.0, lip: "the devices that added the server should be discovered too").** A device that has
  added the server and dials it is unknown to Syncthing, which lists it as pending. **Look for a device** opens ten
  minutes for that person alone (`POST /drive/sync/look`); the unknown devices that tried since then show in the page
  (name and ID, never the address) with **Add**, which does what adding by ID does. Another person's page shows none.
  Two people looking at once could see each other's device: the page tells them to check the ID's first group.
- **Folders shared from a device (0.57.0, lip: "no pop up on the server to choose the receiving folder").** A folder a person's
  own device shares with the server is listed by Syncthing as pending; the page lists it under **Offered by your devices**
  (only offers from that person's devices, never another's; encrypted ones left out), with a number on the menu entry. **Choose
  where** opens the folder chooser (`POST /drive/sync/offers {id, parent}`); the folder is made inside the chosen one, named
  after the offer's label, under the offered ID, and shared with all the person's devices. The same limits and refusals as
  any synced folder.
- **Its icon (0.58.0, lip).** A synced folder shows two round arrows in the theme's success green (as a network folder shows a server), in the lists, the menu's tree and the choosers. The icons come from `GET /drive/sync/paths` (quick, apart from the page's own state), asked once for a few seconds for all views.
- **Which folders.** My own folders only. Not a network folder, not a shared folder of a group or someone else, not
  my whole Drive root (a folder at least one level down). Up to 10 per person, 5 devices.
- **How it works.** One Syncthing in the stack (official image, pinned), on the files of the file server
  (same volume, same user id). One instance for all: each synced folder is shared with its owner's devices only, so
  a device sees nothing else. Its own web page and API are never public; only konbi's service (`projects` credential:
  `GET/POST/DELETE /drive/sync/...` on port 8004) talks to it, with its key, and only for the person whose key
  asks. Open port 22000 (TCP and UDP) for devices; discovery on the local network off.
- **Drive's side.** Syncthing's markers and temporary files (`.stfolder`, `.stignore`, `.syncthing.*.tmp`,
  `.stversions`) are hidden from lists, search and sizes. After a sync, the person's space is counted again
  (the file server scans its quota), so the status bar stays right. A file changed on two sides is kept
  by Syncthing as `name.sync-conflict-…`; Drive shows the number in the Sync page.
- **Privacy (lip, 2026-12-08: no public discovery).** Global discovery, relays and local discovery are off.
  Devices connect straight to the server, so the Sync page shows its address (`tcp://<mail host>:22000`) beside
  its ID, and a device is added by ID with that address. No outside server hears of the devices. Two devices
  never reach each other, only the server: each device syncs with the server, not with the other devices.
- **Versions (lip: keep them).** A replaced or deleted file is kept as an old version (Syncthing "staggered": 30
  days, one per hour the first day, one per day the first month) in `.stversions`, hidden from Drive. It counts
  in the person's space. Restoring one is done by copying it back by hand (no restore button yet).
- **Phones.** Android: Syncthing-Fork. iPhone: nothing built, the page does not mention it (lip: "osef").
- **Without the service** (or without Syncthing in the stack): no Sync page; Drive is as before.
- **Left out.** Photos' folders, and a restore button for old versions.
- Built: `lib/sync.js` (markers, IDs, `useSync`), `ui/sync-view.js` (the page), the folder menu in `ui/files-page.js`,
  `projects.js` (`sync`, `addSyncDevice`, ...); the service is `devsync.py` in konbi/infra. Renaming or deleting a synced folder
  leaves Syncthing without its path: stop its sync on the Sync page first.
- To check: `test/sync.test.mjs`; `infra/stack/tests/test_sync.py`; hiding markers `test/browse.test.mjs`.

### F34 Folders shared with people and groups (0.61.0; konbi, wiki decision 205)
Asked by lip, 2026-12-08: "un meilleur partage de fichier et dossier entre membres du LLDAP"; SFTPGo only shares by link, with nothing tied to the directory's accounts.
- **What it is.** I share one of my own **folders** with people or groups of the directory, each with a right: **Can read** or **Can edit** (add, change, rename, delete inside it), and optionally **May share on**. They see it in **Shared with me**, like a group's folder, and may move it into their own folders (F18). Links (F7) stay for people outside.
- **Folders only.** The file server mounts a folder, never one file: to share a file, put it in a folder and share that.
- **Where.** A folder's menu: **Share with people…** (my own folders; a folder given to me that I may share on). It opens one dialog: who has it now (right, change it, ✕ to stop), the right to give, the "may share on" box, a search over people and groups, one click to give. The left menu has **Shared with people** (`/~people`): **Shared by me** (who has each, stop sharing) and **Shared with me** (from whom, my right, open, leave).
- **Who may be picked** follows the directory (`.env` DIRECTORY, infra README): open, everyone who uses Drive and every team group; private, only the people of my own groups and those groups. A person is never found by guessing a name.
- **Re-sharing.** The owner gives any right. Someone with **May share on** adds people with at most their own right and without the right to share on, sees only those they added, and removes only those. Nobody else can change a grant. Anyone leaves a share given to them directly; one given by a group ends by leaving the group.
- **What a share is.** The folder stays in the owner's home; nothing is copied; its files count in the owner's space. A group is its members now: joining gives the folder, leaving takes it (every minute and at sign-in).
- **When the folder moves.** A share follows the folder itself (device and inode), not its name. Moved, renamed or deleted, or another folder made at that path, and sharing **pauses** (nobody has it; the owner sees "Paused"); it resumes if the same folder returns. Before such a move or delete Drive asks: **Move and stop sharing** / **Delete and stop sharing** (`lib/sharing.js confirmEnding`, in `moveItem` and `removeItem`). Stopping a share deletes nothing.
- **Limits.** 200 shares per person, 100 people and groups per share. Not for a network folder, a synced folder is allowed. A folder given to me can't be renamed or deleted by me, only moved (F18).
- Built: `lib/sharing.js`, `ui/people-dialog.js`, `ui/people-page.js`, `projects.js` (`shares`, `sharePeople`, `shareFolder`, `shareAdd`, `unshare`); the service is `shares.py` in konbi/infra (routes `/drive/shares...` on port 8004), with `places.py` and `hooks.py`.
- To check: `test/people.test.mjs`; `infra/stack/tests/test_shares.py` and `test_places.py`.

## Refreshing in place (0.99.0)
After a change, the list keeps its rows (the spinner shows only when there are none: first load or another folder) and the menu tree keeps its branches; each folder is listed again and replaced when its answer arrives. Returning to Drive from another app reloads only after more than 30 s away. **Full reload (0.99.1):** the last listing of the folder shown is kept with `api.storage` (this device, not synced; one folder, at most 400 entries, `lib/last-list.js`) and drawn while the real one loads. The Drive shows once the account is known; the key is checked behind it. **0.100.0:** the menu's loaded branches are kept the same way (`api.storage`, at most 40 branches and 800 folders) and drawn as stale until listed again; a **Refresh** button (computer: beside Upload; phone: in the header) and the **R** key (not while typing) forget the cached listings and reload in place (ticket konbi/konbi#62, points 4 to 6 done).

**To check.** Change something, or switch away 40 s and back: no spinner, no empty menu.

## Credits and source code (0.39.0)

"Connect & apps" ends with **Software and source code**: SFTPGo with its authors and no claim of endorsement (SFTPGo's additional terms, AGPL 7.3(b) and 13.1), EdenText with what konbi adds to it, and konbi, each with a link to its source. The SFTPGo and EdenText links name the versions konbi's stack runs: change them with the stack.

### F24 Text editor with syntax colours (0.40.0)

Text files (F14) open in CodeMirror 6, bundled in the plugin, in the reading pane and full
view: colours by file name (`lib/syntax.js`), including `{{ ... }}` template actions in HTML
and XML; line numbers, folding, bracket matching, completion, find and replace. Tab indents
(Escape, then Tab, leaves). Indentation and line endings stay the file's own. Colours come
from the webmail's theme variables, with a light and a dark set for syntax. Over 2 MB a file
is read-only. Markdown keeps its own editor (F15). No preferences.

0.41.0: **New > Text or code file** creates an empty file (`.txt` added unless the typed
extension is one edited as text, or Markdown's) and opens it. The shared folders (F18) are
a tree like Home's: each opens down to the current place, itself included.

### F35 Cover and bars under a song (0.63.0)
Asked by lip, after Winamp's removal: "something pretty, with an equalizer?"; answer: bars that
follow the sound and the cover, **no sliders** (no tone controls).
- The cover: the picture inside the file, read from its first bytes (MP3 ID3v2.2 / 2.3 / 2.4 and
  FLAC; nothing else, nothing from a server, `src/lib/cover.js`); shown beside the name instead of
  the file's icon. Without one, the icon as before.
- The bars: 32 bars on a canvas in the theme's primary colour, drawn from Web Audio's analyser
  on the player's own sound. The audio graph is made only once the browser lets it run (a
  suspended one would silence the song), so a song that autoplays unprompted plays at once and
  its bars start with the first allowed moment. They fall to a thin line when paused; with
  "reduce motion" they stay still. Videos have neither.
- Checked by `test/cover.test.mjs` (tags built by hand) and `test/drive-app.test.mjs`; **the bars
  are not tested with real sound in jsdom, only by eye in a browser.**

### F36 Sound and video: lock screen, Space, arrow keys (0.64.0)
Asked by lip: small tunings of the player.
- **Lock screen and headphones** (Media Session): title (file name without its extension), the
  folder as artist, the cover, and play, pause, previous and next (the last two when the folder
  has a song before or after). Videos get title and play / pause. Nothing new is loaded.
- **Space** plays and pauses the open sound or video, unless the key is meant for something else
  (a field, a button, a link, the text editor).
- **Arrow keys do not start each file**: going through the list with them opens the file without
  starting it; a click, Enter, a chosen song or the end of the one before starts it (F29, F30).
  The last arrow key counts for 0.8 s and a click clears it.
- Checked by `test/drive-app.test.mjs`; **the lock screen is not tried on a phone**.

### F37 Going through pictures (0.65.0)
Asked by lip: "fais défiler seulement les images, et plus fluide? cache?". Refines F19.
- **Pictures only:** in the full view of a picture, previous / next and the keys ← and → go to the
  folder's other pictures (not to a PDF, a zip or a song in between), in the list's order; the
  position counts pictures. Other files go through all files as before; the pane's ↑ and ↓ still
  go through all files.
- **Faster:** the next two pictures and the one before are fetched after 120 ms on a picture (they
  are up to 10 MB each, through the byte cache of F19) and **decoded ahead** (an `Image` on
  their address). Their addresses are kept (the last 8, the oldest revoked): a picture already
  warmed shows at once, with no "loading" step, and no new decoding.
- Memory stays small: 8 addresses, and the existing 96 MB cache of bytes.
- Checked by `test/browse.test.mjs`, `test/image-urls.test.mjs` and `test/drive-app.test.mjs`;
  **the speed is not measured in a browser** (jsdom decodes nothing).

### F38 A song's info (0.67.0)

Under an MP3's player, **Edit info** opens a form: title, artist, album, album artist, year, track number, genre, cover (JPEG or PNG, 5 MB at most; add, replace, remove).

- The file is read again when the form opens, and saved only if it hasn't changed since. The next song doesn't start while the form is open.
- Only what was changed is rewritten (ID3v2.2, 2.3, 2.4; a file without a tag gets 2.3). Other frames are copied byte for byte; the sound is not touched. An ID3v1 tag at the end follows the new values.
- A tag that can't be read whole is refused, never rewritten with something missing.
- Limits: MP3 only, one file at a time, files up to the upload limit (100 MB).

### F39 Continuous playback (0.67.0)

While a song plays, the next two songs of the folder and the one before are fetched, one after the other (files up to 32 MB; a few are kept in memory). At the end of a song the next one starts at once. The same player goes from song to song, in the pane and in the full view. This is not gapless playback: a very short silence between two tracks can remain.

### F40 The song as a status (0.68.0)

With a webmail from konbi50 and an app that shows it (Chat), a button under the player: **Show in my status**, off until chosen, remembered. While a song plays, its title and artist (tags, else the file's name) are the person's status with 🎵; pause or the end puts back the status of before. A status chosen by hand meanwhile is left alone, and the song's ends by itself after 20 minutes if the tab is closed.

### F41 The player, on its own (0.68.0)

The audio element lives as long as the plugin's frame (lib/player.js), kept loaded by the webmail while Drive is away. The preview takes it into itself while a song is on screen and gives it back after: folders, other files and other apps don't stop it. It goes on to the next song of the folder it was started in, and a video silences it. The page follows the player only while it is on screen. With a webmail from konbi51 (`ui.setPlayer`), five small bars (low to high sounds, 0.69.0) replace the notification bell in the app bar while a song is loaded, low when paused; a click opens the song. Closing the player (the cross under it) takes the oscilloscope away.

### Section icons (0.75.0, lip)

Each section of the left menu (Home, Shared with me, Network folders, Links, Tags) has a coloured icon beside its title; a tag's row and page show a tag icon in the tag's colour.

### Network folders in the menu (0.74.0, lip)

Network folders (F23) have their own section of the left menu, **Network folders**, with their trees, as **Shared with me** has for shared folders. They are no longer listed under Home, neither in the tree nor in the list of the folder they are attached to; search, the choosers and the folder's own page are unchanged.

### F42 Tags (konbi; wiki decisions 236 and 241). 0.73.0

Asked by lip: tags that work across konbi's apps and in Drive, personal and for the team, towards projects. Drive is the first app; the common rules are in the wiki page **Tags**.

- **What it is.** I put coloured tags on files and folders and list everything that carries one, wherever it lies. **A tag gives no access:** I see a tagged item only if I could already open it.
- **Two kinds.** *Mine*: only I see it. *A team's*: it belongs to one of my LLDAP groups; its members see it, set it and manage it.
- **Who may set one.** My own tag, on anything I can see. A team's tag, any member of that group, on anything they can see. The file is not changed, so read-only access is enough.

**Where in the interface** (computer and phone):
- **Tags…** in a row's menu and in the selection bar: the tags with a box each (mixed state for a selection), a search field, and **New tag** (name, colour, *Mine* or a group). The colours on offer are those of konbi's illustrations: red, orange, yellow, green, teal, blue, purple, pink, grey.
- A **Tags** column in the list (0.74.1, lip): the first tag, then "+n"; on a phone and beside the reading pane, chips or dots after the name. All of them in the file's details.
- Left menu **Tags**, under Shared with people, always there (0.74.1), with **New tag**: *Mine*, then each group. A click opens `/~tags/<id>`: the tagged items with their folder, like search results; open, show in folder, remove the tag.
- A tag's own menu: rename, colour, delete. Deleting says how many items carry it and removes the tag, never the files.

**Following a file.** An item is known by what it is on disk (device and inode, as F34) with its path, size and date. When a tag is read:
1. The same item is at the recorded path: fine.
2. Else it is found elsewhere in the data (renamed or moved by SFTP or WebDAV; inode, with the same name or the same size and date): the link follows, the path is updated.
3. Else something of the same kind is at the recorded path (saved by replacing the file: editors, Syncthing, overwriting uploads, a restored backup): the link takes it.
4. Else the item is marked missing, hidden, and dropped after 30 days.

- Drive tells the service about its own moves (`moveItem`), which also covers a move between two folders that copies and deletes.
- In the trash, a tagged item is hidden; restored, its tags are back. A copy carries no tags.
- The search for moved items runs when a tag's list finds one missing, and every hour; it never runs for the folder listing.

**Not in this version.** Network folders (their files are on another server), tags in the search box, rules that tag by themselves, mail and the other apps (stages T2 to T4).

**Limits.** 200 tags per person or group, 20 tags per item, 5000 tagged items per person or group; a name is 1 to 40 characters.

**The service** (konbi/infra, `sftpgo-hooks/tags.py`; routes in `key_routes.py`):

| Route | Does |
|---|---|
| `GET /drive/tags` | my tags and my groups', with the count of items I can open |
| `POST /drive/tags` | `{name, color, group?}` creates |
| `POST /drive/tags/<id>` · `DELETE` | renames or recolours · deletes |
| `POST /drive/tags/apply` | `{paths, add, remove}` |
| `GET /drive/tags/in?path=` | the tags of what is in one folder |
| `GET /drive/tags/items?tag=` | the items of a tag, at my own paths |
| `POST /drive/tags/moved` | `{from, to}` after Drive moved something |

Paths are the person's own Drive paths; the service turns them into places on disk through their SFTPGo user, as search does, and back. It refuses a path the person may not list. Neither names nor paths are logged.

**To check.** Service (`infra/stack/tests/test_tags.py`): another person never sees a personal tag; a non-member never sees a team's; a tag shows no item outside one's folders or permissions; each of the four cases above; trash and restore; limits. Drive (`test/tags.test.mjs`): the dialog on one and several items, chips, the tag's page, a move keeps the tag, a key from an older service hides the whole feature.

**Order of building.** (a) the service and its tests; (b) Drive's dialog, chips and tag page; (c) move and trash, checked on mail.konbi.cc.

### F45 Bullets: a notebook in Drive (konbi; wiki decision 271). 0.83.0 to 0.88.0, **removed in 0.89.0** (wiki decision 305; kept here as history)

lip, 2026-12-14: "un silverbullet qui écrit ses fichiers dans un répertoire de Drive", "pas d'application séparée mais intégrée dans un dossier dans Drive", "un outil solo en premier", "dans le Drive de chacun".

**What it is.** Each person's top-level `Bullets` folder opens as SilverBullet 3: Markdown pages linked with `[[name]]`, backlinks, a journal, queries and search. The pages are the folder's `.md` files: they are in Drive's search, tags, shares, sync and the nightly backup, and a page changed in Drive shows in SilverBullet at once (and the other way).

**In Drive.**
- **Bullets** in the menu (notebook icon, amber), and the folder itself (`/Bullets`, top level only) open the notebook. A `Bullets` folder anywhere else, or under it (`/Bullets/Journal`), is an ordinary folder.
- The view keeps Drive's bar; **Files** (`~bullets-files`) lists the folder as files.
- SilverBullet keeps a session and an offline copy, which a sandboxed frame can't: Drive asks the webmail (`api.ui.showFrame`, konbi92) to lay SilverBullet's page over the view's area, on SilverBullet's own origin. The frame follows the area, is hidden while the phone menu covers it or the page is out of sight, and is kept loaded until Drive closes. An older webmail: a notice and a link to open it in a tab.
- Config `bulletsUrl` (https), and its origin in `frameOrigins`; empty: no Bullets entry.
- **Beta** (0.84.0, lip 2026-12-14: "marque bullets en bêta avec les crédits"): a beta badge in the bar and "(beta)" in the menu; a line under the notebook names SilverBullet, its authors, its licence (MIT) and its source; SilverBullet is in Help's and Settings' credits.

**On the server** (konbi/infra, stack README "Bullets"): SilverBullet on `bullets.<domain>` with no accounts of its own; Authelia signs in; `bullets-service` (`sftpgo-hooks/bullets.py`) makes the person's space (`/<user>`, folder `<their Drive>/Bullets`) the first time; Caddy lets each person reach their own space only, and closes SilverBullet's dashboard, setup, sign-in, shell, proxy, headless browser and MCP. The pages are written as SFTPGo's user. Someone without Drive gets no space.

**Not in this version.** Shared (team) notebooks; Bullets on Drive's Home page; SilverBullet following the webmail's theme (it has konbi's blue and font only).

**Limits.** Files written by SilverBullet count in the Drive quota only after SFTPGo's next scan. Two edits of the same page at once, one in Drive and one in SilverBullet: the last saved wins.

**To check.** `test/bullets.test.mjs` (routes, the frame asked for and hidden, Files, older webmail, no server); infra `tests/test_bullets.py` (setup on first use, one space per person, refusals); in the browser: open Bullets, write a page with a link, see the `.md` in Files, edit it in Drive and see it in SilverBullet.

### F46 Sign a PDF (konbi; wiki decision 280). 0.85.0
lip, 2026-12-14, after studying Stirling-PDF again: "integre la signature a drive sans reintegrer stirling en restant MIT".

**What it is.** A visible signature on a PDF, done in the browser: a picture of one's signature is placed by hand on a page and stamped there with pdf-lib (MIT). The signed copy, "name (signed).pdf" (the word in the person's language), goes beside the original, which is never changed. No server part, no Stirling-PDF.

**In Drive.**
- **Sign** in a PDF's toolbar (reading pane and full view). First **My signature**: the one kept from last time (**Mine**), or a new one, **Draw** (finger, mouse or pen, on a white pad with a line to sign on; **Clear**) or **From a picture** (a photo or scan on white paper: light pixels turn clear, the picture is cut to the ink). A new one is kept for next time in the webmail's plugin storage (`signature`: a PNG data URL of at most 900 pixels a side, and its width / height); one per person, no setting.
- **Place it**: the signature shows on the page in front, bottom right, in a dashed frame. Drag it (to another page too), tap a page to bring it there, drag the round corner to size it; zooming keeps it in place. A bar under the toolbar says how, with **Cancel** and **Sign a copy**.
- **Sign a copy** stamps it, saves the copy, says so and opens it.
- A PDF locked with a password, or one pdf-lib can't read, is refused with a message; the original stays.

**How.** konbi draw 0.7.0's viewer (`pdf.html`, pdf.js) shows the picture over the pages and answers `where` with the spot in the page's own units (lower left corner as seen, width, height, the page's turn); `lib/sign.js` draws the picture there, turned with the page so that it stands upright. Messages: `place`, `where` / `spot`, `unplace` (draw `src/pdf.js`).

**Not in this version.** A certificate signature (PAdES, a sealed and dated document: a small server part with pyHanko, MIT, later if asked); a qualified (eIDAS) signature, which needs a certified provider; several signatures or initials on each page in one go (sign the copy again); asking someone else to sign; a typed name in a handwriting font; Sign in the file's menu without opening it.

**Limits.** pdf-lib writes the whole file again: a digital signature already in the PDF isn't valid in the copy. Form fields stay fillable. The PDF must fit in what Drive reads in the browser.

**To check.** `test/sign.test.mjs` (names, kept signatures, cutting to the ink, clearing paper, the spot, the stamp on the right page, refusals). Pages turned 0, 90, 180 and 270 degrees were stamped from pdf.js's own viewports and drawn with poppler: the picture fell in its frame, upright. The viewer was tried in Chromium at phone size (place, drag, size, tap, zoom, spot, unplace). In a webmail: sign a PDF on a phone and on a computer, open the copy.

### F47 Merge PDFs (konbi). 0.90.0

With two or more ticked items, all PDF files, the ⋯ menu of the selection bar offers **Merge PDFs**. The pages follow the order of the list on screen. The result is saved in the same folder as `<first name> (merged).pdf`, or with a number if taken; the originals are never written over. It is made in the browser (pdf-lib). Refused: more than 100 MB together, a password-protected or unreadable file (named in the message). Form fields and bookmarks are not carried over.

### F48 A PDF button (konbi). 0.91.0

Every action on PDFs is in the menu of one button, icon `file-type-pdf`, label "PDF" (the icon alone on small screens).

- **List:** shown in the selection bar when every ticked item is a PDF. Two or more: Merge PDFs (F47). One: Sign (opens the file, then F46), Reduce size (F22).
- **Reader:** takes the place of the Sign button: Sign, Reduce size.
- Reduce size is no longer in a file's ⋮ menu, nor Merge in the selection's ⋯.

### F49 Extract pages of a PDF (konbi). 0.92.1

**Extract pages…** in the PDF menu (F48), with one PDF ticked or open. A dialog shows the pages as thumbnails (konbi's page picker, `pick.html`, needs draw 0.8.0): touch the pages to keep, or write them; the two stay in step. Touched pages are kept in page order. Written: numbers and ranges separated by commas (`1-3, 5`), kept in the order written; `5-3` runs backwards. The result is saved beside the file as `<name> (extract).pdf`; the original is never written over. Refused: a page that isn't there, a password-protected or unreadable file.

### F50 Rotate pages of a PDF (konbi). 0.93.0

**Rotate pages…** in the PDF menu (F48). The thumbnails of F49: touch the pages to turn, or none to turn them all; **Turn left** and **Turn right** by a quarter turn, shown at once (draw 0.9.0). **Save a copy** writes `<name> (rotated).pdf` beside the file; the original is never written over. Forms and bookmarks stay.

### F51 A Tags button (konbi). 0.94.0

Replaces "Tags…" in the ⋯ menu of the selection and in a file's ⋮ menu. The button lists the tags (mine, then each group's) with a box each; a tick is applied at once, and the list of files is read again when the list of tags closes. Several items: half ticked when only some carry the tag; ticking it then gives it to all. "New tag…" opens the dialog of F42, which makes tags. Shown where F42 allows tags; also in the full view. The current folder's own menu keeps "Tags…".

### F53 Compress an attachment before sending (konbi). 0.96.0

In a message being written, a JPEG, PNG or PDF of 1 MB to 25 MB shows **Compress** beside its name (webmail konbi115, slot `composer-attachment-actions`). One press; the smaller file takes its place in the message and a notice says from what size to what size. The file on the computer, in Drive or in the received message isn't touched. Removing and attaching again brings the original back. Under 10 % gained, nothing changes and the notice says so.

- **Pictures** are redrawn in the browser, nothing leaving it: longest side 2048 px at most, JPEG at quality 80 (PNG stays PNG only when it has see-through parts). The camera's details (date, place) are dropped. HEIC, WebP and GIF are left alone (animation, support).
- **PDFs** need Drive and konbi's service: `POST /drive/shrink-file?level=medium` (25 MB, one at a time per person) has the same **Ghostscript** as F22 rewrite it (150 dpi). Nothing is saved in Drive or kept on the server. A digital signature isn't valid in the smaller file.
- **Engine and licence:** Ghostscript, AGPL-3.0, Debian's package run unchanged as a program (already listed in infra `THIRD-PARTY.md`), compatible with konbi's AGPL-3.0; pictures use the browser's own encoder, no third-party code.
- Sending while it says "Compressing…" sends the original.

### F54 An Image button (konbi). 0.97.0

Every action on a picture is in the menu of one button, icon `photo`, label "Image" (the icon alone on small screens): Retouch (F31; not on a GIF), Crop, Rotate, Flip, Resize, Convert, Compress, Remove metadata (F16). Crop, Rotate and Flip open the photo editor (F31) on that tool, with a line saying what to do; Resize, Convert, Compress and Remove metadata open the F16 dialog. (0.98.0)

- **List:** in the selection bar when exactly one picture is ticked. Retouch opens the picture, then the editor.
- **Open picture** (pane and full size): beside the zoom buttons, also when the picture is too large to show (without Retouch).
- It replaces the "Image tools" and "Edit photo" buttons. Several pictures: nothing yet; konbi/infra#57 adds its actions here.

**To check.** `test/image-menu.test.mjs`, `test/drive-app.test.mjs`.

### F43 Folders that feed a website (0.101.0)
The server names them in `SITE_FOLDERS` ("owner/folder,…"). `GET /drive/sites` gives each person the paths of those in their Drive, their own or shared with them. Drive shows them with a globe in the list, the menu and the pickers, with the label "Feeds a website". A globe wins over the synced-folder icon. Under "Shared with me" in the menu they come first (0.102.0). Without the setting or the route, nothing changes.
