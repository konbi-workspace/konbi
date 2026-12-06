# Contributing to konbi webmail

konbi webmail is the web client of the [konbi](https://konbi.cc) stack. It is a definitive fork of Bulwark Webmail: we do not send our changes upstream, and we do not follow upstream's contribution rules or documentation for deciding what belongs here. Bug reports, ideas, translations and patches are welcome all the same; this file says how to propose them.

## What fits

konbi webmail is the front door of a small, self-hosted stack, so a change fits when it serves that stack:

- It is built for [Stalwart](https://stalw.art/) over JMAP. Other backends are not a goal.
- Core is what most people expect from a mail, calendar, contacts and files client. Everything else (Drive, Photos, administration, anything tied to another service) belongs in a **plugin**, in its own repository, not in core.
- New behaviour gets one good default. If installations really need different behaviour, add an admin setting, not a per-user toggle. konbi installs are tailor-made by whoever deploys them, so nothing here should hard-code a name, a domain or a password.
- Features must work at phone width.
- Keep it light: no new runtime dependency without a reason, and no extra traffic to outside hosts (see "Traffic to outside hosts" in the [README](README.md)).

Agree on the approach first, by mail to [info@konbi.cc](mailto:info@konbi.cc), before writing a change that is larger than about 500 lines (not counting locales and tests), adds a runtime dependency, or touches sign-in and sign-out, sessions, the HTML sanitizer, the plugin sandbox, outgoing-request guards or admin routes.

## Getting a development server

```bash
git clone https://forge.konbi.cc/konbi/konbi-bulwark.git
cd konbi-bulwark
npm install
cp .env.dev.example .env.local   # built-in mock JMAP server, no mail server needed
npm run dev
```

## Before you propose a change

```bash
npm run typecheck && npm run lint && npx vitest run
```

`tsc` and `next build` need a lot of memory. Give Node 6 GB (`NODE_OPTIONS=--max-old-space-size=6144`) and run one heavy job at a time. `npm run test:integration` runs the end-to-end tests against a real Stalwart in Docker; see [`integration/README.md`](integration/README.md).

Conventions:

- Commit messages for konbi's own changes start with `konbi:` and say what changed for the user, in one line. That prefix is how `git log --grep '^konbi'` lists what differs from the project we forked.
- Changes are small, tested and described. A bug fix comes with a test that fails without it.
- UI text goes through the translation files in `locales/`; English is the source.
- Where a change affects installation or configuration, update [`.env.example`](.env.example) and the README with it.

You can use AI tools for your contributions. The same standard applies whoever or whatever wrote the change: you have to understand it, and it has to pass the checks.

## Licence

By contributing, you agree that your contributions are licensed under the terms in [LICENSE](LICENSE): AGPL-3.0-only, including the additional permission that file carries about distributing apps built from this code through app stores.

## Where to write

- **Questions, bugs and ideas:** [info@konbi.cc](mailto:info@konbi.cc), with the version from Settings and what you did, expected and saw.
- **Security vulnerabilities:** report them **privately** to [info@konbi.cc](mailto:info@konbi.cc), never in a public place, and give us time to fix them before you talk about them.
