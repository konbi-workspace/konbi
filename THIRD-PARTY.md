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
| Vaultwarden | 1.37.5, official image | AGPL-3.0-only | https://github.com/dani-garcia/vaultwarden | no |
| WireGuard Portal | 2.3.1, official image | MIT | https://github.com/h44z/wg-portal | no |
| AdGuard Home | 1.0.2 image, official image | GPL-3.0 | https://github.com/AdguardTeam/AdGuardHome | no |
| Zerobyte (with restic and rclone) | 0.45.0, official image | AGPL-3.0 (restic BSD-2-Clause, rclone MIT) | https://github.com/nicotsx/zerobyte | no |
| Miniflux | 2.3.6, official image | Apache-2.0 | https://github.com/miniflux/v2 | no |
| RSS-Bridge | pinned by digest, official image | Unlicense | https://github.com/RSS-Bridge/rss-bridge | no |
| PostgreSQL (Miniflux’s) | 17-alpine, official image | PostgreSQL License | https://www.postgresql.org/ftp/source/ | no |
| Chatto | 0.6.0, official image | AGPL-3.0-or-later | https://github.com/chattocorp/chatto | no |
| NATS (Chatto's messaging) | 2.14.10-alpine, official image | Apache-2.0 | https://github.com/nats-io/nats-server | no |
| Memos | 26.11.3, official image | MIT | https://github.com/usememos/memos | no |
| Jitsi Meet (web, Prosody, Jicofo, Videobridge) | stable-11509-2, official images | Apache-2.0 (Prosody MIT) | https://github.com/jitsi/docker-jitsi-meet | no (configuration only, `stack/meet/`) |

## Optional services (off unless `COMPOSE_PROFILES` names them)

| Software | Version | Licence | Source | Changed by konbi |
|---|---|---|---|---|
| Penpot (frontend, backend, exporter, MCP) | 2.20.0, official images | MPL-2.0 | https://github.com/penpot/penpot | no |
| PostgreSQL and Valkey (Penpot's) | 15.15-alpine, 8.1.13-alpine | PostgreSQL License, BSD-3-Clause | https://www.postgresql.org, https://github.com/valkey-io/valkey | no |
| SilverBullet (Bullets) | 3.0.1, official image | MIT | https://github.com/silverbulletmd/silverbullet | no |
| PocketBase (in `konbi-lists-service`, Lists) | release binary | MIT | https://github.com/pocketbase/pocketbase | no (konbi's hooks beside it) |

The images also hold their own system packages, each under its own licence.

## Images built from this repository

| Image | Holds | Licences |
|---|---|---|
| `konbi-sftpgo-hooks` | konbi's helper services on `python:3.12-slim` | Python (PSF); ldap3 2.9.1 (LGPL-3.0); Ghostscript (AGPL-3.0) and OpenSSH client (BSD), unmodified Debian packages |
| `konbi-draw` | konbi's editor pages on `nginx` (BSD-2-Clause) | Excalidraw (MIT), pdf.js (Apache-2.0), Toast UI Editor (MIT), open-xlsx-editor (MIT), React (MIT), Carlito font (OFL-1.1) and their dependencies, among them elkjs (EPL-2.0, source https://github.com/kieler/elkjs): the image serves each package's licence under `/licenses/`, listed in `/licenses/index.txt` |

| `konbi-news-service` (translation) | in the image, besides what sorts the news | OPUS-MT models of Helsinki-NLP (en, fr, de; Apache-2.0, en-de CC-BY-4.0), converted to int8 at build time; CTranslate2 (MIT); SentencePiece (Apache-2.0) |

Debian's sources: https://sources.debian.org.

## Webmail plugins

konbi's plugins are AGPL-3.0-only. Drive's bundle holds CodeMirror and Lezer (MIT, its text
editor) and pdf-lib 1.17.1 (MIT, signing and annotating PDFs); the notices are kept in the bundle.

## Fonts

Geist and Geist Mono (`stack/signin/`), Vercel, SIL Open Font License 1.1: see
`stack/signin/LICENCE.txt`.
