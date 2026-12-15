# bulwark-tags

An app of its own that lists, for each tag, its files, mails, events and memos; and the tags in a panel beside every app of the konbi webmail: beside Mail and the apps' pages (opened
from the rail at the right edge), and beside Calendar, Contacts, Files and Settings.

- The tags are those of **Drive** (kept by the Drive service, `infra` `stack/sftpgo-hooks/tags.py`).
- A tag unfolds to what carries it: Drive's files and folders, mails, calendar events (six months either
  side of today) and memos that name it (`#name`). Each opens in its app.
- The event open in Calendar is tagged from the panel (a keyword on the event).
- A tag is renamed, recoloured or deleted from the panel. Deleting it keeps what carried it.
- In Mail, the open message is tagged from the panel. It gets a label of its own mailbox named and
  coloured after the tag, so Mail shows it like any label. A label is not renamed or removed when
  the tag is.
- A tag gathers, it never gives access.

Its server keys are `tags/service` and `tags/memos`. Needs the webmail konbi76 or later. Desktop and tablet; a phone has
no side panel.

`npm test`, `npm run package`.
