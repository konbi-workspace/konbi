# Konbi infrastructure

Deployment, configuration and provisioning for the Konbi stack: Stalwart, Bulwark, LLDAP, Authelia, SFTPGo, Immich, and supporting services.

## Repository boundaries

Since 2026-12-15 there are two public repositories, on [forge.konbi.cc](https://forge.konbi.cc/konbi):

| Repository | Owns | Is released as |
|---|---|---|
| `konbi/konbi` | The product: the webmail (a fork of Bulwark Webmail) and, in `plugins/`, the 15 plugins (Drive, Photos, Chat, Feed, Vault, VPN, Backups, Users and groups, Account, Appointments, Tags, Weather, word search, Pomodoro, Events) with `plugins/shared/photo-editor`, which Drive and Photos share | one image, `konbi-bulwark:<version>-konbi<n>`, and one zip per plugin |
| `konbi/infra` (this one) | How it is installed and run: Compose, Caddy, Authelia, Stalwart setup, LLDAP provisioning, the services' code (`sftpgo-hooks`, `news-service`, `chat-service`…), backups, the install scripts, the platform issues and the wiki | the `stack/` folder and `release.lock` |

The server-side adapters and hooks that make the plugins work with the stack stay in `stack/` here. They are infrastructure integrations, not copies of the browser plugin source.

### How a release reaches a server

1. **Build** (on the dev machine): the webmail image from `konbi/konbi`, each plugin's zip with `npm run package` in `plugins/<name>/`, the services' images from `stack/`.
2. **Publish**: `scripts/publish.sh` pushes the images to forge.konbi.cc's container registry and the zips to its generic packages, then writes `release.lock` (every name, version and checksum). Commit and push `release.lock`.
3. **Release page**: `scripts/release.sh` creates the release on `konbi/konbi` (what is new, the install command, the versions). The zips and images are not attached: they are in the forge's packages.
4. **Install or update** (on the server): `curl -fsSL https://forge.konbi.cc/konbi/infra/raw/branch/main/install.sh | sh`. It downloads `stack/` from this repository, prepares the server the first time, asks the settings the first time, runs `scripts/fetch.sh` (it takes exactly what `release.lock` names and checks the sums), then `scripts/up.sh`. The guide: https://docs.konbi.cc/installation/.

The server never builds anything and never downloads the webmail's source: it needs this repository (2 MB) and the registry. That is why the stack is not merged into `konbi/konbi`: the archive of that repository is the whole webmail, and the issues and wiki here are numbered and linked from everywhere.

## Deployment artifact policy

The Compose deployment should consume explicit, immutable versions of the Konbi Bulwark image and plugin archives. Build and test each component in its own folder or repository, publish its release artifact to the Forgejo package/release registry, then update the selected versions here. Do not deploy from `latest`, a developer's local Docker image, or a sibling checkout path.

`konbi/konbi` has a Forgejo Actions workflow at `.forgejo/workflows/publish-image.yml`. It verifies pushes to `main`, then publishes an immutable `sha-<commit>` image; `konbi*` tags publish the same version tag. The local Forgejo runner config now advertises the `bulwark-build` label and gives its isolated DinD daemon an 8 GiB memory cap. Restart the runner services to apply it. The registry is served over HTTPS at `git.dev.konbi.cc` by Caddy. Set the `FORGEJO_REGISTRY_USER` Actions variable and `FORGEJO_PACKAGE_TOKEN` secret with package write access.

The Compose service accepts a fully qualified image through `BULWARK_IMAGE`. Set it in the VPS environment to the published `sha-<commit>` image, and have Ansible run `docker compose pull` followed by `docker compose up -d`; deployment does not build source. The VPS needs registry read access, stored as an Ansible Vault secret. The local image fallback is only for the existing dev workflow. **This artifact flow is not yet complete for this repository:** `scripts/send.sh` currently transfers locally built images and plugin ZIPs from sibling checkouts. Plugin ZIP publication and retrieval still need to move to immutable Forgejo artifacts before this path is suitable for repeatable production releases. Keep environment secrets and service data on the host, outside Git.

## Stack documentation

See [`stack/README.md`](stack/README.md) for the service map, dev environment assumptions, setup commands, known limits, and current readiness. See [`stack/BACKUP.md`](stack/BACKUP.md) for backup setup, monitoring, restore coverage, and the remaining restore rehearsal. The current stack configuration is a development deployment; production still requires environment-specific mail and security configuration, immutable deployment artifacts, and a full backup/restore rehearsal.

## Licence

Copyright (C) 2026 konbi.cc

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU Affero General Public License, version 3 only, as published by the Free Software Foundation.
It is distributed without any warranty. See [LICENSE](LICENSE). The software it deploys keeps
its own licences: [THIRD-PARTY.md](THIRD-PARTY.md).

