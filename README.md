# bulwark-backup

The server's backups inside Bulwark (konbi), in SECU, for administrators.

It needs the konbi stack: Zerobyte keeps the backups and `backup-service` answers this plugin
(stack README, "Backups"). The webmail needs `backup/service` in `PLUGIN_PROVISION`, with its own secret.

    npm ci && npm test && npm run package     # bulwark-backup.zip

AGPL-3.0-only.
