# bulwark-chatto: specification

Draft, 2026-11-28. A **Chat** app inside Bulwark with every feature of
[Chatto](https://chatto.run), in konbi's design. Chatto 0.6.0 stays the server;
its screens are rebuilt as a Bulwark plugin.

Written from reading the source of Chatto `v0.6.0` and of `konbi-bulwark`.

Status (2026-11-30): **M0 to M5 are built**, Chat 0.5.2 on konbi's dev server, merged
into `main`. M0 (lip's **go**) and M1 are closed. M2 to M5 wait for their own tests
(section 15): real days of use, a call from another network on real devices, and an
administrator's use; deleting a room isn't possible (#19). M6 is not started.
Statements marked *(to prove)* are still open.

**Optional since 2026-11-30** (konbi/infra#31, wiki decision 126): switched on or off with the
stack's `scripts/modules.py` (`chat`); off on konbi's dev server, its data kept.

## 1. Goal and rules

Team chat (rooms, threads, direct messages, files, search, calls, bots,
moderation) next to Mail, Drive, Tasks and the other apps.

- **Bulwark's design comes first** (lip, 2026-11-28): the most important requirement.
  Chat's web screens look and behave like the rest of the app: its UI kit, colours,
  spacing, layouts, light and dark themes, phone layout.
- **Full parity** with Chatto's web client. A feature is dropped only if section 9
  says so and lip has agreed (open question 2).
- **No Chatto screens**: its interface is not framed or linked to (decision 4).
- **Rebuild what is needed**, including changes to `konbi-bulwark`, kept small and
  isolated.
- **Reuse what is reusable**: the server, and the `@chatto/client` library.
- Languages: English, French, German.

## 2. Facts that shape the design

| Fact | Consequence |
|---|---|
| Public API: 221 calls (ConnectRPC; 143 user, 68 admin, 6 sign-in, 4 discovery) | The plugin can do what Chatto's client does |
| Live updates: WebSocket only, protobuf, protocol version 4, 54 event types | Bulwark's plugin proxy has no WebSocket: a relay (6.3) |
| Chatto rejects a WebSocket whose `Origin` is `null` | A sandboxed page can't connect directly; the relay sends no `Origin` |
| `@chatto/client` 0.6.0 (npm, Apache-2.0, about 27,000 lines, no UI framework) | Data, sync and requests are reused |
| Chatto's screens and components: about 63,000 lines of Svelte and TypeScript | Rebuilt in React (konbi's plugins together: about 9,100 lines) |
| Chatto sends `X-Frame-Options: DENY` and `frame-ancestors 'none'` | Left as is |
| Plugin frames: opaque origin, `connect-src 'self'`, only `clipboard-write` | No camera or microphone: calls live in Bulwark itself (K2) |
| Plugin size limit 5 MB; proxy: 25 MB buffered, 100 MB upload, shared rate limit | Section 6; the size limit is far enough (15.1) |
| Access tokens last 15 minutes; Bulwark's proxy renews a rejected provisioned key once | Tokens fit the existing provisioning |
| Between 0.5.0 and 0.6.0 (17 days): interface 636 files, +30,962 / −8,132 lines (tests included); client library +2,489 / −897; API definitions +254 / −31, 5 calls added, none removed | Parity is continuing work (section 14) |
| Before 1.0, Chatto warns of unannounced API breaks | Versions are pinned |

## 3. Architecture

```
Browser: Bulwark (mail.<domain>)
  ├─ plugin "chat" (sandbox) ── requests ──► Bulwark plugin proxy ──► chatto:4000
  │        │                                      ▲ keys per person
  │        └─ live updates (WebSocket) ──► chat-relay ──► chatto:4000
  └─ call panel (Bulwark itself, K2) ──► LiveKit

chat-service: accounts, tokens (port 8003), tickets (8005), offboarding
   ├─ operator socket ─► chatto      └─ LLDAP (read only)
chatto ─► nats (JetStream data)      chatto ◄─ webhooks ─ livekit
```

| Part | Repo | New or changed |
|---|---|---|
| Plugin `chat` | `bulwark-chatto` | new |
| Account and token service `chat-service` | `infra`, `stack/chat-service` | new |
| Authelia identifiers (5.3) | `infra`, `stack/chat/subjects.sh`; Authelia client | new |
| Realtime relay | `infra`, `stack/chat-relay` | new |
| Chatto, NATS, LiveKit | `infra`, `stack/compose.yaml`, Caddy | new services, published images |
| Calls, push, host API | `konbi-bulwark` | changes K1 to K5 (section 10) |

Chatto itself is **not forked**.

## 4. Deployment

- Part of the stack (`stack/compose.yaml`, started by `up.sh`). Images, each pinned to
  an exact version: `ghcr.io/chattocorp/chatto:0.6.0`, NATS 2.14.10, LiveKit 1.13.11
  (upstream's example uses `latest`).
- Hosts: `chat.<domain>` (Chatto: API, files, and its own web and mobile clients),
  `calls.<domain>` (LiveKit signalling, port 7880). `*.dev.konbi.cc` already resolves.
  **`chat.<domain>` is not public**: it answers inside the Docker network (port 8443). An empty
  `CHAT_PORT_SUFFIX` in `.env` puts `chat.<domain>` on the public port; that is lip's
  decision (open question 7). Bulwark's plugin does not need it.
- Public ports for calls: 7881/TCP, 7882/UDP, 3478/UDP (agreed 2026-11-28, open on the
  dev server), added by `compose.calls.yaml` and two lines in `.env`; without them nothing
  is published. Signalling then answers on port 443 of `calls.<domain>`, `/rtc` paths
  only (LiveKit's server API is not found from outside; Chatto uses the inside address).
  LiveKit announces the server's public IPv4 address and runs its own TURN, which reaches
  the media server by a fixed address on a network of its own and no other private address.
- Settings: external NATS with a token; `CHATTO_CORE_SKIP_SETUP_WIZARD=true`;
  `CHATTO_AUTH_DIRECT_REGISTRATION=false`; `CHATTO_AUTH_DIRECT_LOGIN=true` (used by
  the service only, 5.2); `CHATTO_OPERATOR_API_ENABLED=true`;
  `CHATTO_WEBSERVER_TRUSTED_PROXIES` (Caddy); search
  (`CHATTO_SEARCH_ENABLED`, `CHATTO_SEARCH_PROVIDER_ENABLED`); media processing
  (`CHATTO_VIDEO_ENABLED`, `CHATTO_ASSET_PROCESSING_ENABLED`); push
  (`CHATTO_PUSH_*`, with Chat's own key and a contact address the push services see:
  set `CHAT_VAPID_SUBJECT`).
- Attachments in NATS to start with; S3 later if needed.
- Secrets generated like the rest of the stack, never in Git.
- Backups: `scripts/backup-chat.sh`, while Chat runs, makes two encrypted files: Chatto's
  own backup with the message keys, and Chat's lines of `.env` (LiveKit's keys among
  them) with the account service's state. Both need `CHAT_BACKUP_PASSPHRASE`; **keep the
  backups and a copy of the passphrase off the server**. Without the keys, messages
  can't be read. `scripts/restore-chat.sh` puts one back; tried into a throwaway stack
  (`tests/run_chat_restore.sh`): a person signs in with the restored password and reads
  the restored message.
- Search: Chatto's own provider, with analyzers for English, French and German
  (`CHAT_SEARCH_LANGUAGES`). Its index (volume `chat-search`, readable by Chatto only)
  **holds message text in the clear** on the server; it is rebuilt from the messages when
  empty, is not backed up, and a restore empties it.
- Memory is small (15.1): under 100 MB for each of Chatto and NATS, and about 110 MB
  for LiveKit in a two-person call. One video is processed at a time
  (`CHATTO_ASSET_PROCESSING_MAX_CONCURRENT_JOBS=1`); memory and CPU while processing
  long videos are not measured yet.

## 5. Accounts and access

### 5.1 Accounts
LLDAP stays the only place people are managed (decision 5). `chat-service` reads it with
its own read-only user (`konbi-chat`) and creates a Chatto account for each person with
access **in advance** (operator `CreateUser`: login = uid, display name, verified email,
random password), so colleagues are listed before they first open Chat. Passwords are
kept in the service's `chat.json` (0600).

An account belongs to a directory entry (LLDAP's `entryUUID`), not to a username. When
a username is given to someone else, the earlier account is deactivated, unlinked from
Authelia and renamed `<uid>-left-<random>`, and the new person gets a new account. Its
data stays under the old account. Chatto can't take a verified email address away from
an account, so a new account for the same address is created without one; nothing konbi
uses needs it.

**Usernames are the directory's.** The service signs in and finds accounts by username,
and Chatto lets people rename themselves: a renamed account would be lost to the service,
and a name could be taken before its owner had an account (found 2026-11-28, before any
production use). Two guards: Chatto refuses a person's own change once their Authelia
sign-in is linked, and refuses unlinking (`manage_usernames`, `allow_unlinking`); and the
service gives a changed username back at the next sync, and never hands a person an
account that is someone else's. Display names stay theirs to change; the directory's
replaces one only when it changes in the directory.

### 5.2 Tokens
The service signs in as the person (`POST /auth/login`, internal), keeps the refresh
token and renews with it. A password is set **once**: changing it ends the person's
sessions. Bulwark gets access tokens from the service's provisioning address
(`chat/api`); the plugin never sees them.

**No password works from outside.** On `chat.<domain>`, Caddy passes on only what
Authelia sign-in and a running session need under `/auth`, so a new route there starts
refused. It also refuses the calls that change a password or link a sign-in
(`ChangePassword`, `StartExternalIdentityLink`, `DisconnectExternalIdentity`, the
admin's `ChangeUserPassword`), the setup service, `/debug` and `/metrics`. The list comes
from Chatto 0.6.0's routes: check it at every upgrade. Self-service password change is
not offered. Chatto's own sign-in page still shows a password choice, which is refused.

### 5.3 Chatto's own clients
Its web, mobile and desktop clients sign in with Authelia (a new client there; OIDC provider
`authelia`, callback `https://chat.<domain>/auth/providers/authelia/callback`,
`auto_provision=false`). The service links each account to the person's Authelia
subject (operator `LinkUserExternalIdentity`); Chatto matches by that subject only,
never by email. Authelia gives the client to members of the group with Chat only.

Proven (P4): the subject is Authelia's opaque identifier, known only to its storage.
`chat-subjects`, a container with Authelia's database and **no network**, makes the
identifiers of the members the service lists (`authelia storage user identifiers
generate`) and exports them; the service links them. In Chatto's web app alice and bob
signed in with Authelia and got their own accounts; someone outside the group was
refused by Authelia, a deactivated person by Chatto.

- That container holds Authelia's storage key and can write its database: as sensitive
  as Authelia itself (accepted by lip, 2026-11-28).
- A new member can sign in this way only after both have run (up to two sync intervals,
  10 minutes by default).
- Authelia keeps one identifier per username. When a username is given to someone else,
  it moves to the new person's account (5.1).
- *(to prove: Chatto's mobile and desktop apps, which need the public address.)*

### 5.4 Access, roles, leaving
- Access: members of the group `konbi` (decided, 18.1).
- `lldap_admin` gets Chatto's admin role, given and taken by the service. Nothing else
  gives roles: mapping LLDAP groups at OIDC sign-in is not set up.
- Leaving the group or LLDAP: within one sync (5 minutes by default, 1 on dev) the service deactivates the
  account (admin `SetUserDeactivated`, which ends sessions within a minute) and drops
  its keys. Data stays. Coming back reactivates it. An unreadable or empty directory
  changes nothing.
- Deactivation is done by a Chatto-only account, `konbi-service`, made the first time it
  is needed. Chatto keeps admin permissions off until asked ("privileged mode", 15
  minutes); the service asks each time.

### 5.5 A room for every project (decision 91)
The account service keeps the room group **Projects** with one room per active project
(`chat-service/project_rooms.py`, each sync, after the accounts). Projects are read from
LLDAP (groups with `konbiproject`).

- A room is the team's only: `room.list` and `room.join` denied to everyone on the room,
  before anyone is added. Members follow the group: added, and removed when they leave it.
  Accounts not made from the directory (bots) are left alone.
- `room.create` is denied to everyone in the group and allowed to `admin` (the service
  account).
- Rooms are found by the group's LLDAP identifier, kept in `chat.json`: a new project under
  an old name starts empty.
- A project's rename or new reference renames the room; a name an administrator gives it
  stays until then. Names: 30 characters, unique (shortened, numbered).
- Archived or removed project: the room is archived. Back to active: unarchived. No projects
  at all in an answer of the directory changes nothing.
- `POST /project-messages` (port 8003, signed like `/provision`): the 10 newest messages of
  a project's room, read as a given team member, for the project's page in Projects.

## 6. How data moves

### 6.1 Requests
The plugin gives `@chatto/client` a `fetch` that goes through `api.proxy.fetch`.
The proxy adds the person's token. The library stores nothing in the browser
(memory only; the sandbox has no storage).

Proven (P1): the published library runs in the sandbox, unpatched on disk, with
these adaptations in the plugin. Each depends on library internals, so each is
checked at every upgrade. Asking upstream for supported interfaces is open question 8.

| Adaptation | Why | Where |
|---|---|---|
| `auth/csrf.js` replaced at build time | it reads `document.cookie`, which Bulwark's upload check refuses; cookie sign-in is unused | `scripts/build.mjs`, `src/stubs/csrf.js` |
| `localStorage` and `sessionStorage` kept in memory; `navigator.locks` removed | both fail in a frame with an opaque origin | `src/lib/browser-storage.js` |
| `window.fetch` wrapped for Chatto's address | the library takes no host `fetch` on this path | `src/lib/transport.js`, `session.js` |
| `setRealtimeSocketFactoryForTests` supplies the relay socket | the only way found to replace the socket | `src/lib/session.js` |
| Placeholder session; `/oauth/token` answered by the plugin | with a key it can't renew, the library stops for good when a token expires. A renewal is granted while the service still gives the person a ticket | `src/lib/transport.js` |
| The first read of who is signed in is retried | the library drops a read under way when the live snapshot arrives | `src/lib/session.js` |
| One line of the highlighter removed at build time | it assigns `innerHTML`, which Bulwark's upload check refuses; the plugin never calls it | `scripts/build.mjs` |

Packaging fails if the bundle holds anything Bulwark's upload refuses, or if the zip
passes its limit (`scripts/checks.mjs`).

### 6.2 Files, images, video
- Images and avatars: fetched through the proxy, shown as blob URLs, cached in
  memory, loaded only when visible (the rate limit is shared).
- Chat writes its files' addresses with its public name (`CHATTO_WEBSERVER_URL`);
  the proxy knows it by an internal one. The plugin asks every path below `/assets/`
  of the proxy's Chat, and nothing else of any other host (`src/lib/files.js`).
- Uploads: Chatto's chunked upload, with progress. A file is at most 25 MiB
  (`CHATTO_CORE_ASSETS_MAX_UPLOAD_SIZE`): the most the proxy passes back in one
  piece, so nothing needs streaming. A larger limit needs streamed downloads first.
- Video: the server makes an HLS version; `hls.js` (light build, no worker) plays it
  with a loader that fetches playlists and segments through the proxy. Without HLS,
  the file as sent is played. The browser must play H.264.
- Pictures and videos open large inside the app; PDFs in Bulwark's file preview;
  downloads go through Bulwark, which refuses pages, drawings (SVG) and programs.
  Opening an HTML file (section 13) isn't built.

### 6.3 Live updates
The plugin asks the service for a **ticket** (single use, short-lived, through the
proxy, key `chat/tickets`), then opens `wss://mail.<domain>/chat-relay?t=…` (Caddy
route to `chat-relay`). The relay checks the ticket, adds the person's token to the
first `RealtimeSubscribe` message, connects to Chatto without an `Origin` header and
passes frames both ways. It stores and logs no content.

Proven (P2): the sandboxed frame opens this WebSocket under `connect-src 'self'`, so
K1 isn't needed. After a token expired, the page reconnected, showed a message sent
during the gap, could still write, and did so again at the next expiry (tested with
2-minute tokens). The library reconnected in `live` mode.

A reconnect resumes from Chatto's cursor, and a message written during the gap arrives
(`tests/run_chat.sh`: the relay is stopped, the new connection's first message carries a
cursor, the first one's didn't). *(to prove: a gap longer than Chatto keeps the cursor
for.)*

### 6.4 Calls
Chatto's calls (feature record 016), in the webmail. The work is split so that a plugin
never touches the camera, the microphone or the connection:

| Who | Does |
|---|---|
| Plugin | Shows who is in a room's call, asks Chatto to join and leave, brings the call's token and end-to-end key |
| Webmail (K2) | Asks the person, holds the devices, connects to LiveKit with **Chatto's end-to-end encryption**, shows the call |
| Chatto | Decides who may join, speak, show their camera or share a screen; its tokens carry those rights |

Joining, in this order:
1. The plugin asks the webmail (`api.calls.prepare`, the room's name). The webmail's
   dialog names the room and the plugin, with the devices, a level meter and a camera
   preview. **Nothing is said to Chatto until the person presses Join**; saying no ends it.
2. Only then the plugin asks Chatto to join and for a token and key, and hands them
   over (`api.calls.connect`) with a ticket that works once, for a minute.
3. The webmail connects. The call server's address comes from the webmail's own setting
   (`CHAT_CALLS_URL`), never from a plugin.

One call at a time; joining another leaves the first, and the dialog says so. A call ends
when the person leaves, signs out or switches accounts, when the app lock takes over, when
the plugin is switched off, or when the page is reloaded or closed. When it ends in the
webmail the plugin tells Chatto (`onCallChange`); Chatto also hears it from LiveKit.
A permission taken away during a call reaches the call server within about 30 s
(Chatto's own check), and the webmail then stops sending what is no longer allowed. The
organisation's sign-out after a period without use isn't switched off for
calls.

Without `CHAT_CALLS_URL`, or in a webmail without K2, nothing offers a call.

Proven (P5, before K2): a Bulwark page with `livekit-client` 2.23.0 (the version Chatto
0.6.0 uses) and its encryption worker joined a call started in Chatto's web app; with a
wrong key, media arrived and neither side could decode it. M4's results: 15.5.

### 6.5 Message formatting
Messages are plain text; the plugin shows Chatto's Markdown subset (feature record
032) as React elements, using Chatto's own libraries: `markdown-it`, footnotes,
`lowlight`, the client library's emoji names, and Pele for diagrams.

- Nothing is built as an HTML string. Source HTML, images, horizontal rules and
  unknown constructs show as text. Links: web and mail addresses only, opened by
  Bulwark (`ui.openExternalUrl`), since the frame can't open windows.
- Diagrams: Pele draws `mermaid` blocks to SVG without a page, with Chatto's limits
  (4 a message, 10,000 characters, no author configuration). The SVG is shown as an
  image, which runs no script and loads nothing, so **no separate frame and no
  Mermaid library are needed**.
- A message standing for more than 8,192 table cells shows as typed.

Proven (P6): in the sandboxed frame, a message from bob showed alice bold text,
emoji, highlighted code, a drawn diagram and a working link, with an `<img>` tag
kept as text; unit tests run hostile messages through the renderer
(`test/markdown.test.js`).

Built in M2:

- Mentions of known names and timestamps in the reader's time; link previews under the
  message.
- Emphasis only at the edges of words (Chatto's rule, `src/lib/emphasis.js`); wide
  tables scroll inside their message; a sentence's colon stays outside a link.
- `svg` blocks as images, like diagrams, keeping Chatto's bounded set of shapes and
  its limits (4 a message, 100,000 characters, 1,000 elements, 32 deep); **still, not
  moving**. What it won't draw shows as source (`src/lib/svg.js`).
- `ansi` blocks as the screen a terminal ends on (80 × 100, `@xterm/headless`, 4 a
  message, 10,000 characters).
- **Links to places in Chat** (the server, a room, a person, a message, written with
  Chat's public address or from its root): a pill with the name when the app knows the
  place, opened inside the app; a message's link shows that message. The account
  service gives the public address (`/people`).

Not built from Chatto's record: the cards shown on pointing at a link; Source and
Picture tabs, copy buttons and line numbers on code blocks; moving drawings. Diagrams
are drawn on the plugin's main thread; move them to a worker if a large one stalls the
page *(to prove)*.

### 6.6 Push
Chat signs its pushes with its own key, and a service worker registration holds one
subscription for one key. Mail's key belongs to the push relay Bulwark uses (an
outside service by default), so it can't be shared. Chat therefore gets **its own
service worker** beside mail's: `chat-push-sw.js`, registered under `/chat-push/`,
a path with no pages. Chatto sends straight to the browser's push service.

Proven (P6), in Firefox on the dev stack: mail's registration refused a second key;
both subscriptions existed side by side; Chatto accepted Chat's; with every page
closed, a mention arrived as a notification of Chat's worker, and so did Chatto's
test push; mail's subscription was unchanged. Mail's side was a stand-in
subscription with a throwaway key: the outside mail relay wasn't contacted.

Built for the proof: the worker file (`konbi-bulwark`) and Chat's key in the stack.
For M6 (K3): a page of Bulwark's own registers and subscribes (a plugin frame can't),
saves the subscription again daily, removes it at sign-out; a click opens the
message; one setting beside mail's.

*(to prove: Chrome, Edge, Safari and iOS home-screen apps; Chatto's "dismiss"
pushes under browsers that expect every push to show something.)*

### 6.7 While the webmail is open
Chat runs a small part of itself on every page of the webmail (the plugin's background
frame), without the live connection:

| It does | How |
|---|---|
| Keeps you present | A heartbeat every 30 s. It never changes your choice (Online, Away, Do not disturb, Look offline), which is the server's and follows you between devices |
| Holds your status | In the account menu, the avatar at the foot of the app bar and at the end of a phone's header (K7): the four choices, your own line, "Set a status…" and "Clear status"; a dot on the avatar shows the choice |
| Counts on the app bar | Reads the notifications every 15 s: unread ones that ask for attention. Chat's own page sets the count at once when you read |
| Pops up what's new | Bulwark's notification (a toast, or the browser's if allowed): who did what and the room, never the message's text. Nothing for what was there already, for reactions, for what an open conversation read within 3 s, or during Do not disturb. At most 3 and a count |

So **you show as online whenever your webmail is open**, on any page; "Look offline"
hides it. Someone Chat refuses is never reported. After failures it asks less often (at
most every 5 minutes). A browser may slow the timers of a hidden tab: whether presence
then holds is still to check.

## 7. Where it shows up

| Surface | Used for |
|---|---|
| `app-page` (`fill`) "Chat" in the app bar, with an unread count | The app. Left menu like Drive: Notifications, Threads, room groups, rooms, direct messages |
| Clean addresses | `/apps/chat/r/<room>`, `…/t/<thread>`, `…/m/<message>`, `/apps/chat/dm/<person>`, `/apps/chat/search`, `/apps/chat/admin/…` |
| Notifications | Bulwark notifications while open (6.7); push when closed (M6) |
| Account menu (K7) | Your status, from any app; a dot on the avatar (7.1) |
| Call bar and call view (K2) | The webmail's own: a row above every app while in a call, the people and screens over the app when opened (7.1) |
| Settings | The webmail's Settings → Add-ons → Chat (`settings-section`), notifications, writing, time, voice and video (no profile or account tab since 0.5.2, asked by lip) (which opens the webmail's own device settings, as it holds the devices). Chat's links open that page (K8); its menu has no Settings row. Language comes with the three languages (M6); light or dark is the webmail's |
| Command palette | Open a room, start a direct message, search messages |

Phone layout is part of each milestone's "done when", finished in M6.

### 7.1 The screen (accepted by lip, 2026-11-28)
`/apps/chat/design` shows the accepted screen on made-up content; nothing is read or
sent (`src/ui/design/`). It has no entry in the app bar.

| Part | Design |
|---|---|
| Menu (256 px) | As Mail's: app name and New message, a jump field, Notifications, Threads, folding groups with bold headings for rooms and direct messages; the open row with a blue edge; unread rows bold with a count; Settings (and Administration for those who manage) as rows at the bottom. Your status is in the webmail's account menu, not here (since 0.5.1) |
| Room header (56 px) | Name and topic; Call, Search, Pinned, Members, More as the app's toolbar buttons |
| Running call | The app's information bar with Join |
| Conversation | Mail's avatar colours and initials, or the person's own picture; messages of one person grouped; day and "New" rules; mentions tinted; reactions as pills; attachments with Drive's file icons and Save to Drive; actions on pointing (tapping on a phone), never over the text: beside the bubble, above it when the line has no room, under it on a phone |
| Thread | A third column; takes the conversation's place below 1100 px |
| Message box | One bordered field: attach, share from Drive, emoji, mention, formatting, Send |
| Phone (below 760 px) | One column at a time: menu, conversation or thread |

Controls and icons come from the app's UI kit, colours only from the theme, so light
and dark follow the app. What the kit lacks is drawn by the plugin: menu rows,
reaction pills and the message box. Avatars come from the kit (K6, kit 4), with Mail's
initials and colours.

Version 0.2.0 (M2) is the conversation part of that screen on real data: the menu,
rooms to browse, join and leave, new direct messages, the timeline, threads, the message
box with files, and the picture viewer. M3 adds Notifications, Search and Threads in the
menu and Search, Pinned and Members in the room header.
Nothing is drawn that does nothing yet: Drive and formatting buttons come with their
milestones; Call appears only where calls are set up (M4).

| Screen (M3) | Design |
|---|---|
| Notifications | Takes the conversation's place: All / Unread and kind (kept in the address), rows under day headings as Drive's lists, the writer's face with the reason on it, unread bold, delete on each row, "Dismiss read", rules |
| New room (since 0.5.1) | For whoever may create one (konbi: everyone, set by the account service): "New room" in Browse rooms, + beside a room group's heading. A form in the conversation's place: name, description, group; the room is then joined and opened |
| Notification rules | As the app's settings: a place (everywhere, a group, a room, a direct message) and one choice per cause. Also from a room's menu, which opens them there (Settings → Add-ons → Chat) |
| Threads | Followed / Mine, All / Unread, order; the first message on one line, room and time; mark read and stop following on the row |
| Your status (since 0.5.1) | In the webmail's account menu, under the accounts: "Chat status", the four presence choices with their dots, a tick on the one chosen; then your line with its emoji ("Change status…") or "Set a status…", and "Clear status". The line is edited in a dialog of the webmail's: emoji, words, ready-made ones and a time to clear it |
| Search | A page: words, conversation, writer, dates, "With a file", best match or newest. Results as list rows; what is searched stays while you read one, and out of the address. On a phone the filters open on request. The room header's button searches that room |
| Beside a conversation | One column as the thread's, with its own address (on a phone in its place): pinned messages, members (Online, Bots, Offline, searchable), a profile, the room's notice, inviting |
| Room notice | A tinted band under the header until dismissed; all of it, and its editor, beside the room |
| Invitation | The invited room stands in the menu with an envelope; it opens on who invited you, how long it holds, Accept and Decline |
| Quick switcher | Ctrl/⌘ K: places open lately, rooms, direct messages, people, `#` for rooms, `?` for messages, and "Next unread" |
| Settings (since 0.5.1) | A page of the webmail's Settings, Add-ons → Chat: tabs, titled sections, a label with its control beside it, saved as chosen. No profile or account tab since 0.5.2. An old address under `/apps/chat/settings` offers "Open settings" |

| Screen (M4) | Design |
|---|---|
| Starting and joining | A Call button in the room header; a running call is the app's information bar under it ("Call in progress · names", Join; in it: Show, Leave). The room has a green call sign in the menu |
| Before joining | The webmail's dialog: camera preview, microphone and camera buttons, the three devices, a level meter, Cancel and Join |
| In a call, on every app | A 52 px row above the app, tinted green: room, how many, time, a lock; microphone, camera, screen (blue while sending), devices, show, a red Leave. The app starts below it |
| Call view | Over the app beside the app rail: tiles for screens, cameras, then initials; a blue ring on who speaks, a sign on muted ones and on poor connections; one tile large with the others in a strip. Opens by itself the first time there is something to see, folds away on Escape or on going elsewhere |
| Voice and video | A dialog of the webmail's: devices, level, camera test, "Join with the microphone off". Kept in this browser |
| Phone | The row keeps microphone, camera, show and Leave; screen sharing and devices are left out of it |

| Screen (M5) | Design |
|---|---|
| Administration | A row with a shield at the menu's foot (ticked while powers are on). A page with tabs: a band saying whether administrator powers are on, with the button to change it; the webmail's tabs for Rooms, Roles, Members, Moderation, Bots, Invites, Server, System, Events, Jobs (those one may use; they scroll on a narrow window); each list as Drive's lists, with a row of controls above it, menus per row, and badges. Rooms stand in their groups |
| Editing | Beside the list, in the column a thread uses (on a phone in its place), with its own tabs where there is more than one view: a form with Save; switches and choices as setting rows; people with search to add |
| Server and System | One page each, no side column: Server as the app's settings (titled sections, forms with their own Save, rows with a remove button); System a list of checks with a green or red sign, then counts and plain lists |
| Keys and secrets | A bordered box with the value, "Copy", and that it isn't shown again |

Keys, while Chat has the focus: Ctrl/⌘ K the switcher, Ctrl/⌘ / search in the open room,
Alt+Shift+↓ the next unread.

Counts: what asks for attention in the app's blue (Chatto uses orange), other unread
notifications in grey.

Checked in a browser: light, dark, a medium window and a phone
(`infra/stack/tests/e2e_chat_design.py`). Not shown yet: settings, search, member
and admin pages; French and German; keyboard and screen reader use.

## 8. Features by milestone

Behaviour follows Chatto's feature records (`docs/fdr`, numbers in section 9).

- **M2 Conversations:** room list and groups; join, leave; timeline with jump to
  present and last room remembered; composer (Markdown subset, mentions,
  timestamps, emoji, drafts, retries); replies, threads, echo to the room; edit and
  delete; reactions; typing; direct messages and notes to self; attachments (up to
  10, drag, paste, picker, descriptions, viewer, video); link previews; slow mode
  respected. Formatting as in 6.5.
- **M3 Daily use:** notifications list and policies, unread marks; presence and
  status; My threads; search (page, filters, jump to message); quick switcher;
  member directory and profiles; pinned messages; room notices; room invitations;
  the personal settings pages (voice with M4, language with M6).
- **M4 Calls:** voice, camera, screen sharing, device choice and test,
  participants, connection quality, call permissions.
- **M5 Management:** rooms and groups (create, order, archive, delete, members);
  roles, permissions and the permission inspector; privileged mode; members and
  moderation; bots, keys and webhooks; invite codes; server branding and security;
  neighbors; dashboard, event log, jobs, system pages.
- **M6 Finish:** push with the tab closed; phone layout; keyboard help; release
  highlights; experimental options; MCP and badges settings; accessibility and the
  three languages.

## 9. Parity table

Where: **P** plugin, **S** stack or service, **B** Bulwark change, **C** stays
Chatto's own (not rebuilt, see open question 2).

| FDR | Feature | Where | M |
|---|---|---|---|
| 001 | Roles and permissions | P | M5 |
| 002 | Replies and threads | P | M2 |
| 003 | Thread reply echo | P | M2 |
| 004 | Edit and delete | P | M2 |
| 005 | Reactions | P | M2 |
| 006 | Mentions | P | M2 |
| 007 | Direct messages | P | M2 |
| 008 | Attachments and video | P, S | M2 |
| 009 | Link previews | P | M2 |
| 010 | Typing indicators | P | M2 |
| 011 | Presence | P | M3 |
| 012 | Notifications | P | M3 |
| 013 | Web push | B | M6 |
| 014 | Jump to present | P | M2 |
| 015 | Quick switcher | P | M3 |
| 016 | Voice calls | B, P, S | M4 |
| 017 | Room groups and sidebar | P | M2, M5 |
| 018 | Account lifecycle | S, P | M1, M5 |
| 019 | Room lifecycle | P | M2, M5 |
| 020 | Branding and configuration | P | M5 |
| 021 | Admin dashboard | P | M5 |
| 022 | User profile | P | M3 |
| 023 | Sign-in and sessions | S (its sign-in pages: C) | M1 |
| 024 | Permission inspector | P | M5 |
| 025 | Member directory | P | M3 |
| 026 | Last room memory | P | M2 |
| 027 | Installable app, service worker | C | - |
| 028 | Operator API | S | M1 |
| 029 | Public badges (Shields) | P, S | M6 |
| 030 | Timestamps in messages | P | M2 |
| 031 | Client and server compatibility | P (version check only) | M1 |
| 032 | Message formatting | P | M2 |
| 033 | Search | P, S | M3 |
| 034 | Desktop app | C | - |
| 035 | Slow mode | P | M2, M5 |
| 036 | Invite codes | P | M5 |
| 037 | Pinned messages | P | M3 |
| 038 | Bots | P | M5 |
| 039 | Message access and interactions | P | M5 |
| 040 | Backup and restore | S | M1 |
| 041 | Transactional email | S (off unless needed) | M6 |
| 042 | Neighbors | P | M5 |
| 043 | MCP | S, P | M6 |
| 044 | My threads | P | M3 |
| 045 | Realtime events | S, P | M1 |
| 046 | Privileged mode | P | M5 |
| 047 | First-run setup | C (skipped) | - |
| 048 | Mobile app | C | - |
| 049 | Server switcher (several servers) | C (one server) | - |
| 050 | Roles from provider groups | S | M1 |
| 051 | Room invitations | P | M3 |
| 052 | Send retries | P | M2 |
| 053 | History import and export | C (command line) | - |
| 054 | Room notices | P | M3 |
| 055 | Keyboard help | P | M6 |
| 056 | Background jobs | P | M5 |
| 057 | Search during rebuild | planned upstream: follow | - |
| 058 | AT Protocol sign-in | C (accounts come from LLDAP) | - |
| 059 | Experimental options | P | M6 |
| 060 | Release highlights | P | M6 |

## 10. Changes to konbi-bulwark

| # | Change | Needed |
|---|---|---|
| K1 | Host WebSocket for a plugin (`api.realtime`, declared in the manifest) | only if 6.3 can't be proven |
| K2 | Call panel: LiveKit client, encryption worker, devices, screen sharing, a bar that stays across apps; plugin permission `ui:calls` (high risk), `api.calls` (state, prepare, connect, leave, show, settings) and the hook `onCallChange`; camera, microphone and screen allowed for the mail origin; call host allowed in the page's `connect-src` | done, konbi17 |
| K3 | Push for Chat (6.6): Chat's service worker, and a page of Bulwark's own that subscribes, renews and removes it | yes, M6 |
| K4 | Larger plugin size limit | not needed (15.1) |
| K5 | Whatever proofs show to be missing (clipboard images, downloads, shortcuts) | as found |
| K6 | Avatar in the plugin UI kit (initials, colour, photo, status dot) | done, kit 4 (konbi16) |
| K7 | A plugin's entries in the account menu: `api.ui.setAccountMenu` (permission `ui:app-page`; title, presence dot, up to 10 entries drawn by the webmail) and the hook `onAccountMenu({ id })` | done, konbi18 |
| K8 | A plugin's way to its own page in Settings: `api.ui.openSettings()` (permission `ui:settings-section`); only its own page, no path | done, konbi18 |

Bulwark's **privileged plugin mode is not used**: it would give the plugin the
whole webmail.

## 11. Configuration

Admin (plugin settings): Chatto address (`http://chatto:4000`), public address
(`https://chat.<domain>`), service address (`http://chat-service:8005`). Version 0.3.0
has no admin settings page: it uses the internal addresses, and the account service tells it
the public one (`CHAT_PUBLIC_URL`). Bulwark: both in `PLUGIN_PROXY_PRIVATE_ORIGINS`;
`chat/api` and `chat/tickets` in `PLUGIN_PROVISION`. Manifest credentials, per person:
`api`, `tickets`. Permissions: `http:proxy`, `ui:app-page`, `ui:download-file`,
`ui:notifications`, `ui:settings-section`; `ui:calls` as an optional one, so the plugin
also installs on a webmail without calls.
Calls: `CHAT_CALLS_URL=wss://calls.<domain>[:port]` on Bulwark (empty: none).
Chatto: video processing on, one at a time; files at most 25 MiB (6.2).

## 12. Behaviour and errors

- Live connection lost: a visible state, reconnect with the resume cursor, then a
  fresh snapshot if it expired; no message shown as sent before the server has it.
- Chatto or the service unreachable: a clear message and Retry.
- No access: "Chat isn't available for your account."
- Many people writing to one room at once: Chatto may answer `aborted`; the plugin
  sends again with the same idempotency key, so nothing appears twice.
- Many people connecting at once (after a restart): Chatto catches up 8 at a time and
  asks the others to retry after a second; the library does, with a new ticket each
  time *(to prove through the plugin)*.
- Server version other than the one the plugin was built for: a notice to the
  admin; newer features are hidden, not broken.
- Deleting asks first.

## 13. Security

- Tokens stay on the server side (proxy, service, relay).
- Relay tickets are single use and expire quickly; the relay accepts nothing else.
- The operator socket gives full control of accounts: shared with the service only.
- No `innerHTML`; message content is never executed (6.5); HTML attachments open only
  after the person agrees, without permissions.
- Push messages pass through the browser maker's push service, encrypted for the
  browser.
- Message content is never logged by konbi's parts.
- The search index holds message text unencrypted (4): whoever can read the server's
  disks can read it.
- Calls stay end-to-end encrypted. The key passes through the plugin to the webmail and
  is kept in memory for the call only.
- A plugin can't use the camera or microphone: only the webmail's own pages may, and a
  call starts only after the person answers the webmail's dialog. A plugin with
  `ui:calls` can ask (at most 6 times a minute), end its own call and open the settings;
  it can't choose the call server.

## 14. Code and upgrades

- `src/lib`: library adapter, relay socket, files, video. `src/ui/<area>`: one
  folder per section of section 8. Plain helpers unit-tested.
- Code translated from Chatto's frontend (Apache-2.0) keeps its notices in
  `NOTICE`. The plugin is AGPL-3.0-only.
- Server, `@chatto/client` and plugin move together. Proposed pace (open question
  4): one upgrade a month, security fixes at once.
- Each upgrade: compare `docs/fdr` and `proto` between the two tags, add every new
  feature to section 9 with a ticket, run the parity tests, then upgrade.

## 15. Milestones

| M | Content | Done when |
|---|---|---|
| M0 Proofs | P1 library in a plugin; P2 live updates; P3 silent accounts and tokens, offboarding; P4 Authelia link; P5 an encrypted call from a Bulwark page; P6 bundle size, Markdown rendering | each is shown working on the dev stack or has a stated replacement; lip says go or no-go |
| M1 Base | stack services, service, relay, backup and restore, plugin shell, CI | alice and bob see the empty app with their rooms; a restore works |
| M2 Conversations | section 8 | they hold a day's conversation without Chatto's client |
| M3 Daily use | section 8 | nothing daily needs Chatto's client |
| M4 Calls | K2 | a call with camera and screen between Bulwark and Chatto's client |
| M5 Management | section 8 | an admin never needs Chatto's admin pages |
| M6 Finish, 1.0 | section 8, K3 | every row of section 9 marked P or B is tested |

No dates: M0 gives the first basis for an estimate.

### 15.1 M0 results so far (2026-11-28)

On 2026-11-28 lip compared this with showing Chatto's own interface inside Bulwark
and chose to continue with the rebuilt plugin. The same day, after accepting the
screen's design, lip decided **go**: Chat for everyone in `konbi`, and
`chat-subjects` reading Authelia's database is accepted.

| Proof | Result | Still open |
|---|---|---|
| P1 library in a plugin | passes (6.1) | - |
| P2 live updates | passes, including reconnect after expiry (6.3) | resume cursor: shown in M1 |
| P3 accounts, tokens, offboarding | accounts made in advance, sign-in, renewal, one-time tickets, deactivation and return, recovery from a changed password | password routes refused: M1 (5.2) |
| P4 Authelia link | passes in Chatto's web app, inside the dev network (5.3) | mobile and desktop apps: need the public address |
| P5 encrypted call | passes (6.4): call page on `konbi-bulwark` branch `konbi/chat-call-proof`, LiveKit 1.13.11 in the stack | public network paths, other browsers, real devices: M4 |
| P6 size, Markdown, push, memory | passes: sizes and memory below; formatting in the sandbox, diagrams as images (6.5); Chat push beside mail's, in Firefox (6.6) | push in other browsers and on phones (M6) |
| Design (added by lip) | **accepted by lip**: the screen built on made-up content (7.1), checked in light, dark, medium and phone layouts | the screens not drawn yet (7.1) |

**Size** against Bulwark's limit of 5 MB zipped (`scripts/size.mjs`; "all libraries" is
every part of `@chatto/client`, every highlighted language and the video player,
without the screens still to write):

| Build | Code | Zipped |
|---|---|---|
| Proof plugin with formatting (without the design screen) | 3.2 MB | 0.70 MB |
| The same, minified | 1.8 MB | 0.52 MB |
| All libraries | 6.0 MB | 1.31 MB |
| All libraries, minified | 3.3 MB | 0.96 MB |

For comparison, Drive's own code is 0.2 MB (0.06 MB zipped). No larger limit is
needed (K4). Calls add nothing to the plugin: their library is in Bulwark.

**Memory** on the dev server, peak per service in MB. Load: a throwaway Chat
(`infra/stack/tests/run_chat_load.sh`) with 50 people connected through the relay and
5,000 messages in one room. Call: two people, camera and screen, on the dev stack.

| Service | Idle | 50 connected | 5,000 messages | Two minutes later | In a call |
|---|---|---|---|---|---|
| Chatto | 39 | 67 | 77 | 77 | 67 |
| NATS | 15 | 28 | 69 | 93 | 36 |
| Relay | 17 | 31 | 33 | 34 | 23 |
| LiveKit | - | - | - | - | 112 |

The 5,000 messages took 37 seconds (135 a second) and reached all 50 connections,
which stayed open; 885 sends collided and were sent again. All 50 connections had
their state about 2 seconds after opening at once, about 40 of them after being asked
to retry. The messages took 7 MB on disk. Not measured: video processing, search,
attachments, larger calls, days of use.

Checks: unit tests (`npm test`, 41), `infra/stack/tests/e2e_chat_proof.py` in a
browser (17 checks, alice and bob; 8 more with the expiry steps),
`tests/run_chat_push_proof.sh` for push (9 checks), `tests/e2e_chat_design.py` for
the screen (19 checks), `infra/stack/tests/check_chat_accounts.py`
for the account service (17 checks), `tests/run_chat_call_proof.sh` for the call
(17 checks), `tests/run_chat_signin_proof.sh` for Authelia sign-in (8 checks) and
`tests/test_chat.py` (4 unit tests).

The weaknesses M0 left (one lock for everybody; the service living in `sftpgo-hooks`,
which holds admin access to several apps) are gone with `chat-service`: one lock per
person, a container of its own.

### 15.2 M1 results (2026-11-28)

| Part | Result |
|---|---|
| Stack | Chat's services in `compose.yaml` and `up.sh`, each with a memory limit |
| Account service | `stack/chat-service`: accounts, tokens, tickets, leaving, coming back, a reused username |
| Plugin shell | 0.1.0, "Chat" in the app bar (7.1); version notice for admins |
| Done when | alice and bob see their rooms and their direct message in the app; the restore works (4) |
| Not done | `chat.<domain>` public (open question 7); unread count on the app bar's icon, settings page, French and German (M2, M3) |

Memory with the app in use on the dev server, in MB: Chatto 72, LiveKit (idle) 89, NATS
37, account service 22, relay 19, identifiers 1.

Checks: `npm test` (50, also in CI) and, in `infra/stack/tests`: `test_chat.py` (16,
service), `test_chat_relay.py` (2), `check_chat_accounts.py` (accounts and password
routes on the running stack), `run_chat.sh` (28, the app in a browser),
`e2e_chat_design.py` (19), `e2e_chat_proof.py` (17), `run_chat_signin_proof.sh` (8),
`run_chat_restore.sh` (backup and restore). The call and push proofs need
`compose.chat-proof.yaml` and weren't run again.

### 15.3 M2 results (2026-11-28)

| Part | Result |
|---|---|
| Rooms and timeline | Menu, browse, join, leave, direct messages, notes to self, live timeline, unread, older messages, jump to present, last room |
| Writing | Drafts, retries, suggestions, emoji, times, replies, threads, echo, edit, delete, reactions, typing, slow mode |
| Files | Up to 10 a message (25 MiB each), viewer, PDF preview, downloads, video, link previews |
| Formatting | 6.5 |
| Beside Chatto's client | Text, formatting, a file and a link to a room cross both ways |
| Done when | **not yet**: a day of conversation without Chatto's client |

Not built: opening HTML attachments (13; Bulwark refuses to download pages, drawings and
programs from a plugin), what 6.5 lists, French and German, unread count on the app bar's
icon. Not checked beside Chatto's client: threads, reactions, editing, video. Screen
reader use isn't checked.

Fixed on the way: a room's rules (slow mode, threads, join and leave lines) were read
from a list that doesn't carry them.

Checks: `npm test` (113) and, in `infra/stack/tests`, browser checks run by
`run_chat_talk.sh`: conversations, `e2e_chat_threads`, `e2e_chat_rooms`,
`e2e_chat_files`, `e2e_chat_format`, `e2e_chat_interop`; with `run_chat.sh`,
`e2e_chat_design.py` and `test_chat.py` (17).

### 15.4 M3 results (2026-11-28)

| Part | Result |
|---|---|
| Notifications, rules, app bar count, pop-ups | built (6.7, 7.1) |
| Presence and custom status | built; others' statuses show on messages, in the menu and in a direct message's header |
| My threads | built, with search among them |
| Search, quick switcher, next unread | built; search switched on in the stack (4) |
| Members and profiles, pins, room notices, invitations | built |
| Personal settings | built: notification rules (profile, picture and account were taken out in 0.5.2), writing (what sends), time zone, format and sharing. Own pictures now show beside names |

Not built, in settings: Chatto's visual editor (messages are written as Markdown);
deleting one's account (it would be made again while the person has Chat: a decision for
lip); adding an e-mail address (accounts come from the directory, and nothing sends
mail); notification sounds; linking other sign-ins. Dates typed in search are read in
the device's time zone.

Not built otherwise: a count on a menu row doesn't open the notification it counts (the row opens
the room); Chat has no sound of its own; a notice's editor offers no suggestions for
@names; verified identities and a member's roles on the profile; actions on a member
(management, M5); sent invitations can't be listed or withdrawn (Chatto offers no
withdrawal). Keys reach Chat only while it has the focus: Bulwark keeps Ctrl K for
itself elsewhere, and a plugin may not claim it. Not checked: the browser's own
notification and a press on it; presence from a hidden tab; large rooms (a group shows
200 members before "Show all"); any of this beside Chatto's client. Known in Bulwark: a
plugin screen's less common icons appear a few seconds late after the page loads.

Fixed on the way: messages written quickly one after another could arrive out of order;
a message opened by a link could be pushed half out of view by the "New" rule.

Checks: `npm test` (177) and, with `run_chat_talk.sh`, `e2e_chat_daily`,
`e2e_chat_people`, `e2e_chat_find` and `e2e_chat_settings` (two people, a phone,
dark).

### 15.5 M4 results (2026-11-28)

| Part | Result |
|---|---|
| Starting, joining, leaving | built (6.4); who is in a call under the room's header and in the menu |
| Call bar across apps, call view | built in konbi-bulwark (K2, 7.1) |
| Devices and test, mute, camera, screen sharing | built |
| Connection quality | a sign on a tile and in the bar when it is poor or lost |
| End-to-end encryption | the call server reports every track sent by both sides as encrypted, and Chatto's app played what the webmail sent |
| Permissions | without camera or screen: those buttons are off and nothing of them is sent; without joining: the call shows, with no Join |
| Done when | a call with sound, camera and screen between the webmail and Chatto's web app: **shown inside the Docker network only**, in headless Chromium with its fake devices |
| Public ports and TURN | open on the dev server since 2026-11-28 (4). By the public name and address, from the server itself: sound and picture over UDP 7882, over TCP 7881 only and through TURN only |

Of upstream's call features (016) not built (#34): volume per person and muting someone for
oneself only; a recorded microphone test (there is a level meter), voice boosting and a
noise gate; full screen and picture-in-picture; following the active speaker with the
large tile; controls in the system's media panel; join and leave sounds; a call sign
beside writers' names and Join on the timeline's "started a call" line.

Limits: a reload or closed tab drops the call; the app lock and signing out end it; the
organisation's idle sign-out may end a call someone only listens to.

*(to prove)*: a call from another network (so a firewall in front of the server, and
TURN from behind a real one); real devices, other browsers and phones; more
than two people; being removed from the room during a call; a call across an expired
Chat token; the desktop app's window-controls row and the Pro interface's panes beside the
bar and the call view.

Checks: `npm test` (192), `infra/stack/tests/run_chat_calls.sh` (two people, dark
and a phone; also that nothing offers a call without `CHAT_CALLS_URL`) and
`infra/stack/tests/run_calls_public.sh` (the public side, and what TURN refuses). In
konbi-bulwark: the tests in `lib/calls`, `components/calls` and
`lib/__tests__/plugin-host-calls.test.ts`.

### 15.6 M5 results (2026-11-28)

Rooms and groups (2026-11-28, `/apps/chat/admin/rooms`):

| Part | Result |
|---|---|
| Groups | create, rename, order, delete when empty |
| Rooms | create, move between groups, order, name, description, "Everyone is in it", threads, slow mode (also in threads), join and leave rows, archive, restore; add and remove members; also from a room's menu |
| Sidebar links | create, edit, order, delete; shown in everyone's menu |
| Deleting a room | **not possible**: Chatto 0.6.0 offers no call for it, only archiving |
| Powers | off until turned on, after a question, for 15 minutes; also reach the live connection |

Who gets the list: those with the server-wide right to manage rooms. A manager of only
one room reaches that room's settings from its menu; managers of only one group get no
group tools.

Roles, members and moderation (2026-11-28; `/apps/chat/admin/roles`, `…/members`,
`…/moderation`):

| Part | Result |
|---|---|
| Roles | create, name, description, mentionable, "only with administrator powers", order among own roles, delete; members given and taken |
| Permission matrix | shown **one place at a time** (server, direct messages, group, room), each Not set, Allow or Deny, saved as chosen; for roles and for one person. Owners' are fixed |
| Inspector | "Why": every permission across the server or in a room, allowed, denied or not given, who decided, and every rule looked at |
| Members | search, oldest first, 50 at a time; roles, e-mail, deactivate and reactivate, own permissions |
| Moderation | remove from a room with a reason: may rejoin, a day, a week, 30 days, until lifted; list and lift. A room's moderator reaches it from a profile there |
| Who gets which tab | Rooms: manage all rooms; Roles: manage or give roles; Members: see the member list; Moderation: remove members server-wide |

Bots, invites and the server (2026-11-28; `…/bots`, `…/invites`, `…/server`,
`…/system`, `…/events`, `…/jobs`):

| Part | Result |
|---|---|
| Bots | create, rename, new owner, delete; API keys and incoming webhooks made and revoked; outgoing webhooks added, switched, removed, with their last failures; permissions. A bot is added to a room in the room's settings |
| Secrets | a key, webhook address or signing secret is shown once, in the panel that made it, and kept nowhere |
| Invite codes | create with a note, copy, revoke; state, maker and expiry. Signing up by e-mail is off in this stack (accounts come from the directory), which the page says |
| Server | name, description, message of the day, welcome message, who may sign up; logo and banner; blocked usernames; neighbours (add, remove); connected apps (ask, trusted, blocked) |
| System (dashboard) | checks (message store, data views, background work, file removal, limits, call server), counts and limits, workers, views, streams; read when opened and on request |
| Event log | newest first, 50 more at a time; by kind and by person; one entry with its content |
| Jobs | all, failed or queued, read again every 5 seconds; one job; retry and delete a failed one |
| Who gets which tab | Bots: create or manage bots; Invites: invite or manage invites; Server: manage the server (neighbours alone: that part); System: owners; Events: see the audit log; Jobs: manage the server |

Not offered, though Chatto's admin pages have it: changing a password (`chat-service`
sets them), deleting an account (18: not decided), changing a username (the
directory's), changing another person's name, picture or bio, and deleting a room
(Chatto has no call for it). The role Admin follows the directory group `lldap_admin`:
changed here, it stays until the person's membership of that group changes. The account
`konbi service` (the stack's own: deactivating it would stop leavers being deactivated)
is read-only in the app; Chatto's own admin pages don't protect it.

Checks: `npm test` (235) and `infra/stack/tests/run_chat_talk.sh e2e_chat_admin`,
`e2e_chat_roles`, `e2e_chat_server`.

Done when ("an admin never needs Chatto's admin pages"): built, apart from what is not
offered above; an administrator's own use of it is still to come.

*(to prove)*: powers running out on screen after 15 minutes; many rooms, roles, members
and bots (a room's and a role's first 50 members are listed; 100 suspensions, bots, codes
and apps); a moderator of one room only; suspensions "until lifted" in a browser; a
failed job (retry, delete) and more than one page of jobs; a webhook's failures; a new
owner for a bot; the copy buttons; the banner; changing who may sign up; a connected app;
a neighbour that is a real server; French and German.

## 16. Testing

Unit tests (vitest) in the repo, run by CI on each push; service and relay tests
in `infra/stack/tests`. On the dev server only quick, targeted browser checks with
alice and bob; no testing server (konbi/infra#22, closed). Interoperability: each
conversation feature is also checked against Chatto's own client.

## 17. Risks

| Risk | Answer |
|---|---|
| Size: about 63,000 lines of screens to rebuild | milestones usable one after the other; go / no-go after M0 |
| Upstream moves fast | pinned versions, upgrade routine (14) |
| A proof fails | each has a fallback or stops the project early |
| Calls open new public ports | only in M4, after lip agrees (open question 5) |
| One more store of private data | encrypted backups with keys (4) |

**Not in 1.0** (after parity): sharing Drive files in chat, a room per project,
tasks and events from a message, AI summaries of a thread.

## 18. Open questions

1. **Who gets Chat**: everyone in `konbi` (decided 2026-11-28).
2. **Not rebuilt** (marked C in section 9): Chatto's desktop and mobile apps and
   installable web app, several servers at once, its sign-in and setup pages,
   AT Protocol sign-in, history import and export. Agreed? (#25)
3. **Calls inside Bulwark** (K2): built that way in M4; lip to confirm (#26).
4. **Upgrade pace**: monthly (proposed) or every release? (#27)
5. **Public ports** 7881/TCP, 7882/UDP, 3478/UDP on the server for calls: yes (decided
   2026-11-28). TURN over TLS, for networks that allow only 443, is not set up.
6. **Name** in the app bar: "Chat"? (#29)
7. **Public address** `chat.<domain>`, for Chatto's own web, mobile and desktop apps? (#31)
8. **Ask upstream** (Chatto) for supported interfaces in place of the adaptations in
   6.1? It opens an issue in their name for konbi: lip's decision.
