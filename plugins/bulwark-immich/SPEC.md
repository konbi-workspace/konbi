# bulwark-immich: specification

Status: **1.0.0 released 2026-11-27** (M0-M5 done; F10 dropped). 1.4.0 (2026-12-01) removes search and People
(no machine learning in konbi's stack); one open bug, a video's length (konbi/bulwark-immich#16).

Written 2026-11-27. A **Photos** app inside Bulwark, driving [Immich](https://immich.app)
3.4 through its API: the team's photos and videos, albums, places, sharing,
next to mail, calendar and Drive. Immich's own web UI and mobile apps keep working
(the phone app is how photos get backed up), but nothing in Bulwark sends people there.

Facts below marked *(checked)* were verified on the dev stack against Immich 3.4.2
(2026-11-27); the rest is from Immich's documentation and needs the M0 spike.

## 1. Goals

1. **One place for the team's pictures**: photos from phones (Immich app backup), from
   mail attachments, from Drive, findable by date, place, person, words and text in them.
2. **Use them in mail**: attach photos (resized), insert a shared album link, save
   pictures from received mail. This is what Immich alone can't do.
3. **Share by group**: each LLDAP team group gets shared albums, like group folders in
   Drive (stack decision 29).
4. **One sign-in, no setup**: members of the photos group get an Immich account and the
   plugin connects with one click, as Drive does.

Out of scope (v1): editing pictures beyond the Drive image tools, Immich's map (its tiles
come from an outside server the sandbox can't reach), search and face recognition (removed
2026-12-01, below), admin
settings (they stay in Immich, behind Authelia), duplicates, workflows.

## 2. Immich in the stack

| | |
|---|---|
| Version | `ghcr.io/immich-app/immich-server:v3.4.2`, Valkey 9 and Immich's Postgres (VectorChord) image, pinned as in the release compose *(running in dev)* |
| Address | `https://photos.<domain>`: Immich web and the mobile apps' server URL. API at `/api` |
| Sign-in | OIDC with Authelia: auto register, auto launch, `preferred_username` as storage label, quota from a claim (§3). Password login stays on, for the plugin's connect service only (§3) |
| Config | An `IMMICH_CONFIG_FILE` (YAML, in `infra/stack/immich/`): OAuth, storage template, external domain, scans. It locks those settings in Immich's UI: config as code like Stalwart's plans |
| Storage | Uploads in the `immich-data` volume (Immich's own layout, storage template `{{y}}/{{y}}-{{MM}}-{{dd}}/{{filename}}`). Immich has no access to Drive's storage (the trial mount for F10, which was dropped, is gone since 2026-12-01) |
| Machine learning | **On demand** (back 2026-12-18, konbi/infra#82; was removed 2026-12-01). Search and People are back in 1.24.0. Older text: **None** (removed 2026-12-01): Immich's ML service is not in the stack and `scripts/setup-immich.py` switches it off in Immich. So no smart search, faces, text recognition or duplicate detection |
| Backups | Immich's database dumps (admin) plus the `immich-data` volume |

## 3. Accounts and access

- **Who:** members of the LLDAP group **`files`**, the same people as Drive (decided
  2026-11-27, question 1). Immich accounts are created by OIDC on first web/app sign-in
  (Authelia, `autoRegister`), or by the provisioning service on first plugin use,
  whichever comes first; matched by email. Storage label = LLDAP uid.
- **Quota:** none in dev; an LLDAP attribute later (question 4).
- **The plugin's key: automatic, nobody connects anything** (decided 2026-11-27: the stack
  ships as one application). Bulwark (our fork, `PLUGIN_PROVISION`) asks konbi's
  provisioning service (`sftpgo-hooks/provision.py`, port 8003, internal network only)
  for the person's key the first time they open Photos, with a request signed by a
  shared secret (HMAC-SHA256, 2 minutes) naming the account **Stalwart authenticated**
  for that session; a plugin can't choose whose key it gets. The service checks LLDAP
  (`files`), then, with an Immich admin key limited to `adminUser.*`:
  1. finds the user by email (`GET /admin/users`), or creates them (`POST /admin/users`);
  2. sets a random password (`PUT /admin/users/{id}`), signs in with it (`POST /auth/login`),
     replaces the API key "Bulwark (konbi)" with one holding only the plugin's
     permissions (§8), signs out *(Immich has no admin endpoint that makes a key for
     another user, checked on 3.4.2)*;
  3. answers the key to Bulwark, which keeps it encrypted in its vault. The key never
     reaches the browser. A key that gets 401 (revoked, replaced) is asked for again once.
  The random password is never shown or kept; people sign in to Immich with OIDC.
  "Connect Photos" (a tab and Allow, `immich_connect.py`) stays as the fallback for a
  Bulwark without provisioning. Drive's SFTPGo key works the same way.
- **Leaving the group:** the hook disables the Immich user's sign-in (Immich `PUT
  /admin/users/{id}` can't lock without deleting; open question 5) and deletes the
  plugin key; their pictures stay until an admin deletes the account.

## 4. Where it shows up in Bulwark

| Surface | Used for |
|---|---|
| `app-page` (fill), **Photos** in the app bar | The app: F1–F9 (left menu like Drive: Photos, Albums with the list of albums folding under it (1.15.0), Places, Favorites, Archive, Trash, Shared links) |
| `composer-attach-menu` | F11 **Attach from Photos** |
| `composer-options-menu` | F12 **Share an album…** (a link in the message) |
| `attachment-menu` / `attachment-actions` | F13 **Save to Photos** on image and video attachments |
| `reader-actions` | F13 **Save all pictures to Photos** |
| `file-actions` (Drive) | F10 **Add to Photos** on pictures in Drive |
| `sidebar-widget` (mail) | F14 **On this day** (memories), optional |
| `command-palette` | "Photos: upload", "Photos: albums" |

## 5. Features

### F1 Timeline
- All my photos and videos, newest first, grouped by month then day, as a justified grid
  of thumbnails (`GET /timeline/buckets`, `/timeline/bucket`).
- Scroll by month with a scrubber (years and months down the side), jump to a date.
- Only visible thumbnails load (§7); each is the `thumbnail` size (WebP, ~250 px).
- Select by click / shift-click / a day's checkbox; actions on the selection: add to
  album, share, download (zip), favorite, archive, delete (to trash), add to Drive.
- Filters: photos / videos, favorites.

### F2 Viewer
- Full screen over the app: the `preview` size first, the original on zoom; arrows and
  swipe for previous/next; keyboard (←, →, Esc, F favorite, Delete).
- **Videos** play in place (§7, video).
- Info panel: date, place (city, country from Immich's reverse geocoding), camera, lens,
  size, albums it's in, description (editable).
- Actions: favorite, add to album, share, download original, rotate (Immich's
  non-destructive edit, if exposed: `/assets/{id}/edits`), delete, **Add to Drive**,
  **Attach to a new message**.

### F3 Albums
- My albums and albums shared with me, as cards (cover, count, dates, shared with).
- Create, rename, describe, change cover, delete; add or remove photos (from the
  timeline selection, or a picker); share with konbi members (from the directory) as
  viewer or editor; activity (likes, comments) shown read-only in v1.
- **Group albums** (F15) are marked and can't be deleted from here.

### F4 People, F5 Search
Removed in 1.4.0 (2026-12-01): both need Immich's machine learning, which konbi's stack no
longer runs. Built up to 1.3.0 (git history). Places and albums are how photos are found.

### F6 Places
- Cities and countries with a cover photo and count (`GET /search/cities`); a place's
  photos. No map in v1 (§1).

### F7 Upload
- Drop files on the app or **Upload**: pictures and videos from the computer, with
  progress; duplicates are skipped (Immich checks the checksum, `POST /assets/bulk-upload-check`).
- Files over 100 MB go up in a different way (§7, upload).
- Upload into an album directly.
- Phones: a round button at the bottom right of the timeline and of your albums, as the
  webmail's own; hidden while pictures are selected or one is open.

### F8 Favorites, archive, trash
- Favorites and archive views; trash with restore and empty (Immich keeps 30 days).

### F9 Shared links
- Make a public link to photos or an album: expiry (1 day, 1 week, 1 month, never),
  allow download, show metadata (off by default: location stays private), password.
- List my links with views, copy, change, revoke (`/shared-links`).
- Links point to `https://photos.<domain>/share/...` (Immich's public page): for people
  outside the team, not a redirect for members.

### F10 Drive and Photos
- **Add to Photos** on pictures and videos in Drive (and on a folder: everything in it)
  copies them into Immich (upload through the plugin).
- **Add to Drive** on photos copies the originals into a Drive folder (default
  `Photos from Immich/<album or date>`), through Drive's API.
- **A Drive folder as a library** (open question 2): a folder of each member's Drive
  (e.g. `Photos`) is an Immich external library owned by them, read-only, rescanned
  nightly and on demand. Pictures stay in Drive and show in Photos; Immich-side data
  (albums, faces, descriptions) is lost if the file moves (an Immich limitation).

### F11 Attach from Photos (composer)
- A picker (timeline, albums) like Drive's; pick photos; options: **original**
  or **resized** (longest side 2048 px, JPEG 85, metadata removed: location too). Videos
  over the mail size limit are offered as a shared link instead.

### F12 Share an album in a message
- From the composer: pick an album (or photos), set expiry and download; a shared link
  is made and inserted as a card (cover, title, count) with the link.

### F13 Save pictures from mail
- On image or video attachments: **Save to Photos** (into the timeline, optionally an
  album). In the reader: **Save all pictures to Photos**. The date is the picture's own
  (EXIF), else the message date.

### F14 On this day
- A small widget: photos from this day in past years (Immich memories,
  `GET /memories`); click to open them in the viewer. Off by default (setting).

### F15 Group albums
- For each LLDAP team group (same rule as Drive's group folders: not `mail`, `files`,
  `photos`, `lldap_*`), an album **"<group>"** shared with every member as editor,
  owned by an Immich service user `<brand> group albums` (the stack's `BRAND_NAME`), its
  description ending in `(<brand> group album)`: the app recognises any `(... group album)`.
  Members join and leave with the group (a sync
  in the connect service, every minute like Drive's). What members add stays theirs;
  the album shows it to the group.

### F16 No settings (1.2.0)
Asked by lip, after Drive's: "remove photos settings also nothing interesting".
- No page in the webmail's Settings (no `settings-section`, no `ui:settings-section`) and no
  personal preferences. The admin setting (§6) stays.
- The account connects by itself (§3); where it can't, the app says so. The phone app's steps
  are in the app, **Phone & apps**.

### F17 Photo editor (1.6.1)
Asked by lip, after Drive's: "we need the same for photo plug in".
- In the viewer, on a picture whose original a browser can read (jpg, png, webp, bmp, avif;
  not HEIC, RAW or gif), not in the trash: **Edit photo**.
- Rotate, mirror, crop by dragging or with the arrows (Shift resizes), brightness, contrast,
  saturation, a smaller longest side. Escape or Cancel leaves, asking if something changed.
- **Save a copy** (Ctrl/Cmd+S): a new photo `name (edited).ext`, uploaded like any other,
  with the original's date (so they sit together) and description; also added to the album
  being looked at. A JPEG keeps its EXIF (marked upright). The original is never changed or
  removed. bmp and avif become PNG.
- The original comes through the proxy, so up to 25 MB; the copy is the person's own, also
  when the original is another member's.
- The editor is Drive's too (its F31), kept once: `shared/photo-editor`, the repository
  `konbi-photo-editor`. Photos' part is `lib/edited.js` (saving) and the viewer.
- Checked by `test/photo.test.mjs` (saving) and `shared/photo-editor/test/photo.test.mjs`.

### F18 Status bar (1.7.0)
Asked by lip, after Drive's: "le meme type de barre pour photos".
- The foot of the left menu is one line as tall as the bar under the view (1.10.0).
- The space is at the foot of the left menu (1.8.0, as Drive's), in every view: a meter and
  "used of limit". 90 %: amber; all
  of it: red. No limit: the used figure alone. On phones it is in the menu.
- At the bottom of the view, always in sight, the view scrolling above: on the left the number
  of photos and videos in all (1.9.0; what is free is no longer said); on the right the items of the
  timeline, album or place shown; with a selection, how many.
- The figures are Immich's (`/users/me`, `/assets/statistics`): the person's own uploads.
  The limit is the one Immich enforces; where Admin shares one space with Drive, it moves
  with what Drive holds. Immich still counts what is in the trash.
- The bar is Drive's too (its F32): `shared/photo-editor/src/status-bar.js`; Photos' part is
  `ui/status-bar.js` and `lib/usage.js`. The phone's upload button sits above it.
- Checked by `test/status.test.mjs` and `shared/photo-editor/test/status.test.mjs`.

### F19 Badge on the icon (1.22.0)
The Photos icon shows how many photos and videos were uploaded since the app was last open: the
person's own and those in shared albums, each once, "99+" above 99. The upload date counts, so an
older photo added to an album later does not. Looked for at start and every 5 minutes; opening
Photos removes it, on every device of the account. The first time, nothing counts as new.

### F20 Lighter copies of the selection (1.23.0)
konbi/infra#59: "the same reduction, from Photos".
- With pictures selected (not in the trash): **Reduce**. A dialog asks for the longest side (2560, 0 keeps
  it) and the quality (75), Drive's "Compress" defaults, then downloads the copies: one picture as
  `name (compressed).jpg`, several as one zip. Nothing is uploaded or changed in Immich.
- The work is Drive's (`shared/photo-editor/src/tools.js`), in the browser. Copies lose the camera data
  and the location.
- A copy that would not be smaller is the original as it is. HEIC, RAW, TIFF and originals over 25 MB
  are made from Immich's preview (1440 px at most), and the message says so. Videos and GIFs are left out.
- At most 200 pictures at once (the zip is made in memory).
- Checked by `test/reduce.test.mjs`.

## 6. Configuration (admin, in Bulwark)

Immich address (internal `http://immich-server:2283`, public `https://photos.<domain>`),
connect service URL, resized size and quality for mail (F11), default Drive folder
(F10), memories widget on/off.

## 7. Technical design

- **Sandbox:** the plugin frame allows images and media only from `blob:` *(checked in
  Bulwark's CSP)*. Every thumbnail and video is fetched through Bulwark's proxy and shown
  as a blob URL.
- **Proxy limits** *(checked in Bulwark 1.21.2)*: 300 requests per minute per user and
  plugin, 25 MB per buffered response, 8 streams at once, 100 MB per upload. A timeline
  screen holds 50–150 thumbnails, so:
  - thumbnails load only when visible, at most 6 at a time, and stay in a memory cache
    (LRU, ~150 MB) for the session;
  - **our Bulwark fork** gets a configurable limit (`PLUGIN_PROXY_RATE_LIMIT`, set to
    1500 for this plugin) — upstreamable;
  - measured in M0: time to fill a screen from Singapore and from Europe.
- **Video:** small videos (< 25 MB) are fetched as a blob and played. Bigger ones play
  in a tiny **player page served by Caddy on `photos.<domain>/konbi-player/`** (a frame,
  like konbi draw): the plugin creates a **shared link for that one asset, expiring in an
  hour**, and the player plays `/api/assets/{id}/video/playback?key=<link key>` with
  range requests *(the `key` parameter exists on that endpoint, checked)*. The user's API
  key is never in a URL, though Immich would accept it as `?apiKey=` *(checked)*.
  Expired links are cleaned up by the plugin on the next start.
- **Upload:** up to 100 MB through the proxy in one request (`POST /assets`, multipart).
  Bigger videos: through the player frame's origin with a one-hour upload token? Immich
  has no upload-only token → open question 6 (v1: refuse > 100 MB from the plugin; the
  phone app and Immich web handle them).
- **Downloads:** originals up to 25 MB buffered; bigger with the proxy's stream mode;
  several as one zip (`POST /download/archive`).
- **Connect service:** Python, in the sftpgo-hooks container or its own; Immich admin
  API key with `adminUser.*` only; Authelia forward-auth for who's asking.
- **API version:** Immich changes its API between majors (3.0 removed and renamed
  endpoints). The plugin checks `GET /server/version` and refuses an unknown major with a
  clear message; the image is pinned and upgraded deliberately.

## 8. The plugin's API key permissions

`asset.read asset.view asset.download asset.upload asset.update asset.delete asset.share
album.* albumAsset.* albumUser.* timeline.read timeline.download memory.read map.read sharedLink.* tag.read
duplicate.read user.read server.about` (exact list fixed in M1; never `admin*`,
`systemConfig*`, `apiKey.*`, `session.*`, `library.*`).

## 9. Errors and edge cases

- Immich down or not connected: the app says so, with Retry or Connect.
- A photo deleted elsewhere while open: the viewer moves to the next one.
- Offline assets (external library file gone): shown greyed with "missing from Drive".
- Big selections (zip > 4 GB, add 10,000 to an album): done in batches with progress.

## 10. Milestones

| | Contents |
|---|---|
| M0 | **Done 2026-11-27.** Immich in the stack, OIDC with Authelia (web and mobile), automatic per-person keys (provisioning service + Bulwark fork), thumbnails through the proxy (42 ms each; limit raised to 1500/min in our fork), app bar order |
| M1 | **Done (0.4.0).** F1 timeline (selection, month select; no date scrubber yet), F2 viewer, F7 upload, F8 favorites/archive/trash |
| M2 | **Done (0.4.0)** except big videos in place: F3 albums, F9 shared links; videos over 25 MB open in Immich (§7 player page not built) |
| M3 | **Done (0.5.0).** F11 attach (preview-size JPEG or originals, or a link), F12 share an album, F13 save from mail |
| M4 | **Done (0.4.0), basic:** F6 places (F4 people and F5 search, also built then, removed in 1.4.0) |
| M5 | **Done (0.6.0-0.7.0).** F10 dropped (lip, 2026-11-27: Photos and Drive stay separate), F15 group albums (sftpgo-hooks/group_albums.py), F14 on this day (strip above the timeline) |

## 11. Testing

Unit tests (vitest) for the API client, the timeline layout, the thumbnail cache and
queue, the connect flow. Playwright in `infra/stack/tests`: connect, upload a picture,
see it in the timeline, open it, add to an album, share a link and open it signed out,
attach it to a mail (resized) and check the attachment, save an attachment to Photos,
open a place, play a video.

## 12. Open questions

1. ~~Who gets Photos~~: everyone in `files` (default taken 2026-11-27, can change).
2. **Drive as a library**: no link between Drive and Photos (lip, 2026-11-27; F10 dropped): index a folder of each Drive (`Photos`) as an Immich library,
   the whole Drive, or nothing (copies only, F10)?
3. ~~Group albums~~ (F15): yes, owned by a service account (`IMMICH_SERVICE_EMAIL`), members of the group who are in `files` as editors (default taken).
4. ~~Quota~~: none (lip, 2026-11-27, #11).
5. ~~Leaving the group~~: disable, never delete (lip, 2026-11-27, #12). Authelia only lets
   members of `files` sign in to Immich; sftpgo-hooks/group_albums.py revokes the person's
   keys and sessions, sets a random password and quota 0; all undone when they come back.
6. ~~Big uploads~~: over 100 MB through the phone app or Immich web in v1 (default taken).
7. ~~Mobile app sign-in~~: `app.immich:///oauth-callback` is on Authelia's client (done).
8. **Name:** "Photos" in the app bar?

**Zoom** (1.25.0, lip, 2026-12-19): in the viewer a picture can be enlarged up to 6 times (pinch, double-tap, wheel, button, + - 0) and dragged; while it is, a swipe moves it and does not change picture. Past 1.5 times the original is fetched (JPEG, PNG, WebP up to the proxy's limit).
