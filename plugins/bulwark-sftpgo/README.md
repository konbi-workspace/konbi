# bulwark-sftpgo (Drive)

A [Bulwark Mail](https://github.com/bulwarkmail/webmail) plugin for
[SFTPGo](https://github.com/drakkan/sftpgo).

Scaffolded from the official
[plugin-template](https://github.com/bulwarkmail/plugins/tree/main/plugin-template).
See [SPEC.md](SPEC.md) and [CHANGELOG.md](CHANGELOG.md).

**Status: 0.30.0 on konbi's dev server** (2026-11-30). Attaching, saving, sharing, the
Drive app and its editors work; 1.0.0 isn't released (SPEC.md §10). English and German.

## Connecting

In konbi's stack there is nothing to connect: Bulwark gets each person's key by itself
the first time they open Drive (members of `files`).

Elsewhere, turn the admin setting **Connect by signing in** off: **Connect** in the Drive app
then asks for an API key an admin issued. The sign-in flow of SPEC §4 v1.5 needs a service
konbi no longer runs.

Drive has no personal preferences (SPEC F1). Its one page in the webmail's Settings is for **network folders**
(SPEC F23): add a folder of another SFTP server to your own Drive; it has a server icon.

The key goes in the `X-API-Key` header, because Bulwark only lets a plugin
credential use a few header names. SFTPGo expects `X-SFTPGO-API-KEY`, so the
reverse proxy in front of SFTPGo renames it (see `stack/caddy/Caddyfile` in
this repository's `stack/`). This step goes away once Bulwark accepts the SFTPGo header.

## Using it

- **Attach > From SFTPGo** in the composer: tick files, **Attach copies**. Files over
  24 MB are greyed out: send those as share links.
- **Save to SFTPGo** in an attachment's **More actions** menu, and **Save message to
  SFTPGo** in the open message's toolbar (saved as `<subject>.eml`). Pick a folder or
  make one; an existing name gets " (2)". The notification links to the folder.

- **Share links:** **Share as links…** in the picker puts a "Files shared with SFTPGo"
  block in the message; **Share link…** in the app (file or folder). Password
  (generated) and an end date 14 days ahead, both changeable in the dialog. **Links** in the app's menu lists
  share and upload links: copy, open, revoke.
- **Request files…** in the composer's Options menu: a new folder and an upload link for
  it go in the message. Whoever gets it can drop files there, without seeing what's inside.
- **Large attachments:** from 10 MB, Bulwark offers to put the file in SFTPGo
  (`Mail attachments/<date>/`) and add a link instead. Up to 100 MB.
- **SFTPGo** in the app bar: an app like Contacts, with a left menu (Home with its folders as a tree, Share links, Upload links) and a URL for every place. Upload (button or drop; on phones a round button at the bottom right),
  new folder, rename, delete, download, attach to a new message.
- **Reading pane**, as in Mail: select a file and it opens on the right (wide windows): its
  editor, its preview, or its details and share links. ↑ and ↓ go through the files, Escape
  closes. On phones a tap opens the file full size. Unsaved changes are asked about before
  you move on. Files up to 200 MB open.
- **Audio and video:** played in the pane or full size with the browser's own player, up to
  200 MB; the file is fetched whole first.
- **Several items:** tick rows to move, copy, zip, share, download or delete them together.
  **Sort**, **Duplicate**, **Copy to…**, **Move to…**; whole folders can be uploaded.
- **Image menu** (0.97.0): one button on a ticked or open picture for Retouch, Crop, Rotate, Flip, Resize, Convert, Compress and Remove metadata (SPEC F54). Crop, Rotate and Flip open the photo editor, so the result is seen before a copy is saved (0.98.0).
- **Refreshing in place** (0.99.0): the list and the menu keep what they show while they reload; after a full reload (F5) the last listing is drawn at once (0.99.1), the menu too and with a Refresh button or the R key (0.100.0).
- **Folders that feed a website** (0.101.0): the ones the server names (`SITE_FOLDERS`) have a globe, in the list and the menu.
- **Photo editor:** rotate, mirror, crop, brightness, contrast, saturation, resize; saved as
  a copy, the original stays.
- **A folder's songs** are listed under the player: choose one to play it; the next one
  follows.
- **Search** all of Drive by name from the folder's box: own, shared and network folders
  (konbi only; elsewhere the box filters the folder).
- **Share with people** (konbi only, 0.61.0): a folder's menu, **Share with people…**, gives it to people or groups of the directory to read or to edit (and to share on); **Shared with people** in the menu lists both ways. Folders only; moving or deleting a shared folder pauses its sharing (SPEC F34).
  notebook and in Help.
- **Tags** (konbi only, 0.73.0): **Tags…** in a file's, a folder's or the selection's menu puts coloured labels on them, one's own or a group's; **Tags** in the menu lists what carries each, wherever it is. A tag gives no access (SPEC F42).
- **Shared folders** (konbi only): drag a team's or project's folder into one of your own
  folders; the others see no change.
- **Projects** (konbi Projects only): **Create project** on a folder, or **Project: …** on one
  that belongs to a project; saving an attachment from a project's email opens on its folder.
- **Text and code:** edited with syntax colours, line numbers and find & replace
  (CodeMirror 6), saved back to SFTPGo.
- **PDF:** read in konbi's viewer (selectable text, search, links). **Sign** (0.85.0): draw your signature or take it from a picture, place it on a page, and a signed copy is saved beside the original (pdf-lib, in the browser; needs konbi draw 0.7.0; SPEC F46). **Reduce size** makes a smaller copy (konbi only).
- **Documents:** New document and Edit on .docx/.odt open EdenText inside the app; Save
  writes back to SFTPGo. Needs an EdenText (`editorUrl`, and its origin in `frameOrigins`).
- **Spreadsheets:** New spreadsheet, and .xlsx/.xlsm files, open in
  [open-xlsx-editor](https://github.com/janderson12345/open-xlsx-editor) inside the app. Needs
  konbi draw 0.5.0 (`drawUrl`, and its origin in `frameOrigins`).

- **Command palette** (Ctrl+K): "SFTPGo: Open files", "SFTPGo: Shares", and "SFTPGo: Connect"
  while not connected.

## Develop

```bash
npm install
npm test          # unit tests (Vitest + jsdom)
npm run build     # bundle to dist/index.js
npm run package   # build and write bulwark-sftpgo.zip
```

The photo editor is a git submodule: after cloning or pulling, `git submodule update --init`.

Upload `bulwark-sftpgo.zip` under **Admin → Plugins** in Bulwark, with plugins
turned on in the admin policy. In the konbi dev stack, `scripts/install-plugins.py`
in this repository's `stack/` does both and sets the SFTPGo server.

## Layout

- `manifest.json`: id, permissions, admin settings and translations
- `src/index.js`: slots, hooks and `activate`, wired to the host API
- `src/lib/`: plugin logic (SFTPGo client, errors, paths, connection)
- `src/ui/`: slots, built with the host's UI kit (`@plugin-host/ui`)
- `shared/photo-editor/`: the photo editor, shared with Photos (submodule `konbi-photo-editor`)
- `test/`: unit tests, run against a fake api
- `test-utils/`: the fake api and UI kit stand-in, copied from
  [bulwarkmail/plugins](https://github.com/bulwarkmail/plugins/tree/main/test-utils)

The full plugin API is documented in
[WRITING_PLUGINS.md](https://github.com/bulwarkmail/plugins/blob/main/WRITING_PLUGINS.md).

## License

AGPL-3.0, like the template it is based on. Parts of `src/lib` and `src/ui`
follow Bulwark's Nextcloud plugin (AGPL-3.0); the files say which.

## Compress an attachment

In a message being written, a JPEG, PNG or PDF of 1 MB to 25 MB has **Compress** beside its name; the smaller file takes its place (SPEC F53). Needs webmail konbi115.
