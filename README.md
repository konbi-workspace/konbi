# konbi: install and run

konbi is a self-hosted workspace: mail, calendar, contacts, Drive, Photos, chat, video calls, passwords and more, behind one sign-in, on your own server.

This repository is what you need to **install and run** it. The code of the webmail and its plugins is in [konbi/konbi](https://forge.konbi.cc/konbi/konbi).

<p align="center">
<a href="https://forge.konbi.cc/konbi/konbi/raw/branch/main/screenshots/konbi/mail-message.png"><img src="https://forge.konbi.cc/konbi/konbi/raw/branch/main/screenshots/konbi/mail-message.png" alt="Mail" width="32%"></a>
<a href="https://forge.konbi.cc/konbi/konbi/raw/branch/main/screenshots/konbi/calendar-month.png"><img src="https://forge.konbi.cc/konbi/konbi/raw/branch/main/screenshots/konbi/calendar-month.png" alt="Calendar" width="32%"></a>
<a href="https://forge.konbi.cc/konbi/konbi/raw/branch/main/screenshots/konbi/drive-folder.png"><img src="https://forge.konbi.cc/konbi/konbi/raw/branch/main/screenshots/konbi/drive-folder.png" alt="Drive" width="32%"></a>
</p>

## Install

You need a Debian 13 server, a user with `sudo` (not root) and a domain name.

```sh
curl -fsSL https://forge.konbi.cc/konbi/infra/raw/branch/main/install.sh | sh
```

The script:

1. prepares the server (Docker, firewall tools, swap), then asks you to sign out, sign back in and run it again
2. asks you a few questions (domain, settings)
3. downloads the images and plugins, and checks them
4. writes the DNS records, or shows you the ones to create
5. starts konbi

It never builds anything on your server. Full guide: **https://docs.konbi.cc/installation/**

## Update

Run the same command. Your settings and secrets are kept.

## Back up

See [stack/BACKUP.md](stack/BACKUP.md).

## What is in this repository

| Path | Contents |
|---|---|
| `install.sh` | the command above |
| `stack/` | everything that runs on the server: Compose file, configuration, konbi's own services, scripts. Details in [stack/README.md](stack/README.md) |
| `stack/release.lock` | the exact versions and checksums an install downloads |
| `stack/upstream.lock` | the exact images of the other projects an install downloads, copied on the forge |
| `monitoring/` | optional: metrics, uptime checks, logs and alerts. See [monitoring/README.md](monitoring/README.md) |
| `dev/`, `forge/`, `proto/` | tools for konbi's own servers and experiments. Not needed to install konbi |

konbi is built on Stalwart, Bulwark Webmail, LLDAP, Authelia, SFTPGo and Immich, among others. The full list is in [THIRD-PARTY.md](THIRD-PARTY.md).

## Publish a release

For maintainers, from a build machine:

1. Build the images, and each plugin's zip (`npm run package` in `konbi/konbi`, folder `plugins/<name>/`).
2. Run `stack/scripts/publish.sh`: it uploads them to the forge's packages and rewrites `release.lock`.
3. Commit and push `release.lock`. Servers get the new versions the next time they run the install command.
4. Run `stack/scripts/release.sh` to create the release page on `konbi/konbi`.

## Licence

Copyright (C) 2026 konbi.cc. [GNU AGPL, version 3 only](LICENSE), without any warranty. The software konbi deploys keeps its own licences: [THIRD-PARTY.md](THIRD-PARTY.md).
