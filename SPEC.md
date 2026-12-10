# Backups: specification

**Goal.** An administrator sees that the server is backed up elsewhere, and changes where and
when, without leaving the webmail.

1. **Who.** `lldap_admin`. Others don't see the app.
2. **What is backed up.** The stack's nightly export (BACKUP.md): mail, Drive, Photos, databases,
   settings and secrets. Zerobyte reads it, read only, and encrypts it (Restic).
3. **Destination.** One: SFTP (the server's own key to add there; the destination's key shown,
   then pinned) or S3-compatible storage. Replacing it leaves the old data where it is.
4. **Schedule.** Daily, with days, weeks and months kept. Back up now.
5. **Looking inside.** The history, its folders, and files up to 25 MB to download. An
   administrator can thereby read anyone's files in a backup.
6. **Recovery key.** Asked for until downloaded.
7. **Not in this version.** Restoring in place, several destinations, mail when a backup fails,
   deleting backups, using an existing repository.
