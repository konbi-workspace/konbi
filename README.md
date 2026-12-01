# bulwark-immich

A Bulwark plugin for photos, driving [Immich](https://immich.app) 3.4 through its API: the
timeline, albums, places and sharing inside Bulwark, and photos in mail (attach,
share an album, save attachments). On phones, a round button at the bottom right uploads
to the timeline or to one of your albums. No search by content and no face recognition: konbi runs
Immich without its machine learning. Part of konbi's stack (see `infra`). Status:
1.0: the Photos app, mail, Drive and group albums; see [SPEC.md](SPEC.md) and
[CHANGELOG.md](CHANGELOG.md).

Build: `npm install && npm test && npm run package` gives `bulwark-immich.zip`; install it
with `infra/stack/scripts/install-plugins.py ../../bulwark-immich/bulwark-immich.zip`.
