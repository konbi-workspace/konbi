# bulwark-sftpgo

A [Bulwark Mail](https://github.com/bulwarkmail/webmail) plugin for
[SFTPGo](https://github.com/drakkan/sftpgo).

Scaffolded from the official
[plugin-template](https://github.com/bulwarkmail/plugins/tree/main/plugin-template).
See [SPEC.md](SPEC.md) for what it will do.

It still does what the template does (a sidebar section with an "add item"
dialog and a command palette entry); the SFTPGo features come next.

## Develop

```bash
npm install
npm test          # unit tests (Vitest + jsdom)
npm run build     # bundle to dist/index.js
npm run package   # build and write bulwark-sftpgo.zip
```

Upload `bulwark-sftpgo.zip` under **Admin → Plugins** in Bulwark.

## Layout

- `manifest.json`: id, permissions, settings schema and translations
- `src/index.js`: slots, hooks and `activate`, wired to the host API
- `src/lib/`: plugin logic and UI, built with the host's UI kit (`@plugin-host/ui`)
- `test/`: unit tests, run against a fake api
- `test-utils/`: the fake api and UI kit stand-in, copied from
  [bulwarkmail/plugins](https://github.com/bulwarkmail/plugins/tree/main/test-utils)

The full plugin API is documented in
[WRITING_PLUGINS.md](https://github.com/bulwarkmail/plugins/blob/main/WRITING_PLUGINS.md).

## License

AGPL-3.0, like the template it is based on.
