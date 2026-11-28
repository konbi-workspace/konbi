# Changelog

## Unreleased

### 0.1.0 (M1 Base)

- The app is now **Chat**: your rooms by group and your direct messages, unread marks and
  counts updating live, a jump field, an address for each conversation, your name and
  connection state, in the accepted design. A lost connection is shown and resumes by
  itself with nothing missed. Messages come in the next version.
- Clear messages with Retry when you have no access or Chat can't be reached; admins are
  told when the server's version isn't the one the app was built for.
- The design screen and the proof page moved to `/apps/chat/design` and `/apps/chat/proof`.
- The key for live updates is now `tickets` (was `service`).
- Checks run on every push (CI).

### 0.0.1 (M0 proofs)

- Milestone M0 proof page (0.0.1, not for use): Chatto's client library inside a Bulwark
  plugin, requests through the plugin proxy, live updates through konbi's relay, sign-in
  kept alive when tokens expire.
- Messages show Chatto's Markdown subset, highlighted code, emoji names and diagrams,
  built as page elements; links open through Bulwark. The send box takes several lines.
- Packaging checks Bulwark's upload rules and size limit.
- "Chat design" page: the proposed screen (menu, conversation, thread, message box,
  light, dark and phone) in Bulwark's design, on made-up content.
