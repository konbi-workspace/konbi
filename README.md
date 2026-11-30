# bulwark-immich

A Bulwark plugin for photos, driving [Immich](https://immich.app) 3.4 through its API: the
timeline, albums, search and sharing inside Bulwark (and people, where the server has face
recognition on), and photos in mail (attach,
share an album, save attachments). Part of konbi's stack (see `infra`). Status:
1.0: the Photos app, mail, Drive and group albums; see [SPEC.md](SPEC.md) and
[CHANGELOG.md](CHANGELOG.md).

Build: `npm install && npm test && npm run package` gives `bulwark-immich.zip`; install it
with `infra/stack/scripts/install-plugins.py ../../bulwark-immich/bulwark-immich.zip`.
