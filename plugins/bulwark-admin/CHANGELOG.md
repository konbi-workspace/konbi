# Changelog

## 0.21.0

- A tile for the **File server** (SFTPGo), its page following the interface guide. The link to SFTPGo's own console is gone.

## 0.20.1

- The credits have the page's margins.

## 0.20.0

- A second tile in Home > Administration, **Mail server**, its page following the interface guide. The link to Stalwart's own console is gone.

## 0.19.0

- The page in Settings is gone: Users & groups is opened from Home > Administration > Accounts.

## 0.18.0

- Users & groups follows konbi's interface guide: a side menu, one header with the search and the main button, an address for each view, person and group, and a person or group on one page without tabs.

## 0.17.1

- The page opened from Home was blank. It draws now.

## 0.17.0

- Home > Administration is back, with one tile, **Accounts**, that opens Users & groups. The second factors and server pages have no tile.

## 0.16.0

- A new **Apps** tab: administrators turn an app on or off for the whole team, from the webmail. Nothing is deleted; the Users & groups and account plugins can't be turned off.

## 0.15.0

- The **Services** tab in Settings is gone: its only key (TMDB) served Events, which was removed.

## 0.14.1

- A person's last sign-in is shown again: it comes from Authelia's log (their last password sign-in), formatted in the webmail's language.

## 0.14.0

- Settings: a second tab, **Services**, where administrators enter the keys of outside services (the film database for Events). Keys stay on the server and are never shown again (`admin_services.py`).

## 0.13.2

- Home > Administration switched off for now (HOME_ADMINISTRATION in src/index.js): no page is registered there. Users & groups stays in Settings.

## 0.13.1

- Users & groups is back in Settings (lip: gone from there, and its Administration page stayed blank); it is still in Home > Administration.

## 0.13.0

- Users & groups moved from Settings to Home > Administration, first in the list; the credits sit at the foot of Defaults.
- The invitation link is shown to the administrator every time one is made, also when it was mailed (it is shown only then: only its hash is kept).

## 0.12.1

- File server: network and shared folders go by their name in Drive.

## 0.12.0

- Home > Administration > File server: a page of its own in place of the link to SFTPGo's console. Who is connected now (cut someone off), each person's space, network folders with a test that tells a silent tunnel from a server that answers, shared folders, and the addresses the defender watches or bans (forgive one). The console stays one link away.
- The mail and file server pages share their layout (side menu, tabs on a phone).

## 0.11.0

- Home > Administration > Mail server: a page of its own in the webmail's look, in place of the link to Stalwart's console. Overview (domain, what the server manages itself, certificates, counts), outgoing queue (try now, give up), anti-spam (strictness, refusing the most suspicious, delaying unknown senders, trust, learning, updating the rules), security (automatic bans, blocked and never-banned addresses), reports received (DMARC, TLS). Nothing of Stalwart's Enterprise edition. The console stays one link away, at the foot of the overview.

## 0.10.0 (2026-12-14)

- Home > Administration (webmail konbi106), administrators only: Second factor (who has an authenticator app or security keys, reset for a lost phone), then the mail and file servers' consoles in a new tab.

## 0.9.0 (2026-12-10)

- Credits in Settings: the software this app is built on, with licences and sources.

## 0.8.0 (2026-12-04)

- **The invitation is sent by itself** to the person's outside address (and again with "Resend the invitation"); replies come to you. The mail is in your webmail's language (English, French, German); the page behind the link, and the "forgot my password" mail, follow the reader's browser. The link is only shown when the mail couldn't be sent, to send it yourself. Needs konbi's stack with its `no-reply` account.

## 0.7.0 (2026-12-04)

- French: every text of the app.

## 0.6.0 (2026-12-04)

- The app is now **Users & groups**.
- Groups: create, rename and delete them, add or remove several members, give them an address and other addresses. Needs the stack's Admin service of the same date.
- A person's name and outside address can be edited.

## 0.5.1 (2026-12-04)

- The admin setting's label names no brand.

## 0.5.0 (2026-12-02)

- One space for mail, files and photos together (5 GB by default), set per person and in Defaults. Storage shows what is used (files and photos; mail is not counted yet) and the servers' limits follow every few minutes.

## 0.4.0 (2026-12-02)

- The invitation is the administrator's own message: "Write the invitation" opens the webmail's composer with the text and the link, addressed to the person's outside address, and the administrator sends it from their own address. The link can still be copied.

## 0.3.0 (2026-12-02)

- It works: people, groups, defaults and the journal come from the Admin service (infra stack, admin-service). Inviting makes the account, the mailbox, Drive and Photos accounts and a one-time link, shown once; disable, enable, delete, groups, addresses, limits.

## 0.2.1 (2026-12-02)

- Journal: search, filter by kind of change, days as headings, an icon and a badge per entry, empty state, and a note that entries are written first and can't be edited.

## 0.2.0 (2026-12-02)

- A page in Settings (under Add-ons), listed only for administrators, instead of an entry in the menu bar. Needs webmail konbi28.

## 0.1.0 (2026-12-02)

- The screens with sample data: People (list, a person with Account, Access, Storage and Danger, invitation form), Groups, Defaults, Journal.
