# Restore rehearsal (tooling)

What was used on 2026-12-08 to boot the whole stack from a pulled export (see `stack/BACKUP.md`,
"Restore rehearsal"). Run it on the build server, never on the production one.

1. Pull the export over SFTP with the backup key (`get -R files`, `get -R ram`, `get -R stalwart`) into a
   scratch folder; `chmod -R a+rX` its `ram/stack/` (the pull keeps your umask, and the containers run as other users).
2. Copy `ram/stack/` aside, empty `CLOUDFLARE_API_TOKEN` in its `.env`, add `compose.restore.yaml` (every network
   is internal: no mail out, no ACME, no DNS publishing; nothing published) and put `{ local_certs }` at the top of
   `caddy/Caddyfile`. Load the images of the server's release (`docker save` there, `docker load` here).
3. `restore-volumes.sh` copies the pull into the volumes of project `konbi-restore` with the ownership the server has.
4. `docker compose -p konbi-restore ... up -d immich-db`, load `ram/db/immich.sql` (`psql -U immich -d postgres -f`: two
   errors, "role immich already exists" and "current user cannot be dropped", are expected), then `up -d`.
5. Copy Caddy's local root (`/data/caddy/pki/authorities/local/root.crt`) to the path named in `compose.restore.yaml`
   and `up -d` again so that SFTPGo, the webmail and Immich trust it.
6. Give the test person a throwaway password in the restored directory (`lldap_set_password`), put it in
   `checks/testpw`, list the assets (`id,checksum,originalPath`) in `checks/assets.json` and
   `checks/immich_admin`, then run `check.py` in a container on the restore network.
7. Take it all down (`down -v`) and delete the pull and the copied `.env`: they hold the server's secrets.
