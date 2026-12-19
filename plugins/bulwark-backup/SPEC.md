# Backups: specification

**Goal.** Each person has an encrypted copy of their data on a server they choose, without
leaving the webmail. An administrator also has one of the whole server.

1. **Who.** Everyone with a mail account. Each sees only their own backup (Settings); `lldap_admin` also the server's, in Home > Administration.
2. **What.** One's own: mail (.eml, by mailbox), contacts (.vcf), calendars (.ics), Drive and
   Photos. Not: shared folders and books, the Vault. The server's: the stack's nightly export
   (BACKUP.md) with the Drive and Photos files.
3. **Destination.** One per backup: SFTP (that backup's own key to add there; the destination's
   key shown, then pinned) or S3-compatible storage. Only servers on the Internet, except for
   administrators and the names in `BACKUP_PRIVATE_HOSTS`. Replacing it leaves the old data.
4. **Schedule.** Daily, with days, weeks and months kept; back up now. One backup runs at a time.
5. **Looking inside.** The history, its folders, files up to 25 MB to download.
6. **Recovery key.** One per backup; asked for until downloaded.
7. **Not in this version.** Restoring in place, several destinations, network disks (SMB),
   mail when a backup fails, deleting backups, using an existing repository.
