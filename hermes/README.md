# Hermes Agent beside konbi

[Hermes Agent](https://hermes-agent.nousresearch.com/) 1.0.6 (image pinned by digest), model Claude
through an Anthropic API key. A Compose project of its own, not part of the stack: own network, no
published port, no Docker socket, no konbi volume (its relay to Chat, below, is its one way into the
stack's network). Limits: 2 GB, 2 CPUs.

It has its own konbi account, `hermes@` (groups `mail` and `files`, not the team), and is talked to
by mail: write to `hermes@<domain>`, it answers. Only the person named by `ADMIN_USER` is obeyed.
What it reads, mail included, is sent to Anthropic.

## Install (on the server, the stack running)

    mkdir -p ~/konbi/hermes      # then copy this folder's files there
    python3 -I ~/konbi/hermes/setup.py       # account, data/.env, mail filter; safe to run again
    cd ~/konbi/hermes && docker compose up -d
    ./set-key.sh                             # asks for the API key; type it in a real terminal

Set a spend limit on the key in the Anthropic console.

## Who may give it orders

Stalwart adds no `Authentication-Results` to mail between its own accounts, which Hermes' sender
check relies on, so that check is off (`EMAIL_TRUST_FROM_HEADER`). In its place, a Sieve script
(`setup.py`) keeps a message in the inbox only if the envelope and the From line are the owner's and
it did not come in without a sign-in; the rest goes to Junk, which Hermes does not read. **Never
remove that script while the setting is on**: any konbi account can put another's address in From.

It sends the owner a short mail each time it starts.

## Chat

    docker compose up -d && python3 -I chat.py
    docker compose exec -u hermes hermes hermes plugins install jrimmer/hermes-chatto-plugin
    docker compose exec -u hermes hermes hermes plugins enable chatto-platform
    python3 -I chat-poll.py && docker compose restart hermes
    python3 -I persona.py                    # SOUL.md and the picture

The plugin is third-party code running inside Hermes (version 1.0.3, commit aab0a20 reviewed): read
the changes before updating it. It was written for Chatto 0.4's live protocol: `chat-poll.py` makes it poll
instead (run it again after an update). `chatto-gate` relays to Chat only. Hermes obeys the owner's account
ID and watches their direct message, not the team rooms.

## Calendar, tasks, contacts, Drive, Photos, Mémos

    docker compose up -d && python3 -I connect.py && python3 -I chat.py && docker compose restart hermes

Hermes' own account everywhere, with a tool (`konbi/konbi.py`) and a skill that reads and adds but has
no delete command. The tool is not the limit: the Drive key is a full user key of that account. It sees
what is shared with `hermes` from the apps, and nothing else. `/partage` in its Drive is shared with the
owner, read and write, and so is its task list `Hermes` (where the owner puts work for it; nothing
wakes it by itself, one asks it to look). `connect.py` also makes a group `hermes` of the two: a private directory only
shows people of one's own groups.

## Files, state, removal

`data/` (settings, `.env` with the passwords and the key, memory, skills) is not in the backups.
Model and approvals: `data/config.yaml`, seeded from `config.yaml` once. Logs: `data/logs/`.
Update: change the digest in `compose.yaml`, `docker compose up -d`.
Remove: `docker compose down`, delete `~/konbi/hermes`, delete the account `hermes` in Users & groups.
