# konbi

**Mail, calendar, contacts, Drive, Photos, chat, video calls, passwords and more, behind one sign-in, on your own server.**

[konbi.cc](https://konbi.cc) · [Documentation](https://docs.konbi.cc) · [Releases](https://forge.konbi.cc/konbi/konbi/releases) · [Tickets](https://forge.konbi.cc/konbi/konbi/issues)

<p align="center">
<a href="https://forge.konbi.cc/konbi/konbi/media/branch/main/webmail/screenshots/konbi/mail-message.png"><img src="webmail/screenshots/konbi/mail-message.png" alt="Mail" width="32%"></a>
<a href="https://forge.konbi.cc/konbi/konbi/media/branch/main/webmail/screenshots/konbi/calendar-month.png"><img src="webmail/screenshots/konbi/calendar-month.png" alt="Calendar" width="32%"></a>
<a href="https://forge.konbi.cc/konbi/konbi/media/branch/main/webmail/screenshots/konbi/drive-folder.png"><img src="webmail/screenshots/konbi/drive-folder.png" alt="Drive" width="32%"></a>
</p>

konbi is in beta. It is built on [Stalwart](https://stalw.art/), [Bulwark Webmail](https://github.com/bulwarkmail/webmail), LLDAP, Authelia, SFTPGo and Immich, among others ([full list](THIRD-PARTY.md)). Everything is used from one webmail, in one browser tab.

## Install

You need a Debian 13 server with at least 4 GB of RAM that can send mail on port 25, a user with `sudo` (not root) and a domain whose DNS you control.

```sh
curl -fsSL https://forge.konbi.cc/konbi/konbi/raw/branch/main/install.sh | sh
```

The script prepares the server (it asks you once to sign out, sign back in and run it again), asks for your domain and settings, downloads and checks the images and plugins, writes the DNS records or shows you the ones to create, and starts konbi. It never builds anything on your server.

**To update,** run the same command: settings and secrets are kept. **To back up,** see [stack/BACKUP.md](stack/BACKUP.md). Step by step: **<https://docs.konbi.cc/installation/>**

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
