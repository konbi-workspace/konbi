<p align="center">
<img src="docs/images/konbi-shop.svg" alt="A konbi corner shop open at night: sign, striped awning, stocked windows and a mail vending machine" width="560">
</p>

# konbi

**Your digital services, open day and night: mail, calendar, contacts, Drive, Photos, chat and more, behind one sign-in, on your own server.**

[konbi.cc](https://konbi.cc) · [Documentation](https://docs.konbi.cc) · [Releases](https://forge.konbi.cc/konbi/konbi/releases) · [Tickets](https://forge.konbi.cc/konbi/konbi/issues)

## Installing konbi

Installing konbi on your own server, keeping it up to date and backing it up.

konbi is installed on a server that you own or rent (a VPS), in your name. Nobody else hosts your data. This guide is for the person who installs and looks after that server; in most cases, the konbi team does it with you.

> [!NOTE]
> **Current state.** konbi is a release candidate (1.0 RC). Everything is installed from **forge.konbi.cc**, konbi's public repository: the code, the container images and the plugins, each checked by its checksum; some operational checks remain to be done before putting sensitive data on it (see [Checks](https://docs.konbi.cc/en/installation/checks/)).

### Installing in one command

On the server, with your own account (not `root`):

```sh
curl -fsSL https://forge.konbi.cc/konbi/konbi/raw/branch/main/install.sh | sh
```

| 1. It prepares | 2. It asks | 3. It stocks the shelves | 4. It opens |
|---|---|---|---|
| the server, once | your answers, once | images and plugins from forge.konbi.cc | konbi starts |

The script prepares the server (once), asks your questions (once), fetches the images and plugins from forge.konbi.cc, then starts konbi. It stops where you have something to do (sign back in after Docker is installed, create the DNS records): run the same command again. It also **updates** a server already installed; your `.env` and secrets are never replaced. The next pages explain each step.

### The server

| System | Memory | Disk | Address |
|---|---|---|---|
| **Debian 13**: fresh, a sudo account, SSH | **4 to 8 GB**: 4 GB the core, 8 GB everything | **your data**, plus about 10 GB | **fixed IPv4**: settable reverse DNS, port 25 outbound |

### The domain name

You need a domain (for example `example.com`) whose DNS records you manage. konbi can publish them itself at around thirty DNS providers (Cloudflare, OVH, Gandi, Hetzner…) with a token from that provider; otherwise you create them by hand ([DNS records](https://docs.konbi.cc/en/installation/dns/)). The domain of the mail addresses and that of the apps can be the same.

### The aisles

Everything runs in Docker containers. The tag on each product gives the version konbi pins (an installation takes exactly that one, an update changes it only with a new release of konbi) and its licence, free software every time.

#### The entrance

Every visit goes through here, in this order.

| Product | What it does | Version | Licence |
|---|---|---|---|
| [Caddy](https://caddyserver.com) | The door: receives visits, gets the certificates | `2.11.9` | Apache-2.0 |
| [Authelia](https://www.authelia.com) | The guard: one password, second factor | `4.39.28` | Apache-2.0 |
| [LLDAP](https://github.com/lldap/lldap) | The register: accounts, groups, addresses | `0.6.4` | GPL-3.0 |

#### Mail and calendar

| Product | What it does | Version | Licence |
|---|---|---|---|
| [Stalwart](https://stalw.art) | Mail server, shared calendars and contacts | `1.3.0` | AGPL-3.0 |
| [Bulwark](https://github.com/bulwarkmail/webmail) | The webmail every app opens in | `1.22.2 (konbi)` | AGPL-3.0 |

#### Files and documents

| Product | What it does | Version | Licence |
|---|---|---|---|
| [SFTPGo](https://sftpgo.com) | Folders, sharing, WebDAV and SFTP of Drive | `2.7.6` | AGPL-3.0 |
| [Syncthing](https://syncthing.net) | Keeps folders in step across devices | `2.2.0` | MPL-2.0 |
| [EdenText](https://github.com/stffnb/edentext) | Text documents | `0.17.0` | AGPL-3.0 |
| [konbi draw](https://forge.konbi.cc/konbi/konbi) | Drawings, PDF, Markdown, spreadsheets | `0.9.1` | AGPL-3.0 |

#### Photos

| Product | What it does | Version | Licence |
|---|---|---|---|
| [Immich](https://immich.app) | Timeline, albums, places, sharing | `3.4.2` | AGPL-3.0 |

#### Talking

| Product | What it does | Version | Licence |
|---|---|---|---|
| [Chatto](https://github.com/chattocorp/chatto) | Rooms, private messages, notifications | `0.6.1` | AGPL-3.0 |
| [Jitsi Meet](https://jitsi.org/jitsi-meet/) | Video calls, started only when used | `stable-11509-2` | Apache-2.0 |

#### Reading and notes

| Product | What it does | Version | Licence |
|---|---|---|---|
| [Memos](https://usememos.com) | Short notes, alone or as a team | `26.11.3` | MIT |
| [Miniflux](https://miniflux.app) | RSS feed reader | `2.3.6` | Apache-2.0 |
| [RSS-Bridge](https://rss-bridge.org) | A feed for sites that have none | `pinned image` | Unlicense |
| [Feed](https://forge.konbi.cc/konbi/konbi) | Sorting by topic, translation, reading | `1.4.10` | AGPL-3.0 |

#### Vault and network

| Product | What it does | Version | Licence |
|---|---|---|---|
| [Vaultwarden](https://github.com/dani-garcia/vaultwarden) | Passwords and identities, Bitwarden apps | `1.37.5` | AGPL-3.0 |
| [WireGuard Portal](https://github.com/h44z/wg-portal) | Everyone adds devices with a QR code | `2.3.1` | MIT |
| [AdGuard Home](https://adguard.com/adguard-home.html) | Blocks ads and trackers on the VPN | `1.0.2` | GPL-3.0 |

#### The back room

| Product | What it does | Version | Licence |
|---|---|---|---|
| [Zerobyte](https://github.com/nicotsx/zerobyte) | Encrypted backups (Restic), on demand | `0.45.0` | AGPL-3.0 |
| [Starlight](https://starlight.astro.build) | The site you are reading | `0.43.3` | MIT |

Accounts exist in one place only, the directory: one password works for everything, and removing someone from a group removes their access everywhere.

The details of each container, of the free software used and of their licences: [Components and free software](https://docs.konbi.cc/en/installation/components/).

### The steps

1. [Preparing the server](https://docs.konbi.cc/en/installation/server/)
2. [DNS records](https://docs.konbi.cc/en/installation/dns/)
3. [First start](https://docs.konbi.cc/en/installation/first-start/)
4. [Users and groups](https://docs.konbi.cc/en/installation/users/)
5. [Backup and restore](https://docs.konbi.cc/en/installation/backups/)
6. [Updates](https://docs.konbi.cc/en/installation/updates/)

To back up, see also [stack/BACKUP.md](stack/BACKUP.md). Step by step, with pictures: **<https://docs.konbi.cc/en/installation/>**

## This repository

| Path | Contents |
|---|---|
| [`stack/`](stack/) | the server: Compose file, configuration, konbi's own services, scripts ([README](stack/README.md)) |
| [`webmail/`](webmail/) | the webmail, konbi's fork of Bulwark ([README](webmail/README.md)) |
| [`plugins/`](plugins/) | the apps of the webmail (Drive, Photos, Chat, Feed, Vault…), one folder each |
| `install.sh` | the command above |
| `stack/release.lock`, `stack/upstream.lock` | the exact versions and checksums an install downloads |

## Develop

```sh
git clone https://forge.konbi.cc/konbi/konbi.git
cd konbi/webmail && npm install
cp .env.dev.example .env.local   # built-in mock mail server
npm run dev
```

A plugin is developed in its own folder: `cd plugins/bulwark-sftpgo && npm install && npm test && npm run package`. Every change goes through a pull request, with green tests.

To bring in a new version of Bulwark: `git merge -X subtree=webmail upstream/main`.

## Publish a release

For maintainers, from a build machine: build the images and each plugin's zip, run `stack/scripts/publish.sh` (it uploads them and rewrites `release.lock`), commit and push `release.lock`, then run `stack/scripts/release.sh`.

## Source and licence

This repository is the source of what konbi runs. Copyright (C) 2026 konbi.cc. [GNU AGPL, version 3 only](LICENSE), without any warranty. The software konbi deploys keeps its own licences: [THIRD-PARTY.md](THIRD-PARTY.md).
