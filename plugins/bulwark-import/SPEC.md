# Mail import: specification

**Goal.** A person brings the mail they have at Gmail into their konbi mailbox, from the webmail,
without a terminal and without watching it run.

## Behaviour

1. **Who.** Everyone with a mail account, into their own mailbox only.
2. **Where.** Settings > Import mail. No app in the bar, no preferences.
3. **Source.** v1: Gmail over IMAP, with a Google app password (the page links to where it is made).
4. **Check first.** "Check" signs in to Gmail and shows messages and size per folder. Nothing is
   copied. "Import" is offered only if the size fits (see 9).
5. **What is copied.** Inbox, Sent, Drafts, then All Mail, in that order, so that a message lands
   in its most specific folder once. Not: Spam, Trash, Important, Starred. Dates and read state are kept.
6. **Destination.** `Import/<address>/{Inbox,Sent,Drafts,All Mail}`. Nothing outside `Import/` is
   written, and nothing is deleted on either side.
7. **Running.** In the background; the page can be closed. One import per person, one running on
   the server at a time, the others queued. Cancel keeps what was copied.
8. **Gmail's daily limit.** The import pauses at 2.3 GB in 24 h, or when Google cuts it, and resumes
   by itself. A network error or a restart of the service resumes too, without duplicates.
9. **Disk.** Refused if, after twice the announced size, less than 10 GB would stay free on the
   server. Paused if free space goes under 10 GB while running.
10. **What the person sees.** State (queued, running, paused until <time>, done, needs attention),
    messages and GB done of total, current folder. One mail when it is done, one if it needs them
    (app password revoked, disk full).
11. **The app password.** Encrypted at rest, passed to imapsync by file, never in arguments, logs or
    API answers. Deleted when the import is done or cancelled, and after 30 days in any case.

## Not in v1
Other providers (iCloud, OVH, any IMAP), OAuth (Microsoft 365), mbox / Takeout files, contacts and
calendars, mapping Gmail labels to konbi tags, continuous sync, deleting at the source.

## Design

- **`plugins/bulwark-import/`** (repo `konbi/konbi`): the settings page. Modelled on `bulwark-backup`,
  including how the person is identified to its service (signed provisioning, per-person key).
- **`stack/import-service/`** (repo `konbi/infra`): Python, standard library, image built on a pinned
  imapsync image. Owns the queue and the state (volume `import-service-state`) and runs imapsync as
  a child process.
- **Writing the mail.** New service account `import-writer` with Stalwart's `impersonate`, signing in
  over IMAP as `<person>%import-writer`, like `backup-reader` over JMAP. Hidden from the directory.
  The person never types their konbi password.
- **Network.** Outbound only to `imap.gmail.com:993`, certificate checked. The host is fixed in the
  service and cannot be given by the client. Destination is Stalwart on the stack's network.

API, all scoped to the signed-in person:

| | |
|---|---|
| `POST /check` `{address, password}` | folders with messages and bytes, free space verdict |
| `POST /import` `{address, password}` | creates and queues the import |
| `GET /import` | state and progress |
| `POST /import/password` `{password}` | new app password after "needs attention" |
| `DELETE /import` | cancels, deletes the stored password |

## Delivery

0. **Spike.** Done 2026-12-16, on a throwaway Stalwart 1.3.0 + LLDAP with the stack's plans. imapsync
   signs in as `<person>@<domain>%import-writer@<domain>` and appends into the person's mailbox: nested
   folder with `@` in its name, original internal dates, read state, a 45 MB message. Nothing lands in
   the writer's mailbox, a second run copies nothing, and without `impersonate` the sign-in is refused.
   A refused sign-in reaches imapsync as a closed socket, after 5 attempts: the service must check the
   destination sign-in itself before starting imapsync, and not retry a refusal (it would look like
   an attack to Stalwart, and could get the service's address blocked).
1. **Service** (infra): queue, check, run, pause/resume, password handling. Unit tests with a fake imapsync.
2. **Wiring** (infra): compose, secrets, Stalwart account, LLDAP seed, `install-plugins.py`, THIRD-PARTY (imapsync).
3. **Page** (konbi): the settings page, fr/en/de/es, desktop and phone.
4. **Release**: deploy on a mail server, `publish.sh` + `release.lock`, manual page in 4 languages, wiki decision.

## Done when

- A real Gmail account is imported from a phone, start to finish.
- Folder counts match Gmail's (minus cross-folder duplicates) and dates are the original ones.
- Killing the service mid-import, then starting it, finishes with no duplicate.
- A revoked app password shows "needs attention" and resumes after a new one is entered.
- After done or cancel, the app password is nowhere in the volume or the logs.
- A second person cannot see or affect the first one's import.
