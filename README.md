# bulwark-chatto

A Bulwark plugin for team chat: every feature of [Chatto](https://chatto.run) (rooms,
threads, direct messages, files, search, calls, bots, moderation) inside Bulwark, in
the same design as konbi's other apps. Part of konbi's stack (see `infra`).

Status: **M1 Base** (0.1.0), an early version. The app "Chat" signs you in by itself
and lists your rooms and direct messages, with unread marks that update live, in light,
dark and phone layouts. **Reading and writing messages comes with M2**; until then use
Chatto's own client for conversations. Plan, design and results: [SPEC.md](SPEC.md).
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
plugin's libraries would make it: `npm install --no-save hls.js@1.7.3 && node
scripts/size.mjs`.

The stack side (Chatto, NATS, LiveKit, account service, live-update relay, backups) is
in `infra`: `stack/compose.yaml` and "Chat" in `stack/README.md`.

License: AGPL-3.0-only.
