# Example project

One invented project, **Lambert house renovation** (2026-042), with something in every app:
emails, Drive files, photos, tasks, calendar events, contacts and a conversation in its
Chat room. What it contains and what to try: wiki page **Example project**.

With the stack running and its test users seeded:

```
sh example-project/run.sh add       # about 2 minutes, then up to 1 more for the Chat room
sh example-project/run.sh remove
```

| File | What it does |
|---|---|
| `story.py` | The content, only data. Dates count from the day it is made, so it is always current. |
| `assets.py` | Draws the pictures and documents (in the Playwright image). Illustrations, not photographs. |
| `seed.py` | Everything but Chat, from inside `sftpgo-hooks`, with the services' own access. Nothing is sent by mail: each person's copy is imported into their mailbox. |
| `chat.py` | The conversation, from inside `chat-service`, in the room the service makes for the project. |
| `run.sh` | Runs them in order. |

- **It writes into the accounts of alice, bob and lip** (mail, calendar, contacts, tasks), and
  nowhere else. People outside the team have reserved `example` addresses.
- `remove` takes away what `add` made, noted in `example-project.json` (state volumes of the two
  services). Left behind: the Chat room (Chat can't delete rooms; it is emptied, renamed and
  archived), the project's tag in each person's mail settings, and the empty shared folder's
  directory.
- If `add` stops half way, run `remove`, then `add` again.
- Browser check: `tests/e2e_example.py` (command in the file).
