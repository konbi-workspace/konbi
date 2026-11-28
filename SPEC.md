# bulwark-chatto: specification

Draft, 2026-11-28. A **Chat** app inside Bulwark with every feature of
[Chatto](https://chatto.run), in konbi's design. Chatto 0.6.0 stays the server;
its screens are rebuilt as a Bulwark plugin.

Written from reading the source of Chatto `v0.6.0` and of `konbi-bulwark`.
Milestone M0, which ends with a go / no-go, is **under way**: proofs P1 to P5 have
been run on the dev stack, and P6 only in part (section 15.1). Statements marked
*(to prove)* are still open.

## 1. Goal and rules

Team chat (rooms, threads, direct messages, files, search, calls, bots,
moderation) next to Mail, Drive, Tasks and the other apps.

- **Full parity** with Chatto's web client. A feature is dropped only if section 9
  says so and lip has agreed (open question 2).
- **konbi's design**: Bulwark's UI kit and layouts, like Drive and Tasks. Chatto's
  interface is not framed or linked to (decision 4).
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
| Plugin size limit 5 MB; proxy: 25 MB buffered, 100 MB upload, shared rate limit | Section 6; limit may need raising (K4) |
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

sftpgo-hooks / chat_connect.py (port 8005): accounts, tokens, tickets, offboarding
   ├─ operator socket ─► chatto      └─ LLDAP
chatto ─► nats (JetStream data)      chatto ◄─ webhooks ─ livekit
```

| Part | Repo | New or changed |
|---|---|---|
| Plugin `chat` | `bulwark-chatto` | new |
| Account and token service | `infra`, `stack/sftpgo-hooks/chat_connect.py` | new |
| Authelia identifiers (5.3) | `infra`, `stack/chat/subjects.sh`; Authelia client | new |
| Realtime relay | `infra`, `stack/chat-relay` | new |
| Chatto, NATS, LiveKit | `infra`, `stack/compose.yaml`, Caddy | new services, published images |
| Calls, push, host API | `konbi-bulwark` | changes K1 to K5 (section 10) |

Chatto itself is **not forked**.

## 4. Deployment

- Images, each pinned to an exact version: `ghcr.io/chattocorp/chatto:0.6.0`, NATS
  and LiveKit (versions chosen in M1; upstream's example uses `latest`).
- Hosts: `chat.<domain>` (Chatto: API, files, and its own web and mobile clients),
  `calls.<domain>` (LiveKit signalling, port 7880). `*.dev.konbi.cc` already resolves.
- Public ports for calls (M4): 7881/TCP, 7882/UDP, 3478/UDP.
- Settings: external NATS with a token; `CHATTO_CORE_SKIP_SETUP_WIZARD=true`;
  `CHATTO_AUTH_DIRECT_REGISTRATION=false`; `CHATTO_AUTH_DIRECT_LOGIN=true` (used by
  the service only, 5.2); `CHATTO_OPERATOR_API_ENABLED=true`;
  `CHATTO_WEBSERVER_TRUSTED_PROXIES` (Caddy); search
  (`CHATTO_SEARCH_ENABLED`, `CHATTO_SEARCH_PROVIDER_ENABLED`); media processing
  (`CHATTO_VIDEO_ENABLED`, `CHATTO_ASSET_PROCESSING_ENABLED`); push (M6,
  `CHATTO_PUSH_*`).
- Attachments in NATS to start with; S3 later if needed.
- Secrets generated like the rest of the stack, never in Git.
- Backups: `chatto backup --encrypt --include-keys`, plus `.env` and the LiveKit
  configuration, kept off the server. Without the keys, messages can't be read.
  A restore is tried once in M1.
- Memory use is not measured; M1 records it on the dev server, and CPU use of
  video processing.

## 5. Accounts and access

### 5.1 Accounts
LLDAP stays the only place people are managed (decision 5). The service creates a
Chatto account for each person with access **in advance** (operator `CreateUser`:
login = uid, display name, verified email, random password), so colleagues are
listed before they first open Chat. Passwords are kept in `STATE_DIR/chatto.json`
(0600), as for Vikunja.

### 5.2 Tokens
The service signs in as the person (`POST /auth/login`, internal), keeps the
refresh token and renews with it. A password is set **once**: changing it ends the
person's sessions. Bulwark gets access tokens through `provision.py`
(`chat/api`); the plugin never sees them.

Caddy refuses `/auth/login`, `/auth/register`, `/auth/forgot-password` and
`/auth/reset-password` from outside. Self-service password change is not offered.
*(to prove: no other public route accepts a password.)*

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
  as Authelia itself.
- A new member can sign in this way only after both have run (up to two sync intervals,
  10 minutes by default).
- Accounts and identifiers follow the username: a username given to another person
  would open the earlier account.
- *(to prove: Chatto's mobile and desktop apps, which need the public address.)*

### 5.4 Access, roles, leaving
- Access: members of the group chosen in open question 1 (proposed: `konbi`).
- `lldap_admin` gets Chatto's admin role; LLDAP groups are also mapped for OIDC
  sign-in (`group_roles`).
- Leaving the group or LLDAP: the service deactivates the account (admin
  `SetUserDeactivated`, which ends sessions within a minute) and drops its keys.
  Data stays. Coming back reactivates it.
- Deactivation needs a service account with admin permissions, which Chatto may
  keep off until activated for 15 minutes ("privileged mode"). *(to prove.)*

## 6. How data moves

### 6.1 Requests
The plugin gives `@chatto/client` a `fetch` that goes through `api.proxy.fetch`.
The proxy adds the person's token. The library stores nothing in the browser
(memory only; the sandbox has no storage).

Proven (P1): the published library runs in the sandbox, unpatched on disk, with
these adaptations in the plugin. Each depends on library internals, so each is
checked at every upgrade; ask upstream for supported interfaces before M2.

| Adaptation | Why | Where |
|---|---|---|
| `auth/csrf.js` replaced at build time | it reads `document.cookie`, which Bulwark's upload check refuses; cookie sign-in is unused | `scripts/build.mjs`, `src/stubs/csrf.js` |
| `localStorage` and `sessionStorage` kept in memory; `navigator.locks` removed | both fail in a frame with an opaque origin | `src/lib/browser-storage.js` |
| `window.fetch` wrapped for Chatto's address | the library takes no host `fetch` on this path | `src/lib/transport.js`, `session.js` |
| `setRealtimeSocketFactoryForTests` supplies the relay socket | the only way found to replace the socket | `src/lib/session.js` |
| Placeholder session; `/oauth/token` answered by the plugin | with a key it can't renew, the library stops for good when a token expires. A renewal is granted while the service still gives the person a ticket | `src/lib/transport.js` |
| The first read of who is signed in is retried | the library drops a read under way when the live snapshot arrives | `src/lib/session.js` |

### 6.2 Files, images, video
- Images and avatars: fetched through the proxy, shown as blob URLs, cached in
  memory, loaded only when visible (the rate limit is shared).
- Uploads: Chatto's chunked upload, with progress.
- Video: HLS player with a loader that fetches playlists and segments through the
  proxy.
- Large downloads: streamed (`responseType: "stream"`).

### 6.3 Live updates
The plugin asks the service for a **ticket** (single use, short-lived, through the
proxy, key `chat/service`), then opens `wss://mail.<domain>/chat-relay?t=…` (Caddy
route to `chat-relay`). The relay checks the ticket, adds the person's token to the
first `RealtimeSubscribe` message, connects to Chatto without an `Origin` header and
passes frames both ways. It stores and logs no content.

Proven (P2): the sandboxed frame opens this WebSocket under `connect-src 'self'`, so
K1 isn't needed. After a token expired, the page reconnected, showed a message sent
during the gap, could still write, and did so again at the next expiry (tested with
2-minute tokens). The library reconnected in `live` mode.

*(to prove: reconnects use Chatto's resume cursor, or recover a gap of any length
another way.)*

### 6.4 Calls
The plugin shows rooms' calls and asks Bulwark to join one. Bulwark's call panel
(K2) gets the call token and key through the same service path, connects to
LiveKit and **keeps Chatto's end-to-end encryption**, so people on Chatto's own
clients can join the same call.

Proven (P5): a Bulwark page with `livekit-client` 2.23.0 (the version Chatto 0.6.0
uses) and its encryption worker joined a call started in Chatto's web app. Each side
decoded the other's sound and camera, Chatto's app also the shared screen; with a wrong
key, media arrived and neither side could decode it. Bulwark needed only
`CHAT_CALLS_URL`: the call server in `connect-src`, camera and microphone allowed for
its own pages (all of them, never a plugin frame).

Tested in headless Chromium with its fake devices, inside the Docker network.
*(to prove: through public ports and TURN, in other browsers and on phones, with real
devices.)* Not built yet: the panel itself, and the host call that hands it the token
and key (the test typed them in).

## 7. Where it shows up

| Surface | Used for |
|---|---|
| `app-page` (`fill`) "Chat" in the app bar, with an unread count | The app. Left menu like Drive: Notifications, Threads, room groups, rooms, direct messages |
| Clean addresses | `/apps/chat/r/<room>`, `…/t/<thread>`, `…/m/<message>`, `/apps/chat/dm/<person>`, `/apps/chat/search`, `/apps/chat/settings/…`, `/apps/chat/admin/…` |
| Notifications | Bulwark notifications while open; push when closed (M6) |
| Call panel (K2) | Stays visible while moving between apps |
| Settings section | Per person: notifications, composer, voice, time, language |
| Command palette | Open a room, start a direct message, search messages |

Phone layout is part of each milestone's "done when", finished in M6.

## 8. Features by milestone

Behaviour follows Chatto's feature records (`docs/fdr`, numbers in section 9).

- **M2 Conversations:** room list and groups; join, leave; timeline with jump to
  present and last room remembered; composer (Markdown subset, mentions,
  timestamps, emoji, drafts, retries); replies, threads, echo to the room; edit and
  delete; reactions; typing; direct messages and notes to self; attachments (up to
  10, drag, paste, picker, descriptions, viewer, video); link previews; slow mode
  respected. Markdown is rendered as React elements; diagrams in a separate frame
  on the draw host, like Drive's editors.
- **M3 Daily use:** notifications list and policies, unread marks; presence and
  status; My threads; search (page, filters, jump to message); quick switcher;
  member directory and profiles; pinned messages; room notices; room invitations;
  every personal settings page.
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
| K2 | Call panel: LiveKit client, encryption worker, devices, screen sharing, a bar that stays across apps; a host call to join; camera, microphone and screen allowed for the mail origin; call host allowed in the page's `connect-src` | yes |
| K3 | Push for Chat with the tab closed (Chatto signs push with its own key, so mail's subscription can't simply be shared) *(to prove)* | yes, M6 |
| K4 | Larger plugin size limit | if the build passes 5 MB |
| K5 | Whatever proofs show to be missing (clipboard images, downloads, shortcuts) | as found |

Bulwark's **privileged plugin mode is not used**: it would give the plugin the
whole webmail.

## 11. Configuration

Admin (plugin settings): Chatto address (`http://chatto:4000`), public address
(`https://chat.<domain>`), service address (`http://sftpgo-hooks:8005`). Bulwark:
both internal addresses in `PLUGIN_PROXY_PRIVATE_ORIGINS`; `chat/api` and
`chat/service` in `PLUGIN_PROVISION`. Manifest credentials, per person: `api`,
`service`.

## 12. Behaviour and errors

- Live connection lost: a visible state, reconnect with the resume cursor, then a
  fresh snapshot if it expired; no message shown as sent before the server has it.
- Chatto or the service unreachable: a clear message and Retry.
- No access: "Chat isn't available for your account."
- Server version other than the one the plugin was built for: a notice to the
  admin; newer features are hidden, not broken.
- Deleting asks first.

## 13. Security

- Tokens stay on the server side (proxy, service, relay).
- Relay tickets are single use and expire quickly; the relay accepts nothing else.
- The operator socket gives full control of accounts: shared with the service only.
- No `innerHTML`; message content is never executed; HTML attachments open only
  after the person agrees, without permissions.
- Message content is never logged by konbi's parts.
- Calls stay end-to-end encrypted.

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
and chose to continue with the rebuilt plugin. The go / no-go is still open.

| Proof | Result | Still open |
|---|---|---|
| P1 library in a plugin | passes (6.1); build 1.41 MB, 235 KB zipped, limit 5 MB | - |
| P2 live updates | passes, including reconnect after expiry (6.3) | resume cursor not shown |
| P3 accounts, tokens, offboarding | accounts made in advance, sign-in, renewal, one-time tickets, deactivation and return, recovery from a changed password | no public route accepts a password: M1, Chatto has no public address yet |
| P4 Authelia link | passes in Chatto's web app, inside the dev network (5.3) | mobile and desktop apps: need the public address |
| P5 encrypted call | passes (6.4): call page on `konbi-bulwark` branch `konbi/chat-call-proof`, LiveKit 1.13.11 in the stack | public network paths, other browsers, real devices: M4 |
| P6 size, Markdown, push, memory | build size above; memory just after a two-person call: Chatto 58 MB, LiveKit 79 MB, NATS 26 MB, relay 20 MB | Markdown, push; memory under real use |

Checks: unit tests (`npm test`, 14), `infra/stack/tests/e2e_chat_proof.py` in a
browser (18 checks, alice and bob), `infra/stack/tests/check_chat_accounts.py`
for the account service (17 checks), `tests/run_chat_call_proof.sh` for the call
(17 checks), `tests/run_chat_signin_proof.sh` for Authelia sign-in (8 checks) and
`tests/test_chat.py` (4 unit tests).

Known weaknesses to settle in M1: the account service holds one lock while it calls
Chatto, so one slow request delays everyone's; it lives in `sftpgo-hooks`, which
already holds admin access to several apps.

## 16. Testing

Unit tests (vitest) in the repo, run by CI on each push; service and relay tests
in `infra/stack/tests`. On the dev server only quick, targeted browser checks with
alice and bob; full runs on the testing server (`infra#22`). Interoperability: each
conversation feature is also checked against Chatto's own client.

## 17. Risks

| Risk | Answer |
|---|---|
| Size: about 63,000 lines of screens to rebuild | milestones usable one after the other; go / no-go after M0 |
| Upstream moves fast | pinned versions, upgrade routine (14) |
| A proof fails | each has a fallback or stops the project early |
| Calls open new public ports | only in M4, after lip agrees (open question 5) |
| One more store of private data | backups with keys from M1 |

**Not in 1.0** (after parity): sharing Drive files in chat, a room per project,
tasks and events from a message, AI summaries of a thread.

## 18. Open questions

1. **Who gets Chat**: everyone in `konbi` (proposed), or a new `chat` group?
2. **Not rebuilt** (marked C in section 9): Chatto's desktop and mobile apps and
   installable web app, several servers at once, its sign-in and setup pages,
   AT Protocol sign-in, history import and export. Agreed?
3. **Calls inside Bulwark** (K2, proposed), or another way?
4. **Upgrade pace**: monthly (proposed) or every release?
5. **Public ports** 7881/TCP, 7882/UDP, 3478/UDP on the server for calls?
6. **Name** in the app bar: "Chat"?
