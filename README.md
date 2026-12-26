<p align="center">
<img src="docs/images/konbi-shop.svg" alt="A konbi corner shop open at night: sign, striped awning, stocked windows and a mail vending machine" width="720">
</p>

# konbi

**konbi turns a handful of free software servers into one workspace on your own server: mail, calendar, contacts, Drive, Photos, chat and more, behind one sign-in.**

The engines are existing projects (Stalwart, SFTPGo, Immich, Authelia and [others](#what-runs)). konbi brings them together: one webmail where every app opens, one account and shared groups, its own plugins and editors, and one command to install and update the lot.

[konbi.cc](https://konbi.cc) · [Documentation](https://docs.konbi.cc) · [Releases](https://forge.konbi.cc/konbi/konbi/releases) · [Tickets](https://forge.konbi.cc/konbi/konbi/issues)

## Installing konbi

Installing konbi on your own server, keeping it up to date and backing it up.

konbi is installed on a server that you own or rent (a VPS), in your name. Nobody else hosts your data. This guide is for the person who installs and looks after that server.

> [!NOTE]
> **Current state.** konbi is a release candidate (1.0 RC). Everything is installed from **forge.konbi.cc**, konbi's public repository: the code, the container images and the plugins, each checked by its checksum; some operational checks remain to be done before putting sensitive data on it (see [Checks](https://docs.konbi.cc/en/installation/checks/)).

### Installing in one command

On the server, with your own account (not `root`):

```sh
curl -fsSL https://forge.konbi.cc/konbi/konbi/raw/branch/main/install.sh | sh
```

| 1. It prepares | 2. It asks | 3. It downloads | 4. It opens |
|---|---|---|---|
| the server, once | your answers, once | images and plugins from forge.konbi.cc | konbi starts |

The script prepares the server (once), asks your questions (once), fetches the images and plugins from forge.konbi.cc, then starts konbi. It stops where you have something to do (sign back in after Docker is installed, create the DNS records): run the same command again. It also **updates** a server already installed; your `.env` and secrets are never replaced. [The steps](#the-steps) below explain each one.

### The server

| System | Memory | Disk | Address |
|---|---|---|---|
| **Debian 13**: fresh, a sudo account, SSH | **4 to 8 GB**: 4 GB the core, 8 GB everything | **your data**, plus about 10 GB | **fixed IPv4**: settable reverse DNS, port 25 outbound |

### The domain name

You need a domain (for example `example.com`) whose DNS records you manage. konbi can publish them itself at around thirty DNS providers (Cloudflare, OVH, Gandi, Hetzner…) with a token from that provider; otherwise you create them by hand ([DNS records](https://docs.konbi.cc/en/installation/dns/)). The domain of the mail addresses and that of the apps can be the same.

### What runs

Everything runs in Docker containers. Each line gives the version konbi pins (an installation takes exactly that one, an update changes it only with a new release of konbi) and its licence, free software every time.

| Product | What it does | Version | Licence |
|---|---|---|---|
| **Access** | | | |
| [Caddy](https://caddyserver.com) | Receives visits, gets the certificates | `2.11.9` | Apache-2.0 |
| [Authelia](https://www.authelia.com) | One password, second factor | `4.39.28` | Apache-2.0 |
| [LLDAP](https://github.com/lldap/lldap) | Accounts, groups, addresses | `0.6.4` | GPL-3.0 |
| **Mail and calendar** | | | |
| [Stalwart](https://stalw.art) | Mail server, shared calendars and contacts | `1.3.0` | AGPL-3.0 |
| [Bulwark](https://github.com/bulwarkmail/webmail) | The webmail every app opens in | `1.22.2 (konbi)` | AGPL-3.0 |
| **Files and documents** | | | |
| [SFTPGo](https://sftpgo.com) | Folders, sharing, WebDAV and SFTP of Drive | `2.7.6` | AGPL-3.0 |
| [Syncthing](https://syncthing.net) | Keeps folders in step across devices | `2.2.0` | MPL-2.0 |
| [EdenText](https://github.com/stffnb/edentext) | Text documents | `0.17.0` | AGPL-3.0 |
| [konbi draw](https://forge.konbi.cc/konbi/konbi) | Drawings, PDF, Markdown, spreadsheets | `0.9.2` | AGPL-3.0 |
| **Photos** | | | |
| [Immich](https://immich.app) | Timeline, albums, places, sharing | `3.4.2` | AGPL-3.0 |
| **Chat and video** | | | |
| [Chatto](https://github.com/chattocorp/chatto) | Rooms, private messages, notifications | `0.6.1` | AGPL-3.0 |
| [Jitsi Meet](https://jitsi.org/jitsi-meet/) | Video calls, started only when used | `stable-11509-2` | Apache-2.0 |
| **Reading and notes** | | | |
| [Memos](https://usememos.com) | Short notes, alone or as a team | `26.11.3` | MIT |
| [Miniflux](https://miniflux.app) | RSS feed reader | `2.3.6` | Apache-2.0 |
| [RSS-Bridge](https://rss-bridge.org) | A feed for sites that have none | `pinned image` | Unlicense |
| [Feed](https://forge.konbi.cc/konbi/konbi) | Sorting by topic, translation, reading | `1.4.15` | AGPL-3.0 |
| **Vault and network** | | | |
| [Vaultwarden](https://github.com/dani-garcia/vaultwarden) | Passwords and identities, Bitwarden apps | `1.37.5` | AGPL-3.0 |
| [WireGuard Portal](https://github.com/h44z/wg-portal) | Everyone adds devices with a QR code | `2.3.1` | MIT |
| [AdGuard Home](https://adguard.com/adguard-home.html) | Blocks ads and trackers on the VPN | `1.0.2` | GPL-3.0 |
| **Backups and documentation** | | | |
| [Zerobyte](https://github.com/nicotsx/zerobyte) | Encrypted backups (Restic), on demand | `0.45.0` | AGPL-3.0 |
| [Starlight](https://starlight.astro.build) | The documentation site, docs.konbi.cc | `0.43.3` | MIT |

Accounts exist in one place only, the directory: one password works for everything, and removing someone from a group removes their access everywhere.

The details of each container, of the free software used and of their licences: [THIRD-PARTY.md](THIRD-PARTY.md).

### The steps

1. [Preparing the server](https://docs.konbi.cc/en/installation/server/)
2. [DNS records](https://docs.konbi.cc/en/installation/dns/)
3. [First start](https://docs.konbi.cc/en/installation/first-start/)
4. [Users and groups](https://docs.konbi.cc/en/installation/users/)
5. [Backup and restore](https://docs.konbi.cc/en/installation/backups/)
6. [Updates](https://docs.konbi.cc/en/installation/updates/)

To back up, see also [stack/BACKUP.md](stack/BACKUP.md). Step by step, with pictures: **<https://docs.konbi.cc/en/installation/>**

## Source and licence

This repository is the source of what konbi runs. Copyright (C) 2026 konbi.cc. [GNU AGPL, version 3 only](LICENSE), without any warranty. The software konbi deploys keeps its own licences: [THIRD-PARTY.md](THIRD-PARTY.md).
