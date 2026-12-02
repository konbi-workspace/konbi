# bulwark-account

A Password page in the webmail's Settings (Add-ons): change your own password. The service
(`admin-service` of the konbi stack, route `/account/password`) checks the current password,
limits tries (5 in 10 minutes) and sets the new one in LLDAP, the directory Authelia, Stalwart
and SFTPGo all check. Build: `npm install && npm run package`.
