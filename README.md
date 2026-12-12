# bulwark-account

Your picture and your password, in the webmail's Settings (with `MANAGED_ACCOUNTS`, the picture sits
on Account and the password on Security). The service is `admin-service` of the konbi stack, with a
key that opens one's own account only:

- `POST /account/password`: checks the current password, limits tries (5 in 10 minutes), sets the new
  one in LLDAP, the directory Authelia, Stalwart and SFTPGo all check.
- `GET|POST /account/avatar`: one's picture, a JPEG of 256 x 256 kept in LLDAP's `avatar` attribute.
- `GET /account/avatars`: the pictures by address, for the webmail's avatars (`onAvatarResolve`,
  hence the `email:read` permission). With `DIRECTORY=private`, only those of one's groups.

Build: `npm install && npm run package`.
