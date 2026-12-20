<p align="center">
<img src="docs/images/konbi-shop.svg" alt="A konbi corner shop open at night: neon sign, striped awning, stocked windows and a mail vending machine" width="100%">
</p>

# konbi

**Your digital corner shop, open day and night: mail, calendar, contacts, Drive, Photos, chat and more, behind one sign-in, on your own server.**

[konbi.cc](https://konbi.cc) · [Documentation](https://docs.konbi.cc) · [Releases](https://forge.konbi.cc/konbi/konbi/releases) · [Tickets](https://forge.konbi.cc/konbi/konbi/issues)

konbi is in beta (1.0 release candidate). It is built on [Stalwart](https://stalw.art/), [Bulwark Webmail](https://github.com/bulwarkmail/webmail), LLDAP, Authelia, SFTPGo and Immich, among others ([full list](THIRD-PARTY.md)). Everything is used from one webmail, in one browser tab. It is installed on a server that you own or rent, in your name: nobody else hosts your data.

## Install in one command

On the server, with your own account (not `root`):

```sh
curl -fsSL https://forge.konbi.cc/konbi/konbi/raw/branch/main/install.sh | sh
```

1. **It prepares** the server, once (it asks you once to sign out, sign back in and run it again).
2. **It asks** for your domain and settings, once.
3. **It stocks the shelves**: it downloads the images and plugins from forge.konbi.cc and checks each one by its checksum. It never builds anything on your server.
4. **It opens**: it writes the DNS records, or shows you the ones to create, and starts konbi.

It stops where you have something to do (sign back in after Docker is installed, create the DNS records): run the same command again.

**To update,** run the same command: your settings and secrets are never replaced. **To back up,** see [stack/BACKUP.md](stack/BACKUP.md). Step by step: **<https://docs.konbi.cc/installation/>**

### What you need

| | |
|---|---|
| **System** | a fresh Debian 13, a user with `sudo`, SSH |
| **Memory** | 4 GB for the core, 8 GB for everything |
| **Disk** | your data, plus about 10 GB |
| **Address** | a fixed IPv4, reverse DNS you can set, port 25 open outbound |
| **Domain** | a domain whose DNS you control. konbi can publish the records itself at around thirty providers (Cloudflare, OVH, Gandi, Hetzner…) with a token from that provider |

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
