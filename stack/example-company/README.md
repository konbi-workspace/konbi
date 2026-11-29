# Example company

An invented architecture and renovation studio talking in Chat, so the server looks like one
that is in use: six people with drawn avatars, rooms for the studio, its sites, suppliers,
IT, lunch and small talk, about two weeks of conversation with threads, reactions, drawings,
a quote, pinned messages and room notices.

With the stack running and its test users seeded:

```
sh example-company/run.sh add       # about 2 minutes
sh example-company/run.sh remove
```

| File | What it does |
|---|---|
| `story.py` | The people, rooms and messages, only data. Dates count back from the last working day, so it is recent whenever it is added. |
| `assets.py` | Draws the pictures, the PDF and the avatars (in the Playwright image). Illustrations, not photographs. |
| `chat.py` | Fills Chat from inside `chat-service`, with Chat's own calls for importing past messages (operator socket), which send no notifications. |
| `run.sh` | Runs them in order. |

| Room | Group | |
|---|---|---|
| `#announcements` | (existing) | Studio news, one pinned, a notice |
| `#studio` | Studio | Everyday talk |
| `#design-review` | Studio | Options, drawings, models |
| `#site` | Studio | Building sites, snag list |
| `#suppliers` | Studio | Quotes and lead times |
| `#it-help` | Studio | Plotter, phone calendar |
| `#lunch` | Break room | |
| `#random` | Break room | |
| `#inspiration` | Break room | |

- **The six studio people are Chat accounts only** (`camille.roux`, `hugo.bernard`,
  `ines.moreau`, `karim.benali`, `lea.fontaine`, `tom.girard`): nobody in the directory, no
  password, so nobody can sign in as them, and they have nothing in Mail, Drive or Tasks.
- `alice` and `bob` write some messages; `lip` is only added to the rooms.
- `#general` and the project rooms are left alone.
- `remove` deletes the invented people and every message added, noted in
  `example-company-chat.json` (state volume of `chat-service`). Chat can't delete rooms: the
  new ones are renamed and archived, and their two room groups stay, empty. `#announcements`
  keeps "deleted message" lines.
- If `add` stops half way, run `remove`, then `add` again. Try changes on a throwaway Chat
  first (`tests/chat_load.yaml`), since rooms can't be deleted.
