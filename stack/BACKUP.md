# Backup and restore

The stack prepares a read-only export on the application server. A separate backup server fetches
it over SFTP and encrypts it in its Restic repository. The stack does not push data or store the
backup server's private key. The export contains secrets, so protect the backup-server key and keep
the Restic repository encrypted.

## What is backed up

| SFTP path | Contents | Preparation storage |
|---|---|---|
| `files/immich-data/` | Immich photo originals and application data | Read-only bind mount of the live volume; no second copy |
| `files/sftpgo-data/` | Drive files | Read-only bind mount of the live volume; no second copy |
| `stalwart/` | Stalwart RocksDB store | `.sst` and `.blob` files are hard linked; changing files are copied. A temporary check copy/export uses scratch space on the application server and is removed afterward. |
| `ram/db/immich.sql` | PostgreSQL `pg_dumpall` | tmpfs (memory) |
| `ram/volumes/` | Small volumes (among them Syncthing's key and `config.xml`, which hold the server's device ID: without them every device must be added again; its index is left out and rebuilt) and SQLite databases for Authelia, LLDAP and SFTPGo | tmpfs; SQLite is captured with SQLite's online backup API and checked with `integrity_check` |
| `ram/stack/` | Deployed configuration, `.env`, secrets and Stalwart config | tmpfs; plugin ZIPs excluded because they are currently built separately |
| `ram/STATUS` | Last run result and UTC timestamp, or failure reason | tmpfs |

The tmpfs has a 512 MB limit. A reboot clears the prepared export in RAM until the next successful
run. The Photos and Drive data are exposed read-only in place, so a second copy is not made on the
application server. Stalwart's check uses hard links for immutable files and temporary disk space
for changing files and the export; this space is cleaned up after the check. Nothing is stopped
during the backup.

## Configure the application server

Run once as root on the stack server, from the deployed stack directory. Pass the backup server's
public SSH key. Restrict it to the backup server's source address with an OpenSSH `from="..."`
key option when that address is fixed.

```sh
cd ~/konbi/stack
sudo scripts/prepare-backup.sh 'ssh-ed25519 AAAA... backup-server'
```

The script creates the `konbi-backup` account, locks it into `/srv/backup`, and allows only
read-only SFTP with public-key authentication. It installs mounts in `/etc/fstab` and a systemd
timer that runs nightly at 03:00 in the server's local timezone, with up to five minutes of delay.
Set the server timezone deliberately (UTC is recommended) and schedule the pull at least 15 minutes
after the timer. The timer does not fetch data; it prepares the export for the other server to pull.

Run the first preparation and check its status:

```sh
sudo systemctl start konbi-backup
sudo cat /srv/backup/ram/STATUS
sudo systemctl status konbi-backup
sudo journalctl -u konbi-backup --since today
```

The status must begin with `ok ` and have a recent UTC timestamp. `failed: ...`, a missing status,
or an old timestamp means the export is not current. After a reboot, expect it to stay absent until
the timer's first successful run. Check that both data mount paths are mounted read-only and that
`konbi-backup.timer` is active.

## Configure the backup server

Configure its SFTP source with the application server address, user `konbi-backup`, the matching
private key, and remote folder `/` (the SFTP chroot). Schedule the pull at least 15 minutes after
03:00 in the application server's timezone (03:15 UTC if the server uses UTC), so the nightly
preparation has time to finish. For Zerobyte, use an SFTP volume and a Restic-backed
encrypted repository. Exclude Immich's regenerable `files/immich-data/thumbs`,
`files/immich-data/encoded-video`, and `files/immich-data/backups` paths. Monitor `ram/STATUS` and
alert if it is missing, stale, or does not start with `ok `; a successful SFTP connection alone
does not prove that the latest preparation succeeded.

### Zerobyte in an LXC container

Mounting an SFTP volume needs FUSE. Without it Zerobyte answers `fuse: device not found`. Enable it
for the container from its host (Proxmox: `pct set <id> --features nesting=1,fuse=1`, keeping the
features already there, then stop and start it) and install `sshfs` inside. With Docker instead, give
the container `cap_add: SYS_ADMIN` and `devices: /dev/fuse`.

In the volume, skip nothing of the host key check: fill Known Hosts with the application server's
line (`ssh-keyscan -t ed25519 <host>`, compared with the server's own `/etc/ssh/ssh_host_ed25519_key.pub`).
The SFTP side is a **volume** (the source). The repository, where Restic writes, is on the backup
server's side: this account is read only.

The copy in `ram/stack/` includes `.env` and secrets. Confirm that the remote repository is
encrypted, limit access to it, and keep its recovery key separately. Define and document retention
on the backup server; the application-server scripts do not impose a retention policy.

## Forgejo (build server)

`../dev/backup/prepare.sh "<public key>"` (once, as root, on the build server) sets up the same kind
of read-only SFTP account for Forgejo only: a nightly copy at 02:30 UTC in `/srv/backup/data`
(`forgejo/`, `forgejo-db/gitea.db`) with `/srv/backup/STATUS`. Run it again after changing
`dev/backup/backup.sh`. No restore of it has been tried.

## Restore coverage

On 2026-12-02, a pull over SFTP was restored to throwaway containers on the build server, with no
network access. The downloaded 243 files matched the source checksums. The following components
were checked:

- Immich PostgreSQL: the SQL dump loaded into an empty database; the restored sample had five
  users, two assets and one album. PostgreSQL reported expected `immich` role/current-user notices.
- Authelia, LLDAP and SFTPGo SQLite databases: all passed `integrity_check`; sample account,
  group and second-factor records were present.
- Stalwart: the restored store started in recovery mode, exported successfully and served JMAP;
  the sample domain, seven accounts and nine messages (including a full message read) were present.

This validates several backup artifacts, not a complete disaster recovery. The entire stack has
not been booted from restored data, the content of Drive and Photos files was not opened beyond
checksums, and restore time has not been measured. Container images and plugin ZIPs are not in this
backup; they must be recovered from the matching build or release artifacts. Treat a full restore
rehearsal as a release gate before storing important data.

## Restore outline

Restore to a new or disposable server. Do not overlay a running stack. Keep the encrypted backup
and original server intact until service checks pass.

1. Prepare a clean server with `scripts/prepare-server.sh` and restore the matching `ram/stack/`
   configuration, including `.env` and `secrets/`. Recover the exact container image and plugin
   ZIP versions separately; this repository's plugin artifacts are not yet published through the
   immutable Forgejo release path.
2. Run `scripts/up.sh` to create the named volumes, then stop the stack before copying data into
   them. Preserve file ownership; Stalwart's store must belong to its service user (UID 2000).
3. Restore `stalwart/` to `konbi_stalwart-data`, `files/immich-data/` to
   `konbi_immich-data`, and `files/sftpgo-data/` to `konbi_sftpgo-data`. Restore each directory
   under `ram/volumes/<name>/` into its matching `konbi_<name>` volume.
4. Start PostgreSQL and load `ram/db/immich.sql` into its empty database using the Immich database
   account. Start the rest of the stack.
5. Check Authelia sign-in and second factor, LLDAP users/groups, mail send and receive, Drive file
   read/write, Photos browse/upload, WebDAV, and public/admin routing. Record elapsed recovery time
   and any manual steps; fix the runbook before calling the rehearsal complete.

The outline is not a substitute for an end-to-end rehearsal. In particular, confirm the correct
Docker Compose project/volume names, ownership and database restore commands against the target
release before using it during an incident.
