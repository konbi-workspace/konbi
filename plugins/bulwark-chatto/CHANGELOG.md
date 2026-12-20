# Changelog

## 0.26.2

- Chat: the message actions (Reply among them) no longer cover the text: beside the bubble, above it when there is no room, under it on a touch screen.

## 0.26.1

- Chat and Memos: the seasonal backgrounds are grey, without colours.

## 0.24.8

- Memos: the side menu looks like Drive's and Photos' (selected entry, icons, spacing, the Tags heading).

## 0.24.7

- Chat: the same holiday snowflakes behind the conversations.

## 0.24.6

- Memos: from 1 December to 6 January the dots behind the list are small snowflakes.

## 0.24.5

- Memos: the list of keys at the foot of the side menu is gone (the keys still work).

## 0.24.4

- Memos: the Tags heading folds the tags away and stays folded with the account; it is bold, words only, no icon.

## 0.24.3

- The side menu's entries have their icons back; only the section headings are words only.

## 0.24.2

- The side menu's first level is words only; the levels under it keep their icons.

## 0.24.1

- Memos show the same face as Chat: picture, name and colour.

## 0.24.0

- On a phone, one header: the webmail’s takes the view’s title, buttons and menus (needs konbi88).

## 0.23.1

- On a phone, Memos’ five views fit on one line, without scrolling; the tags wrap under them.

## 0.23.0

- Memos by keyboard: j/k or the arrows from memo to memo, Enter or e to edit, r to reply, p to pin, a to archive, Delete, n for a new one.
- Tags look as in the other apps: the tag icon, in the colour of the konbi tag of the same name.

## 0.22.1

- A pop-up shows what was written (up to 300 characters), not only who wrote.

## 0.22.0

- Memos can be opened on a tag, as the Tags panel does.

## 0.21.0 (2026-12-13)

- Memos: everything that can be done to a memo is behind its three dots. Its author also changes there who sees it (private or the team).

## 0.20.1 (2026-12-13)

- The four filters of Chat (All, Unread, Rooms, Direct) stand on one line.

## 0.20.0 (2026-12-13)

- Memos: each tag has its own colour, in the menu, on the chips of a phone and on the memos.

## 0.19.2 (2026-12-12)

- The bar over a message (react, reply) hangs over that message again, not at the top of the window.

## 0.19.1 (2026-12-12)

- The widget on the webmail's Home page is removed.

## 0.19.0 (2026-12-12)

- A widget on the webmail's Home page: the unread notifications.

## 0.18.3 (2026-12-12)

- Memos: the right column takes the focus on load and when it comes into view, so that the / key always reaches the search.

## 0.18.2 (2026-12-12)

- Memos search shows the / key cap.

## 0.18.1 (2026-12-12)

- Memos: the search box is not bold any more, and works as Mail's: / or Ctrl+E goes to it, Escape clears it and leaves.

## 0.18.0 (2026-12-12)

- Memos: the calendar is back, drawn like Calendar's own mini calendar (month with chevrons, months and years to pick from, today filled, dots under the days that have memos). A click on a day shows that day's memos, another click lets it go. It follows the view, the tag and the search.

## 0.17.4 (2026-12-12)

- Calls: the menu column has the sidebar colour, and the page beside it the plain background, as Chat.

## 0.17.3 (2026-12-12)

- Chat: the list's button is the pencil (write), not three dots; its menu still has New message first.

## 0.17.2 (2026-12-12)

- Chat: no "Jump to…" box in the list; the headers of the list, the conversation and Calls are all 56 px high, with their line.

## 0.17.1 (2026-12-12)

- Memos: the search box is in the header on the right.

## 0.17.0 (2026-12-12)

- Chat's menu column: no notifications button, no icon on the Calls tab, and New message is in the three-dot menu with the rest.

## 0.16.2 (2026-12-12)

- Left menu 256 px wide, as Mail and Calendar.

## 0.16.1 (2026-12-12)

- Chat, Calls and Memos menus are 232 px wide, as Photos and Feed.

## 0.16.0 (2026-12-12)

- Meetings are called Calls (tab, page, texts in French and German), with a telephone handset icon.

## 0.15.2 (2026-12-12)

- Chat's list of rooms, Meetings and Memos: the menu column is 256 px wide, as Drive's (it was 340).

## 0.15.1 (2026-12-12)

- Chat and Memos: the menu has the sidebar colour of the other apps, and a line under its header (56 px, as Drive and Feed).

## 0.15.0 (2026-12-12)

- Memos: a coloured icon for each view, and a header with the view's name, as in the other apps.

## 0.14.0 (2026-12-11)

- The song heard in Drive can be one's status (a button under Drive's player). The status of before comes back when it stops.

## 0.13.0 (2026-12-11)

- Meetings are a tab of Chat, no longer an icon of their own; a meeting opened there covers the conversation only, the list stays.

## 0.12.0 (2026-12-11)

- Memos has a new icon: a sheet with a pencil.

## 0.11.0

- Memos, as a page of TALK: private or the team's, tags, tasks one can tick, files,
  answers, pin and archive. From a chat message or an e-mail to a memo, and from a memo
  to a conversation. Needs chat-service 0.5.0 and Memos.

## 0.10.0

- A meeting can be taken off the recent ones (needs chat-service 0.4.0).

## 0.9.0

- TALK laid out as a messenger: one list of conversations with faces, last messages, times
  and what is unread; bubbles on a patterned wall; a rounded message box.
- A Meetings page of its own in the rail: start one, make a link, join, and the last ones
  (needs chat-service 0.3.0).

## 0.8.1

- A meeting opens in the webmail's language.

## 0.8.0

- Meetings: a button in each conversation, “New meeting” in the list, and meeting links
  that open in the webmail's own window. Needs chat-service 0.2.0 and the fork's
  `ui.openMeeting`; without them nothing changes.

## 0.7.0

- French and German, following the webmail's language; English otherwise. Texts are
  wrapped in `tr()` (src/lib/i18n.js) with their English as the key.

## 0.6.1

- A room opens on a welcome (its name and what it is for) instead of the lines saying it
  was created and changed.

## 0.6.0

- Back in the stack, on the rail's TALK side. Calls are left to meetings (Jitsi).

## Unreleased

### 0.5.2

- Chat's settings (**Add-ons → Chat**) no longer have the **Profile** and **Account** tabs.
  They open on Notifications. Your Chat picture, name and "About" can no longer be changed
  in the webmail; what was set stays.

### 0.5.1

- Your **status** is set from the webmail's account menu, the avatar at the foot of the
  app bar (on a phone, at the top), from any app: Online, Away, Do not disturb, Look
  offline, a status of your own and "Clear status". A dot on the avatar shows the choice.
- Your **settings** of Chat are in the webmail's Settings, under **Add-ons → Chat**:
  profile, account, notification rules, writing, time, and voice and video. A room's
  "Notification rules" and the quick switcher's "Settings" lead there.
- Chat's menu no longer ends with your picture and name, and has no Settings row: only
  Administration, for those who have it.
- **Anyone allowed to create a room** (on konbi: everyone) finds "New room" in Browse
  rooms and a + beside each room group.
- Needs konbi-bulwark konbi18; an older webmail offers no way to set a status, and no
  way from Chat to its settings.

### 0.5.0 (M5 Management)

- **Administration** (the shield beside your settings) for those who manage the server's
  rooms: turn administrator powers on for 15 minutes, then create, order, edit and delete
  room groups and sidebar links, and create, move, archive and restore rooms.
- A room's settings: name, description, group, "Everyone is in it", threads, slow mode,
  who joins and leaves; add and remove members. Also from the room's menu.
- Sidebar links show in the menu among their group's rooms.
- **Roles**: create, change, order and delete them; give and take them; their permissions,
  one place at a time (the whole server, direct messages, a group, a room).
- **Members**: search everyone with an account; their roles, own permissions, and **why**
  they may or may not do something, with every rule looked at; deactivate and reactivate.
- **Moderation**: remove someone from a room with a reason, for a while or until lifted;
  the suspensions and lifting them. Also from a person's profile in a room.
- **Bots**: create, rename, hand over and delete them; their API keys and incoming and
  outgoing webhooks, each secret shown once; their permissions.
- **Invites**: create, copy and revoke invite codes.
- **Server**: name, description, message of the day, welcome message, who may sign up,
  logo and banner, blocked usernames, neighbours, connected apps.
- **System** (owners): the health of the message store, data views, background work, limits
  and call server, with counts and the details behind them.
- **Events** and **Jobs**: the event log, filtered by kind and person, with each entry's
  content; background jobs, retry and delete of failed ones.
- Not offered: changing passwords (the stack sets them), deleting accounts (not decided),
  changing usernames (they come from the directory), changing another person's profile.
- The account `konbi service`, which the stack needs, can't be changed here.
- Chatto offers no way to delete a room: rooms are archived.

### 0.4.0 (M4 Calls)

- **Call** a room or a person from the conversation's header, or **Join** a running call
  from the bar under it, where you see who is in it. Rooms with a call are marked in the
  menu. Calls are end-to-end encrypted and shared with Chatto's own apps.
- The webmail asks before you join, with your camera preview, microphone level and
  devices. In a call a bar stays above every app of the webmail, with microphone,
  camera, screen sharing, devices and Leave, and a view of everyone and what they share.
- **Settings → Voice and video** chooses and tests your devices, and whether you join
  with the microphone off.
- Calls follow Chatto's permissions (start, join, speak, camera, screen).
- Needs konbi-bulwark 1.21.2-konbi17 with `CHAT_CALLS_URL` set, and the new permission
  for calls. Without them nothing offers a call.

### 0.3.0 (M3 Daily use)

- **Notifications** in the menu: what asks for your attention by day, filtered by unread
  and kind, opening the exact message, with delete and "Dismiss read".
- **Notification rules** for everywhere, a group of rooms, a room or a direct message,
  also from a room's menu.
- The app bar counts what asks for attention on every page of the webmail, and new
  notifications pop up (without the message's text). Rooms show that count and, in grey,
  other unread notifications.
- **Your status** at the foot of the menu: Online, Away, Do not disturb (no pop-ups) or
  Look offline, and a status of your own with an emoji and a time to clear it. You show
  as online while your webmail is open.
- **Threads**: the threads you follow or started, unread ones marked, with mark as read
  and stop following.
- **Search** messages: words and phrases, by conversation, writer, date or having a
  file, best match or newest; a result opens the message. Needs search switched on in the
  server.
- **Quick switcher** (Ctrl/⌘ K) for rooms, direct messages, people and, after `?`,
  messages; **Alt+Shift+↓** opens the next unread.
- **Members** of a room beside it, online first, and each person's **profile**, also from
  their name on a message.
- **Pinned messages**: a list beside the room with a mark for new ones; pin and unpin
  with the permission.
- **Room notices** under the room's header, dismissable, with an editor for those who may.
- **Invitations**: invite people to a room; accept or decline one in the room itself.
- **Settings** at the foot of the menu: your picture, name and About; your account;
  notification rules; whether Enter or Ctrl+Enter sends; your time zone, 12 or 24
  hours, and whether others see your local time. The webmail's Settings → Chat leads
  there.
- People's own pictures show beside their names.
- Usernames come from the directory and aren't changed in Chat.
- Fixed: messages sent quickly could arrive out of order; a linked message could be
  pushed half out of view.
- Needs the new permissions to show notifications and to add a section to the webmail's
  Settings.

### 0.2.0 (M2 Conversations)

- Read and write in rooms and direct messages: formatted text with emoji, live arrival,
  who is typing, messages grouped by person and day, older messages as you scroll up.
- A room opens at the first unread message under a "New" line, otherwise at the newest;
  "Jump to present" brings you back. Reading clears the unread mark and count.
- Unsent text is kept as a draft per conversation. A message that can't be sent stays,
  says why, and can be sent again or discarded.
- Where only some people may write, a line says so instead of the message box.
- Answer a message (the quote leads back to it) or open its thread beside the room (on a
  phone in its place), with its own address, following, and "Also send to the room".
- React with emoji, edit within the server's time window, and delete after a question.
- Suggestions for @names and :emoji: while typing, an emoji picker, and times that each
  reader sees in their own time zone. Rooms in slow mode say how long to wait.
- Browse the rooms, join and leave them, and write to one person, several, or yourself.
  Chat opens the conversation you had open last.
- Send up to 10 files with a message: choose, drop or paste them, describe them, and
  watch them go. Pictures and videos open large, with the arrows between them; PDFs open
  in Bulwark's preview; other files download. Videos play in the message.
- A link's preview is made while writing and goes with the message; its writer can
  take it, or a file, off again.
- Messages show `svg` blocks as pictures and `ansi` blocks as a terminal's screen; wide
  tables scroll; `snake_case` and faces like ¯\_(ツ)_/¯ stay as typed.
- Links to a room, a person or a message show their name and open inside Chat.
- People have the same colours as in Mail. Needs Bulwark's UI kit 4 (konbi-bulwark
  konbi16), the account service's `/people` with Chat's public address, and the new
  permission to download files.

### 0.1.0 (M1 Base)

- The app is now **Chat**: your rooms by group and your direct messages, unread marks and
  counts updating live, a jump field, an address for each conversation, your name and
  connection state, in the accepted design. A lost connection is shown and resumes by
  itself with nothing missed. Messages come in the next version.
- Clear messages with Retry when you have no access or Chat can't be reached; admins are
  told when the server's version isn't the one the app was built for.
- The design screen and the proof page moved to `/apps/chat/design` and `/apps/chat/proof`.
- The key for live updates is now `tickets` (was `service`).
- Checks run on every push (CI).

### 0.0.1 (M0 proofs)

- Milestone M0 proof page (0.0.1, not for use): Chatto's client library inside a Bulwark
  plugin, requests through the plugin proxy, live updates through konbi's relay, sign-in
  kept alive when tokens expire.
- Messages show Chatto's Markdown subset, highlighted code, emoji names and diagrams,
  built as page elements; links open through Bulwark. The send box takes several lines.
- Packaging checks Bulwark's upload rules and size limit.
- "Chat design" page: the proposed screen (menu, conversation, thread, message box,
  light, dark and phone) in Bulwark's design, on made-up content.
