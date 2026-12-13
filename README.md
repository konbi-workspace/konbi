# bulwark-tags

Tags in a panel beside every app of the konbi webmail: beside Mail and the apps' pages (opened
from the rail at the right edge), and beside Calendar, Contacts, Files and Settings.

- The tags are those of **Drive** (kept by the Drive service, `infra` `stack/sftpgo-hooks/tags.py`).
- A tag unfolds to what carries it: Drive's files and folders, and mails. Each opens in its app.
- In Mail, the open message is tagged from the panel. It gets a label of its own mailbox named and
  coloured after the tag, so Mail shows it like any label. A label is not renamed or removed when
  the tag is.
- A tag gathers, it never gives access.

Its server key is `tags/service`. Needs the webmail konbi74 or later. Desktop and tablet; a phone has
no side panel.

`npm test`, `npm run package`.
