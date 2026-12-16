# konbi webmail

**konbi webmail** is the web client of the [konbi](https://konbi.cc) stack: mail, calendar, contacts, files, photos and chat behind one sign-in, in one browser tab, on a server you control. It talks to [Stalwart Mail Server](https://stalw.art/) over JMAP and is built to run beside the rest of the konbi stack (Stalwart, LLDAP, Authelia, SFTPGo, Immich and the editors), which is deployed from [`konbi/infra`](https://forge.konbi.cc/konbi/infra).

This repository is konbi's **main** one: the webmail itself and, in [`plugins/`](plugins/), the plugins that make it an app suite (Drive, Photos, Chat, Feed and the rest). It is a fork, and since the end of 2026 it is a **definitive** one. See [Where this comes from](#where-this-comes-from) for what that means and why.

<p align="center">
<a href="screenshots/konbi/mail-message.png"><img src="screenshots/konbi/mail-message.png" alt="Mail in konbi" width="100%"></a>
</p>
<p align="center">
<a href="screenshots/konbi/calendar-month.png"><img src="screenshots/konbi/calendar-month.png" alt="Calendar" width="49%"></a>
<a href="screenshots/konbi/drive-folder.png"><img src="screenshots/konbi/drive-folder.png" alt="Drive" width="49%"></a>
<a href="screenshots/konbi/chat.png"><img src="screenshots/konbi/chat.png" alt="Chat" width="49%"></a>
<a href="screenshots/konbi/home.png"><img src="screenshots/konbi/home.png" alt="Home, with every app" width="49%"></a>
</p>

## Contents

- [Where this comes from](#where-this-comes-from)
- [What konbi is for](#what-konbi-is-for)
- [What is different from the project we forked](#what-is-different-from-the-project-we-forked)
- [What it does](#what-it-does)
- [Plugins: Drive, Photos and the rest](#plugins-drive-photos-and-the-rest)
- [Installing](#installing)
- [Configuration](#configuration)
- [Traffic to outside hosts](#traffic-to-outside-hosts)
- [Sign-in and sign-out through Authelia](#sign-in-and-sign-out-through-authelia)
- [Where the source is](#where-the-source-is)
- [Development](#development)
- [Versions and releases](#versions-and-releases)
- [Documentation](#documentation)
- [Use of AI](#use-of-ai)
- [Reporting problems](#reporting-problems)
- [Licence](#licence)
- [Acknowledgments](#acknowledgments)

## Where this comes from

konbi webmail started as a copy of [Bulwark Webmail](https://github.com/bulwarkmail/webmail), which in turn grew out of [root-fr/jmap-webmail](https://github.com/root-fr/jmap-webmail). We are grateful to both: a fast, complete JMAP client with calendar, contacts, files, themes, 27 languages and a plugin system is years of work, and it is the foundation this project stands on.

From here on, konbi webmail is its own project:

- **We do not send pull requests upstream.** What konbi adds (single sign-in through Authelia, plugin keys handed out by the server, full-screen plugin frames, the way sign-out works, and more, listed below) fits the konbi stack and not necessarily a general-purpose webmail. Pretending otherwise would waste everybody's time.
- **The fork is final.** We will not rebase onto upstream, and we owe upstream nothing in return. We may read its release notes and take a fix when it helps us, as any user of free software may. When we do, the change goes through our own history and our own checks.
- **konbi is not affiliated with or endorsed by the Bulwark project.** The name, logo and website of that project belong to it. Where this repository still mentions it, for example in the licence notices, in code identifiers, in plugin names (`bulwark-sftpgo`) or in links to its documentation, it is to give credit or because renaming would break compatibility.

The full lineage and the preserved MIT notice are in [NOTICE](NOTICE). Every change konbi made, and its date, is in the Git history.

## What konbi is for

konbi is a small, self-hosted collaboration stack for people and teams who want to own their mail and files without running a zoo of services. The ideas behind it:

- **Sovereign.** Your mail, calendar, contacts and files live on a server you rent and control. konbi does not host anything for you; you bring the VPS and the domain.
- **Light.** The whole stack is meant to fit comfortably on a small server. The minimum we recommend is **4 GB of RAM**.
- **Open source.** Everything konbi writes is under the same licence as this repository (AGPL), and the source is offered to every user.
- **Tailor-made.** The brand name, the team and the identity are chosen by whoever installs it. "konbi" is the project's name, not something every installation has to wear.
- **One sign-in.** One account opens mail, calendar, contacts, files and photos. Signing out signs you out of all of it.

The webmail is the front door of that stack: it is the page people open every day.

## What is different from the project we forked

These are the main changes konbi has made so far. The detail, commit by commit, is in the Git history.

**Sign-in and sign-out**
- One sign-in by [Authelia](https://www.authelia.com/). The webmail does not ask for a second password; the login page is replaced by the single sign-in.
- One sign-out ends the Authelia session as well, and it does so *first*, so that another open tab cannot notice the sign-out and sign straight back in.

**Plugins**
- The server hands out each plugin's keys, so a plugin such as Photos receives each person's own Immich key without anyone pasting it.
- Plugin frames may go full screen (Drive's video player uses it).
- A theme's skin reaches the UI kit inside plugin frames, so a plugin looks like the rest of the page in any theme.
- A plugin's settings page appears in Settings only if the plugin says it has something to show. The webmail asks again a few times before hiding it, so a slow plugin does not lose its page.

**Home, the bar and the menus**
- A **Home** page lists every app (and, for administrators, an Administration section: people and groups, second factors, the mail and file servers' consoles). Each person chooses which apps sit in the app bar, on a computer and on a phone, in Settings > Bar and Home, and may open on Home instead of Mail. The choice follows the account.
- A plugin page can be **on Home only** (`homeOnly`), **for administrators** (`admin`), inside **Calendar** (Weather, Pomodoro, word search, appointments, events and the team's week), or take **dropped files** itself (`takesFiles`: Drive uploads what is dropped on its list).
- Side menus: the first level is words only, folded sections are remembered with the account, and a plugin can add its own sections.
- On a phone, a plugin page puts its title, back button, menu entries and buttons in the phone header; the bar keeps Mail, Home and a few apps.
- `j` and `k`, vi style, move through lists in Calendar and Contacts.

**Plugin API**
- A plugin may open another app's page, show a page over part of its own (`ui.showFrame`), tag calendar events with keywords, open a day, hear values stored from the account (`api.storage.onChange`), and add a tab of its keys to the shortcuts help.
- Requests a plugin makes through the proxy wait their turn past eight at once instead of failing.
- Plugin frames draw the app's thin scrollbars; what a plugin plays can be shown as the app's status (five small bars on a phone).
- Chat's meeting window, push notifications that say who wrote what, and the account's status entry come from the plugin API too.

**Settings**
- Settings shows only what the webmail owns. What the directory manages (passwords, sign-in, extra accounts, shared accounts, the list of addresses) is left out: it is LLDAP's and Authelia's (`MANAGED_ACCOUNTS`).

**Interface**
- Icons for Markdown and Excalidraw files, and one theme palette for every file type.
- On a phone, the floating action button is the same 56 px everywhere (Mail, Calendar, Contacts and Files), and the calendar's header is a single row, with the view picked from a menu under the date.
- Calendar, tasks and files headers have the plain background. Calendar's entries each have an icon colour, the small month calendar dots only the calendars shown, and the weather stands where the bell sits.
- No notification card and no install card of our own: nobody gets nagged. Web push stays available in Settings, and the browser's own install option keeps working.

**Build**
- The Docker build gets a 6 GB Node heap by default, as the build ran out of memory at about 4 GB.

## What it does

All of the following comes from the code base we forked and is part of what konbi ships.

- **Mail.** Threading, a unified inbox and cross-account views, full-text search, Sieve filters, S/MIME, templates and scheduled send.
- **Calendar.** Month, week, day and agenda views, recurring events, iMIP invitations and CalDAV subscriptions.
- **Contacts.** Several address books, groups, and vCard import and export.
- **Files.** Stalwart's JMAP file storage, with previews, sharing and folder upload. In the konbi stack, the Drive plugin adds SFTPGo-backed storage on top.
- **Everywhere.** Several accounts at once, 27 languages, themes, keyboard shortcuts, an accessibility section in Settings (screen reader, low vision, dyslexia, keyboard and motor, motion, and more), and installation as a PWA with web push.
- **Two editions.** The full edition runs as a Node.js server and adds the admin dashboard, OAuth, plugins and settings sync. The *Lite* edition is the same client as static files.

## Plugins: Drive, Photos and the rest

The webmail has a plugin system, and konbi uses it for everything that is not mail. The plugins are in this repository, one folder each under [`plugins/`](plugins/), each with its manifest, its sources, its tests and its own `LICENSE` (AGPL-3.0-only). Each ships as a zip that is installed through the admin API.

| App | Folder | What it adds |
| --- | --- | --- |
| Drive | [`plugins/bulwark-sftpgo`](plugins/bulwark-sftpgo) | Files and folders on SFTPGo, network folders, sync, previews, editors, a light audio and video player, dropping files on the page |
| Photos | [`plugins/bulwark-immich`](plugins/bulwark-immich) | Photos and albums on Immich |
| Photo editor | [`plugins/shared/photo-editor`](plugins/shared/photo-editor) | Turn, mirror, crop and adjust a picture, or make it smaller, in the browser, from Drive and from Photos; the original is never changed |
| Chat, Meetings, Memos | [`plugins/bulwark-chatto`](plugins/bulwark-chatto) | Rooms and messages on Chatto, video meetings on Jitsi, short notes on Memos |
| Feed | [`plugins/bulwark-news`](plugins/bulwark-news) | News and podcasts on Miniflux, sorted and translated on your server |
| Vault | [`plugins/bulwark-vault`](plugins/bulwark-vault) | Passwords on Vaultwarden, encrypted in the browser |
| VPN | [`plugins/bulwark-vpn`](plugins/bulwark-vpn) | Each person's WireGuard devices, with ad blocking |
| Backups | [`plugins/bulwark-backup`](plugins/bulwark-backup) | The nightly export and the backups of the server (Zerobyte) |
| Users and groups | [`plugins/bulwark-admin`](plugins/bulwark-admin) | People, groups, accounts and the servers' consoles, for administrators |
| Account | [`plugins/bulwark-account`](plugins/bulwark-account) | Each person's picture and password |
| Appointments | [`plugins/bulwark-booking`](plugins/bulwark-booking) | A public booking page, with a video meeting if wanted |
| Tags | [`plugins/bulwark-tags`](plugins/bulwark-tags) | One list of tags across files, mail, events and memos |
| Weather | [`plugins/bulwark-weather`](plugins/bulwark-weather) | A city's forecast on Home and on the calendar's days |
| Word search | [`plugins/bulwark-motsmeles`](plugins/bulwark-motsmeles) | A daily word search in Calendar |
| Pomodoro | [`plugins/bulwark-pomodoro`](plugins/bulwark-pomodoro) | A focus timer in Calendar |
| Events | [`plugins/bulwark-events`](plugins/bulwark-events) | Outings near you, from open data |

The folder names still start with `bulwark-` because that is the name of the plugin system they plug into. They were separate repositories until December 2026: their history is kept here (`git log -- plugins/bulwark-sftpgo`), and the old repositories are gone. The stack's `scripts/install-plugins.py` installs them from the zips these folders build.

The plugin system itself is documented upstream under "Extensions"; those pages describe the API konbi's plugins use. Where konbi differs (for example the keys handed out by the server, or the additions listed above), the code and this file are the reference.

## Installing

The supported way to run konbi is the whole stack: Stalwart, LLDAP, Authelia, Caddy, SFTPGo, Immich, this webmail and its plugins, with certificates, secrets, the directory of people and the plugins taken care of. You choose the brand name, team and domain when you install.

You need a server with **at least 4 GB of RAM**, running Debian 13, that can send mail out on port 25, and a domain whose DNS you control. Then, on the server, as your own user with `sudo` (not root):

```bash
curl -fsSL https://forge.konbi.cc/konbi/infra/raw/branch/main/install.sh | sh
```

The same command updates a server already installed. The guide, step by step, is at **<https://docs.konbi.cc/installation/>**; the stack itself is in [`konbi/infra`](https://forge.konbi.cc/konbi/infra). Each version is announced in the [releases](https://forge.konbi.cc/konbi/konbi/releases).

To run the webmail on its own against an existing Stalwart server, build and start it with Docker:

```bash
git clone https://forge.konbi.cc/konbi/konbi.git
cd konbi
docker build -t konbi-bulwark:local .
docker run -d -p 3000:3000 konbi-bulwark:local
```

Then open `http://localhost:3000`. A setup wizard asks for your Stalwart server and an admin password. The build needs about 6 GB of memory for Node (`--build-arg BUILD_HEAP_MB=<MB>` changes it). The stack takes the image from the `BULWARK_IMAGE` variable, so a release is a new, explicit image tag.

## Configuration

Most installs are configured on the first launch in the wizard and changed later in the admin dashboard. Environment variables are the better fit for read-only or immutable deployments. When both set the same key, the value saved in the admin configuration wins, and the environment variable only fills in what it leaves unset.

```env
JMAP_SERVER_URL=https://mail.example.com
APP_NAME=Your Webmail Name
```

[`.env.example`](.env.example) lists every variable with a comment. The ones konbi installations use most:

| Variable | What it does |
| --- | --- |
| `JMAP_SERVER_URL` | The Stalwart server the webmail talks to |
| `APP_NAME` | The name shown in the page title and the interface |
| `OAUTH_ENABLED`, `OAUTH_ONLY` | Turn on single sign-in; with `OAUTH_ONLY` the password form disappears |
| `OAUTH_ISSUER_URL`, `OAUTH_CLIENT_ID`, `OAUTH_CLIENT_SECRET` (or `_FILE`) | The OpenID Connect provider (Authelia in the konbi stack) |
| `OAUTH_END_SESSION_URL` | Where sign-out goes to end the provider's session |
| `SOURCE_CODE_URL` | The link to the corresponding source shown to users, required by the AGPL for a modified version. **Set it to your own copy of the source.** |
| `NO_THIRD_PARTY_TRAFFIC` | See [Traffic to outside hosts](#traffic-to-outside-hosts) |

## Traffic to outside hosts

A self-hosted webmail should not quietly talk to servers you did not choose. The code base we forked has a switch for this, and **konbi recommends turning it on**:

```env
NO_THIRD_PARTY_TRAFFIC=true
```

With it on, the webmail stops using the built-in outside hosts. The list is in `lib/outgoing-hosts.ts`, and it still includes the upstream project's hosts for version checks, anonymous telemetry (off unless you opt in), the web push relay, the extension marketplace and a connector service, along with a few public services (icons, translation, avatars). Each one belongs to somebody else and is outside konbi's control.

Be aware of what this means for features. Web push, for instance, goes through a relay unless you provide your own with `NEXT_PUBLIC_PUSH_RELAY_URL`. Replacing the remaining upstream hosts with konbi's own, or removing the features that need them, is on the to-do list; until then, this file and `lib/outgoing-hosts.ts` are the honest reference for what can leave your server.

## Sign-in and sign-out through Authelia

In the konbi stack, Authelia is the only place a person types a password. The webmail uses it as its OpenID Connect provider and does not show a login form of its own.

- **Signing in** redirects to Authelia and returns to the webmail, which then opens a JMAP session on Stalwart with the same identity.
- **Signing out** first ends the Authelia session through the webmail's own server route, then lands on Authelia's sign-out page, which comes back to the webmail. The order matters: if another tab noticed the sign-out first, it would sign straight back in on the still-valid Authelia session.
- The sign-out never blocks. If ending the session fails, Authelia's sign-out page tries again.

The code is in `lib/konbi/`, `components/auth/konbi-sign-in.tsx` and `stores/auth-store.ts`, with tests next to it.

## Where the source is

The AGPL requires that anybody using a modified version over a network can get its source. For konbi webmail, the corresponding source is this repository, published at:

**<https://forge.konbi.cc/konbi/konbi>**, plugins included (`plugins/`)

If you run a modified copy, set `SOURCE_CODE_URL` to wherever *your* source is. The default points to the upstream project's repository, which is not where konbi's changes are.

## Development

```bash
git clone https://forge.konbi.cc/konbi/konbi.git
cd konbi
npm install
cp .env.dev.example .env.local   # built-in mock JMAP server, no mail server needed
npm run dev
```

Checks:

```bash
npm run typecheck          # needs a large Node heap: raise --max-old-space-size
npm run lint
npx vitest run             # unit tests
npm run test:integration   # Stalwart in Docker + Playwright
```

The plugins have their own checks, in their folder (they are left out of the webmail's typecheck, lint, tests and Docker image):

```bash
git clone https://forge.konbi.cc/konbi/konbi.git
cd konbi/plugins/bulwark-sftpgo
npm install
npm test                   # the plugin's tests
npm run package            # builds bulwark-sftpgo.zip, the file the admin API takes
```

Notes for working on konbi:

- `tsc` and `next build` use a lot of memory. On a small machine, give Node 6 GB (`NODE_OPTIONS=--max-old-space-size=6144`) and run one heavy job at a time.
- A commit message says what changed, and where (`Drive 0.89.0: …`, `konbi: …`, `README: …`). Keep your changes small, tested and described so that the history stays readable.
- The stack of the code: Next.js and React, TypeScript, Tailwind CSS, Zustand, Tiptap, next-intl, Tabler Icons, and our own JMAP client (RFC 8620). Tests run on Vitest and Playwright.
- [`integration/README.md`](integration/README.md) describes the end-to-end tests against a real Stalwart.

## Versions and releases

Versions look like `1.22.2-konbi112`: the upstream version the code was last based on, followed by konbi's own build number. The upstream part stops moving now that the fork is final; the build number keeps counting. A release is an immutable image tag, and the stack deploys explicit tags, never `latest`. The release history of the base we forked is kept in [CHANGELOG.md](CHANGELOG.md); konbi's own changes are in the Git history.

## Documentation

- Installing, using and updating konbi: **<https://docs.konbi.cc>**.
- The konbi stack, its services, setup and backups: [`konbi/infra`](https://forge.konbi.cc/konbi/infra), in `stack/README.md` and `stack/BACKUP.md`.
- The upstream project's documentation at [bulwarkmail.org/docs](https://bulwarkmail.org/docs) still describes most of the webmail's behaviour (mail, calendar, contacts, settings, themes, plugins). It is not ours, it may drift from what konbi does, and where it disagrees with this file or the code, the code wins.
- [CONTRIBUTING.md](CONTRIBUTING.md) explains how to propose a change.
- [ACCESSIBILITY.md](ACCESSIBILITY.md) describes the accessibility settings.

## Use of AI

AI tools are part of how konbi is built. A change is held to the same standard whether a person or a tool wrote it: it has to be understood, reviewed, and pass the checks and tests before it is merged.

The webmail itself has no AI feature and does not send your mail, contacts, calendar or files to an AI service. If your Stalwart server classifies spam with a language model, the webmail shows the verdict, but the classification happens on your server.

## Reporting problems

- **Bugs and ideas:** write to [info@konbi.cc](mailto:info@konbi.cc) with what you did, what you expected and what you saw, including the version from Settings.
- **Security vulnerabilities:** report them **privately** by mail to [info@konbi.cc](mailto:info@konbi.cc), never in a public place, and give us time to fix them before you talk about them.
- Problems that are clearly in the upstream project's code and also affect its users are best reported to that project too, with the details of how to reproduce them there.

## Licence

[GNU AGPL v3 only](LICENSE). konbi's own changes are under the same licence. The licence file also carries an additional permission, inherited from the project we forked, about distributing apps built from this code through app stores. That permission is stated there, with its conditions, and is not konbi's to change.

Preserved attribution for the earlier MIT-licensed work in the fork lineage, the third-party fonts, artwork and data used here, and konbi's modification notice are in [NOTICE](NOTICE). The software the konbi stack deploys keeps its own licences, listed in [`konbi/infra`](https://forge.konbi.cc/konbi/infra) under `THIRD-PARTY.md`.

## Acknowledgments

- The [Bulwark Webmail](https://github.com/bulwarkmail/webmail) project and its contributors, for the client this is built from.
- [root-fr/jmap-webmail](https://github.com/root-fr/jmap-webmail/) and [@ma2t](https://github.com/ma2t), for the groundwork the project before it was built upon.
- [Stalwart Labs](https://stalw.art/), for a mail server that does JMAP properly.
- The authors of Authelia, LLDAP, SFTPGo and Immich, whose software the rest of the stack is made of.
