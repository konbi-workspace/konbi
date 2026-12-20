# Users & groups: accounts and groups, inside the webmail (bulwark-admin)

Status: 2026-12-02: version 0.3 works for people, groups, defaults and the journal, with the account, mailbox, Drive and Photos steps; the link is shown to the administrator (no mail from the stack yet); quotas are recorded, not enforced; no 30-day delete job. Specification of 2026-12-02. Decided by lip the same day: a plugin in the webmail, an
invitation by mail, and creating a person sets up everything (mailbox, aliases, quota, Drive,
Photos, groups), with disable, delete and reset.

## Goal

Today an administrator makes every account by hand (LLDAP's own admin page, then scripts).
**Admin** is an app of the webmail, in the menu bar for members of `lldap_admin` only, where
the server's administrator creates a person and everything they need exists when the person
first signs in, and later changes, disables or deletes them. It is the first step to opening
the server to test users; it is not self-registration.

Design comes first: the screens follow Bulwark's (list with a reading pane as Drive and Mail,
the ui-kit, Tabs for long forms, phone layout), and are shown to lip before the service behind
them is finished.

## Screens

1. **People** (list, reading pane on the right): name, username, address, groups, state (invited,
   active, disabled), storage used. Filter box; filters by group and state. "Invite someone".
2. **Invite someone** (dialog): first name, last name, username (suggested, checked free),
   the person's outside email address (where the invitation goes), groups (checkboxes with a
   short explanation of each), extra addresses (aliases), mailbox quota, Drive quota,
   Photos quota. Defaults come from **Defaults** (below). Nothing is created until "Send
   invitation".
3. **A person** (reading pane): tabs **Account** (names, outside address, state, last sign-in,
   resend the invitation, send a password reset, disable/enable), **Access** (groups, aliases),
   **Storage** (quotas and use of mail, Drive, Photos; change), **Danger** (delete).
4. **Groups**: the groups, their members, and the shared folder and album each makes (read-only
   here; made in LLDAP). Create a group; add or remove members.
5. **Defaults**: default groups, quotas, the invitation's text, how long an invitation lasts.
6. **Journal**: who did what and when (every change from this app), last 500 entries.

English and French (0.7.0); no German yet.

## Groups (0.6.0, 2026-12-04)

Asked by lip: better user and group management, and a new name (**Users & groups**; the plugin
id stays `admin`). This replaces the read-only Groups screen above.

- List with a pane: **Members** (remove; pick several people and add them), **Addresses** (the
  group's address and up to 5 others), **Settings** (rename; delete, with the name typed).
- Built in: `mail`, `files`, the team (`TEAM_NAME`) and `lldap_*` can't be renamed or deleted.
  `mail`, `files` and `lldap_*` have no address; the team's main address is fixed.
- **Rename:** the shared folder gets the new name on the same directory (no file moves), the album
  is renamed. Share links made from the folder stop working; a folder someone had moved returns to
  the top of their Drive.
- **Delete:** files are kept under a `retired-<name>-<time>` folder in SFTPGo, mounted by nobody;
  the album stays, no longer a group album, shared as it was. A name with a folder or album left
  under it can't be taken by a new group.
- A person's **name** and **outside address** are edited on the Account tab.
- Service: `infra/stack/sftpgo-hooks/admin_groups.py`.

## Home > Administration (0.10.0, 2026-12-14)

Asked by lip: "dans la home, une section administration avec déjà ce MFA", then "admin de
stalwart aussi et de sftpgo". For administrators only, the plugin gives the webmail pages with
`admin: true` (webmail konbi106): Home lists them in an **Administration** section under the apps,
nowhere else.

**Since 0.17.0 (lip, 2026-12-19)** the section has one tile, **Accounts** (users and groups). The
second factors' page keeps its code but has no tile (the section was off
from 2026-12-15). Its page in Settings is gone since 0.19.0.
**Since 0.21.0** there are also tiles for the **Mail server** (0.20.0, no link to Stalwart's console)
and the **File server** (no link to SFTPGo's); both consoles are closed by the stack. Only the second
factors' page has no tile. The server's backup is a fourth tile, given by `bulwark-backup`.

- **Users & groups** (0.13.0, 2026-12-15, lip: "put the user and group module in the admin section
  of home"): first in the section; it left Settings. The credits sit at the foot of Defaults.
  The invitation link is shown every time one is made (invite, send a new link), also when it
  was mailed: only its hash is kept, so this is the only time it can be seen.
- **Second factor** (`ui/second-factors.js`): each person, what they have (authenticator app
  since, last used; number of security keys) or "At next sign-in"; **Reset** (asked twice)
  removes the app and keys, journaled. `GET /admin/second-factors`,
  `POST /admin/people/<uid>/second-factor/reset {confirm: uid}` (stack `admin_mfa.py`).
- **Mail server** (0.11.0, 2026-12-15; `ui/mail-server.js`, stack `admin_mail.py`): lip asked
  "integrate mail server and sftpgo config with bulwark theme, don't show entreprise options".
  A page of its own, side menu (tabs under 760 px) shared with File server (`ui/server-page.js`):
  - *Overview*: host, each domain (receives mail, what Stalwart keeps itself: DNS, DKIM,
    certificates; name+tag@; its DNS records), certificates (warned 3 weeks before the end),
    counts; at the foot, a link to Stalwart's console for anything else.
  - *Outgoing queue*: each recipient's status; **Try now**, **Give up** (asked twice).
  - *Anti-spam*: on/off, strictness lenient 8 / balanced 5 / strict 3, refuse from 15, greylist
    30 min, trust contacts / replies, learn; **Update the spam rules** (a Stalwart task).
  - *Security*: automatic bans (wrong passwords, relaying/unknown addresses, scans: per day,
    0 = never) and how long a ban lasts; blocked addresses (by hand, 1–365 days or for ever) and
    never-banned networks.
  - *Reports received*: DMARC and TLS summaries.
  - Hidden on purpose: everything of Stalwart's Enterprise edition (licence, tenants, archiving,
    AI spam, alerts, metrics and trace history, cluster), storage, listeners, directory/OIDC,
    branding. No server log (none is kept). Per-person blocked senders stay in Mail's settings.
  - Through Stalwart's management JMAP (`x:<Object>/...`) as service account `mail-admin`
    (LLDAP, `MAIL_ADMIN_PASSWORD`), given only the `sys*` permissions these need
    (`setup-stalwart.sh`). `GET/POST /admin/mail/...`; changes are journaled.
- **File server** (0.12.0, 2026-12-15; `ui/files-server.js`, stack `admin_files.py`): *Connected
  now* (protocol, since, transfers; **Cut off**), *Space* (biggest first, limit, last sign-in),
  *Network folders* (named as in Drive; **Test** waits for the SSH greeting, so a reverse tunnel
  open with nobody behind says "No answer"), *Shared folders* (from the directory, read only),
  *Watched addresses* (SFTPGo's defender; **Forgive**). Accounts and folders stay made from the
  directory; nothing here creates them. At the foot of *Connected now*, a link to SFTPGo's
  console. `GET /admin/files/...`, `DELETE .../connections/<id>`, `.../blocked/<id>`,
  `POST .../folders/<name>/test` (SFTPGo's admin REST API).
- Not yet: Memos (no public address), the reverse SSH tunnels.

## What "create a person" does (in this order; each step can be retried)

1. LLDAP: the person (uid, email = `<uid>@<mail domain>`, names, groups, aliases in the
   `mailAlias1..5` slots, the outside address in a new attribute `inviteEmail`).
2. Stalwart: the mailbox now (not at first use), with the quota and the aliases.
3. SFTPGo: the Drive user, with its quota and its group folders (`sftpgo-hooks`).
4. Immich: the Photos account, with its quota (no sign-in of its own).
5. The directory and the team address book (`sync-directory.py`'s work for this person).
6. The invitation: a one-time link (valid 7 days, one use) by mail to the outside address,
   sent by Stalwart from `no-reply@<domain>`. The link opens Authelia's password page; the
   password is set there, the person is then signed in.

A failed step is shown on the person ("Drive account: failed, retry") and never leaves a
half-made person invisible. "Retry" runs the missing steps only (every step is idempotent).

Disable: LLDAP account disabled, sessions and app passwords ended, SFTPGo and Immich accounts
disabled; data kept. Enable reverses it. **Delete**: asks for the username typed, then removes
the accounts; the data (mail, Drive files, photos) is kept for 30 days in a "deleted" state
and then removed by a nightly job, unless "delete now" is chosen. Reset: one-time link by mail
as the invitation.

Since 0.8.0 (asked by lip): the service sends the invitation by itself, from `no-reply@<domain>`, with the
administrator as Reply-To; also on "Resend", "Enable" and a "Retry" that completes a person. Only when it
can't be sent (or no `MAILER_PASSWORD`) is the link shown, to be sent by the administrator.

## Where the code lives

- **Plugin** `bulwark-admin` (this repository): the UI, as the other plugins; no secret in it.
- **Service** `admin-service` (infra/stack/admin-service, its own container, port 8005): the
  only place that holds LLDAP's admin password, Stalwart's management credentials, SFTPGo's and
  Immich's admin keys. It is not part of `sftpgo-hooks` (whose break-in must not give these
  away), see issue 28.
- **Keys:** the same scheme as Drive's (`provision.py`): Bulwark gives each person a key, named
  for the plugin purpose (`admin`), sent through Bulwark's proxy; the service finds the person
  from the key. **On every call it asks LLDAP whether that person is in `lldap_admin`** (never
  trusts the key alone, never caches longer than 60 s). The key opens `/admin/*` routes only
  (`key_routes.py`).
- The plugin is installed by `install-plugins.py` and **enabled only for `lldap_admin`**
  (Bulwark's per-group plugin policy; if it can't do that, the plugin shows nothing to others
  and the service refuses them anyway).

## Security

- An administrator account can create people who can read mail: it needs the second factor.
  Authelia's policy for the webmail's Admin routes requires 2FA (as `ldap.`).
- Every change is in the journal (who, what, when, from which address), written before the
  change; the journal is append-only in the service's volume.
- Rate limit: 30 changes a minute per administrator, 20 invitations an hour.
- No password is ever shown to the administrator, or stored: the person chooses it. No
  invitation link is shown in the list after sending; "resend" makes a new one and cancels the old.
- A username may not be one of the reserved ones (`admin`, `root`, `postmaster`, `webmaster`,
  `info`, `abuse`, `noreply`, `no-reply`, service accounts) or an existing alias or group address.
- The last administrator can't be disabled, deleted or removed from `lldap_admin`.

## Needed first (other issues)

- **Mail from the stack** (infra: Authelia and the service send through Stalwart as
  `no-reply@`): password reset and the invitation depend on it. Today Authelia writes its codes
  to a file.
- **Stalwart's management API** used with a dedicated principal (not the master password) that may
  create and change accounts and quotas only.
- Quotas: how Stalwart (per account), SFTPGo (per user) and Immich (per user) are set, one
  function each (`quota.py`), tested against the three.

## Order of work

1. This spec; issue; the screens as a mock-up in the webmail for lip's judgment (People, Invite,
   A person), with fake data.
2. `admin-service`: LLDAP steps and the journal, tests (`tests/test_admin_service.py`).
3. Mailbox, Drive and Photos steps with quotas.
4. Invitations and reset by mail (needs mail from the stack).
5. Disable, delete (30 days), the nightly job.
6. Groups, Defaults, Journal screens; German and French; README, wiki decision, e2e test.

## Open questions

- Is the outside address kept after the person has signed in (for recovery), or dropped? (Advice:
  kept, it is what a reset is sent to.)
- Quotas by default: mail 2 GB, Drive 5 GB, Photos 5 GB? (The VPS has 40 GB disk, 27 free.)
- Invitation text: konbi's, in the administrator's webmail language (en, fr, de; since 0.8.0). The page
  behind the link and the reset mail follow the reader's browser.
