# bulwark-chatto

A Bulwark plugin for team chat: every feature of [Chatto](https://chatto.run) (rooms,
threads, direct messages, files, search, calls, bots, moderation) inside Bulwark, in
the same design as konbi's other apps. Part of konbi's stack (see `infra`).

Status: **milestone M0 (proofs)**, which decides whether to go ahead; see
[SPEC.md](SPEC.md), section 15.1 for results. **Not for use.** The plugin has two
pages: "Chat (proof)", a bare test page on real data, and "Chat design", the
accepted screen on made-up content (SPEC 7.1). Matching Bulwark's design comes
first.

## Build and test

```sh
npm ci
npm test            # unit tests
npm run package     # bulwark-chatto.zip, uploaded under Admin → Plugins in Bulwark
```

`package` fails if Bulwark would refuse the upload. To see how large the finished
plugin's libraries would make it: `npm install --no-save hls.js@1.7.3 && node
scripts/size.mjs`.

The stack side (Chatto, NATS, account service, live-update relay) is in `infra`:
`stack/compose.chat.yaml` and "Chat (proof)" in `stack/README.md`.

License: AGPL-3.0-only.
