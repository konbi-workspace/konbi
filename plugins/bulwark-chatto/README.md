# bulwark-chatto

**Optional since 2026-11-30** (konbi/infra#31, wiki decision 126): switched on or off with the
stack's `scripts/modules.py` (`chat`); off on konbi's dev server, its data kept.

A Bulwark plugin for team chat: every feature of [Chatto](https://chatto.run) (rooms,
threads, direct messages, files, search, calls, bots, moderation) inside Bulwark, in
the same design as konbi's other apps. Part of konbi's stack (see `infra`).

Status: since 0.5.1 your status is set from the webmail's account menu, the avatar in the
app bar (needs konbi-bulwark konbi18). **M5 Management** built (0.5.0): rooms, roles, members, moderation, bots, invite codes,
server settings, system pages, event log and jobs, for those Chatto lets manage them. **M4 Calls** built (0.4.0); the call ports are open on the dev server, and a call
from another network on real devices is still to try; M2 and M3 await a real day of use. The app "Chat"
signs you in by itself, lists your rooms and direct messages with live unread marks, and
lets you read and write in them: Chatto's formatting and emoji, replies, threads,
reactions, editing and deleting, suggestions, typing, drafts, retries, older messages,
browsing, joining and leaving rooms, direct messages and notes to self, files, video and
link previews, in light, dark and phone layouts. Since 0.3.0 also:
notifications with their rules, the app bar count and pop-ups, your presence and status,
followed threads, search, the quick switcher (Ctrl/⌘ K), members and profiles, pinned
messages, room notices, invitations and personal settings (in the webmail's Settings,
under Add-ons → Chat). Since 0.4.0 also calls:
voice, camera and screen sharing, end-to-end encrypted, with a call bar across the
webmail's apps (needs konbi-bulwark's call panel and `CHAT_CALLS_URL`).
Plan, design and results: [SPEC.md](SPEC.md).
Matching Bulwark's design comes first.

Two more addresses exist for development: `/apps/chat/design` (the accepted screen on
made-up content, SPEC 7.1) and `/apps/chat/proof` (a bare test page on real data).

## Build and test

```sh
npm ci
npm test            # unit tests
npm run package     # bulwark-chatto.zip, uploaded under Admin → Plugins in Bulwark
```

`package` fails if Bulwark would refuse the upload. To see how large the finished
plugin's libraries would make it: `node scripts/size.mjs`.

The stack side (Chatto, NATS, LiveKit, account service, live-update relay, backups) is
in `infra`: `stack/compose.yaml` and "Chat" in `stack/README.md`.

License: AGPL-3.0-only.

## Languages

English, French and German, following the webmail. A new text is written in English inside
`tr()` and added to `src/lib/i18n/fr.js` and `de.js` (`test/i18n.test.js` checks them).
