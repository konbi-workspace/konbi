# Monitoring of konbi's machines

Runs on the **forge** (`/opt/monitoring`), watches the forge, **mail** and **dev**. Open source only.

| What | Tool | Address | Sees |
|---|---|---|---|
| Machines and containers | [Beszel](https://github.com/henrygd/beszel) (MIT) | `monitor.konbi.cc` (sign-in) | CPU, memory, disk, network, every container, 30 days |
| Services from outside | [Gatus](https://github.com/TwiN/gatus) (Apache 2) | `status.konbi.cc` (public) | HTTPS answers, certificate end, TCP ports, every minute |
| Both on one page | `view/index.html` (ours, static) | `monitor.konbi.cc/vue/` (Beszel sign-in) | machines, containers and services; Caddy serves it and proxies Gatus's read API at `/vue/api/status` |
| Logs | [VictoriaLogs](https://github.com/VictoriaMetrics/VictoriaLogs) on the forge, [Vector](https://vector.dev) on each machine | in `/vue/`: click a container, or "Journal système" | systemd journal and every container, 30 days, 5 GiB at most; strangers turned away (SSH, Syncthing, mail, SFTP, scanners) are listed as attacks, not errors |
| fail2ban, per machine | `agent/fail2ban/` (`sh install.sh "<addresses never to ban>"`, as root) | in each machine's card | a systemd timer writes fail2ban's state to journald each minute; it travels with the logs |
| SSH attempts | `agent/fail2ban/attempts.py`, installed by the same script | "Tentatives de connexion SSH" in the page | count, days, hours, countries (local DB-IP Lite, CC BY 4.0), account names tried, top addresses |
| Backups, to do, last 24 h, map | `agent/status/` (`sh install.sh`, as root) | top of the page, "Sauvegardes", "Ces 24 heures", the world map | every minute: backup STATUS, successful SSH sign-ins, bans, container starts, security updates, pending kernel, failed units. Addresses named in `private/machines.json` under `_known`; a sign-in from any other is flagged |
| All ports | `agent/ports/` (`sh install.sh "<own addresses, comma separated>"`, as root) | "Tous les ports" | new incoming IPv4 connections per port and country, last 24 h, from an nftables table that only counts |
| Alert mails | `alert-mail/relay.py` (ours) | internal only | turns both tools' alerts into one mail through JMAP (HTTPS) |

Why a relay: the forge's host blocks SMTP ports 25 and 465, as it does for `konbi-watch`.

## Alerts (mail to the admin address)
- Gatus: a check fails 3 minutes in a row (one mail), is back (one mail), certificate ends in under 14 days.
- Beszel: machine down, CPU > 90 % for 10 min, memory > 90 % for 10 min, disk > 85 %.
- Limit: if the mail server is down the mails cannot leave. `status.konbi.cc` still shows it.

## Admin
- Edit the checks in `gatus/config.yaml`, copy to `/opt/monitoring/gatus/`, `docker compose up -d gatus`.
- Beszel users are made by hand (sign-up is off). The PocketBase admin (`/_/`) and its API are **not**
  reachable on the Internet (Caddy answers 404): `ssh -L 8090:127.0.0.1:8090 forge`, then http://localhost:8090/_/.
- Passwords: `~/.config/konbi/monitoring.txt` on the build server (mode 600), not in git.

## Install on the forge
1. `mkdir -p /opt/monitoring/{beszel/data,beszel/socket,gatus/data}`, copy this folder, write `.env`:
   `SMTP_HOST SMTP_USER SMTP_PASSWORD MAIL_TO` (a mailbox allowed to send) and, after step 3, `BESZEL_KEY`, `BESZEL_TOKEN_FORGE`.
2. Caddy (`/opt/forgejo/Caddyfile`): two blocks, `status.konbi.cc` -> `monitoring-gatus-1:8080`,
   `monitor.konbi.cc` -> `monitoring-beszel-1:8090` with `/_/*` and `/api/collections/_superusers*` answered 404. DNS: two A records.
3. `docker compose up -d beszel`, create the superuser (`beszel superuser upsert`) and the user, ask the hub for its key
   (`/api/beszel/getkey`) and a permanent token (`/api/beszel/universal-token?enable=1&permanent=1`), fill `.env`, `docker compose up -d`.
4. In Beszel's user settings, the webhook `generic://alert-mail:8000/beszel?template=json&disabletls=yes`.

## One bar for the dashboards, and the tests report
`monitor.konbi.cc/console` (`view/console.html`): the view, Gatus, Beszel, the logs and the tests in
frames, with a bar like the webmail's. For it, Caddy sends `X-Frame-Options SAMEORIGIN` on
`monitor.` and `Content-Security-Policy frame-ancestors 'self' https://monitor.konbi.cc` on `status.`.

`monitor.konbi.cc/tests/`: the Allure report of konbi/konbi's nightly tests (job `rapport`). Caddy:
`basic_auth` (user `tests`; the password is not in git), files in `/srv/tests-report/report`, mounted
read-only in the caddy service. The CI writes there as the user `testsreport`, whose only key runs
`rrsync /srv/tests-report` (private half: the repository secret `TESTS_SSH_KEY`).

## Agents on mail and dev
Copy `agent/` to the machine (`~/konbi/monitoring-agent`), add `.env` (`BESZEL_KEY`, `BESZEL_TOKEN`), `docker compose up -d`.
The agent calls out to the hub; it opens no port, and reads containers through a read-only Docker proxy.
On mail an override mounts the host's real resolver (`/run/systemd/resolve/resolv.conf`) because Docker's rewrite does not answer.

Logs: `agent/logs.yaml` + `agent/vector.yaml` go in the same folder (included by `agent/compose.yaml`; on the forge they are
copied to `/opt/monitoring` and added with `COMPOSE_FILE=compose.yaml:logs.yaml`). `.env` also needs `KONBI_HOST` (mail, dev, forge) and
`LOGS_TOKEN`. Caddy lets `POST /vue/ingest/insert/jsonline` through with that bearer token, and `/vue/api/logs` with a valid Beszel sign-in.

The machines' addresses, country and provider shown in the page come from `/opt/monitoring/private/machines.json` on the forge
(`{"mail": {"ip", "ipv6", "city", "country", "org", "timezone", "hostname"}, …}`, written by hand, not in git), served at
`/vue/api/machines` to a signed-in user only.

**Never run the Docker socket proxy in host network mode.** It listens on every address and its read API shows the containers'
environment, secrets included. It is published on `127.0.0.1` only. After any change: `ss -ltn | grep 2375` must show `127.0.0.1`.

Versions are pinned in both `compose.yaml` files; upgrade by changing the tag, after reading the release notes.

A server's own dashboards join the bar through `view/extra.json` (`[[id,title,icon,url]]`, a path on the same host), kept on that server and not in this repository.
