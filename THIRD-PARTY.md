# Third-party software

This repository (compose files, configuration, scripts, the helper services in
`stack/sftpgo-hooks`, konbi draw in `stack/draw`, the sign-in theme) is konbi's, under the
[GNU AGPL, version 3 only](LICENSE). The software it deploys belongs to its authors and keeps
its own licence. konbi is not affiliated with or endorsed by any of these projects.

## Services

| Software | Version | Licence | Source | Changed by konbi |
|---|---|---|---|---|
| Bulwark Webmail | 1.22.1 + konbi patches | AGPL-3.0-only | https://git.dev.konbi.cc/konbi/konbi-bulwark (upstream: https://github.com/bulwarkmail/webmail) | yes: see its `NOTICE` |
| Stalwart | 1.1.0, official image | AGPL-3.0 or Stalwart Enterprise License; used here under the AGPL, with no enterprise key | https://github.com/stalwartlabs/stalwart | no |
| SFTPGo, by Nicola Murino and contributors | 2.7.6, official image | AGPL-3.0-only, with additional terms (attribution, link to the source) | https://github.com/drakkan/sftpgo/tree/v2.7.6 | no |
| Syncthing, by the Syncthing Foundation and contributors | 2.1.7, official image | MPL-2.0 | https://github.com/syncthing/syncthing/tree/v2.1.7 | no |
| Immich | 3.4.2, official image | AGPL-3.0 | https://github.com/immich-app/immich/tree/v3.4.2 | no |
| EdenText | 0.16.0, official image | AGPL-3.0 | https://github.com/stffnb/edentext/tree/v0.16.0 | yes: a script added to its page, `stack/edentext/` |
| LLDAP | 0.6.3, official image | GPL-3.0 | https://github.com/lldap/lldap/tree/v0.6.3 | no |
| Authelia | 4.39.28, official image | Apache-2.0 | https://github.com/authelia/authelia | no (its sign-in page is restyled from Caddy: `stack/signin/`) |
| Caddy | 2.11.9, official image | Apache-2.0 | https://github.com/caddyserver/caddy | no |
| PostgreSQL with VectorChord and pgvecto.rs (Immich's image) | 14 | PostgreSQL License; VectorChord AGPL-3.0 or Elastic License 2.0; pgvecto.rs Apache-2.0 | https://github.com/immich-app/base-images | no |
| Valkey | 9, official image | BSD-3-Clause | https://github.com/valkey-io/valkey | no |

The images also hold their own system packages, each under its own licence.

## Images built from this repository

| Image | Holds | Licences |
|---|---|---|
| `konbi-sftpgo-hooks` | konbi's helper services on `python:3.12-slim` | Python (PSF); ldap3 2.9.1 (LGPL-3.0); Ghostscript (AGPL-3.0) and OpenSSH client (BSD), unmodified Debian packages |
| `konbi-draw` | konbi's editor pages on `nginx` (BSD-2-Clause) | Excalidraw (MIT), pdf.js (Apache-2.0), Toast UI Editor (MIT), open-xlsx-editor (MIT), React (MIT), Carlito font (OFL-1.1) and their dependencies, among them elkjs (EPL-2.0, source https://github.com/kieler/elkjs): the image serves each package's licence under `/licenses/`, listed in `/licenses/index.txt` |

Debian's sources: https://sources.debian.org.

## Webmail plugins

konbi's plugins are AGPL-3.0-only. Drive's bundle holds CodeMirror and Lezer (MIT, its text
editor); the notice is kept in the bundle.

## Fonts

Geist and Geist Mono (`stack/signin/`), Vercel, SIL Open Font License 1.1: see
`stack/signin/LICENCE.txt`.
