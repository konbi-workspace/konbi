# bulwark-immich: specification

Draft, 2026-11-27. A **Photos** app inside Bulwark, driving [Immich](https://immich.app)
3.4 through its API: the team's photos and videos, albums, people, search, sharing,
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
come from an outside server the sandbox can't reach), face training settings, admin
settings (they stay in Immich, behind Authelia), duplicates, workflows.

## 2. Immich in the stack

| | |
|---|---|
| Version | `ghcr.io/immich-app/immich-server:v3.4.2` + `immich-machine-learning:v3.4.2`, Valkey 9 and Immich's Postgres (VectorChord) image, pinned as in the release compose *(running in dev)* |
| Address | `https://photos.<domain>`: Immich web and the mobile apps' server URL. API at `/api` |
| Sign-in | OIDC with Authelia: auto register, auto launch, `preferred_username` as storage label, quota from a claim (§3). Password login stays on, for the plugin's connect service only (§3) |
| Config | An `IMMICH_CONFIG_FILE` (YAML, in `infra/stack/immich/`): OAuth, machine learning, storage template, external domain, scans. It locks those settings in Immich's UI: config as code like Stalwart's plans |
| Storage | Uploads in the `immich-data` volume (Immich's own layout, storage template `{{y}}/{{y}}-{{MM}}-{{dd}}/{{filename}}`). Drive's storage mounted read-only at `/drive` for external libraries (F10) |
| Machine learning | CLIP smart search (`ViT-B-32__openai`), faces (`buffalo_l`), OCR (`PP-OCRv5_mobile`) on CPU. First indexing of a large library takes hours; the dev server has 6 cores and 11 GB (Immich uses about 2 GB idle) |
| Backups | Immich's database dumps (admin) plus the `immich-data` volume |

**Resources:** the ML container can take 2–4 GB while indexing. A production server needs
at least 4 cores / 8 GB more than the rest of the stack, or ML on a separate machine
(`machineLearning.urls`).

## 3. Accounts and access

- **Who:** members of an LLDAP group **`photos`** (open question 1). Immich accounts are
  created by OIDC on first web/app sign-in, or by the connect service (below) on first
  plugin use, whichever comes first; matched by email. Storage label = LLDAP uid.
- **Quota:** an LLDAP attribute `immichQuota` (GiB) exposed by Authelia as the claim
  `immich_quota`; empty = the default from the config (open question 4).
- **Admins:** `lldap_admin` members get Immich's admin role through the claim `immich_role`.
- **The plugin's key:** Immich has no admin endpoint that makes an API key for another
  user *(checked: none among the 199 paths)*. So a **connect service** (in `infra/stack`,
  next to sftpgo-hooks' connect, same one-click flow: a tab, Authelia sign-in, Allow)
  does, with Immich admin rights:
  1. find the user by email (`GET /admin/users`), or create them (`POST /admin/users`);
  2. set a random password (`PUT /admin/users/{id}`), sign in with it (`POST /auth/login`),
     create an API key named "Bulwark (konbi)" with only the plugin's permissions (§8),
     sign out (`POST /auth/logout`) *(all checked)*;
  3. hand the key to Bulwark's credential proxy (like Drive's SFTPGo key). The key never
     reaches the browser.
  The random password is never shown or kept; people sign in to Immich with OIDC.
  Reconnecting replaces the key (the old one is deleted).
- **Leaving the group:** the hook disables the Immich user's sign-in (Immich `PUT
  /admin/users/{id}` can't lock without deleting; open question 5) and deletes the
  plugin key; their pictures stay until an admin deletes the account.

## 4. Where it shows up in Bulwark

| Surface | Used for |
|---|---|
| `app-page` (fill), **Photos** in the app bar | The app: F1–F9 (left menu like Drive: Photos, Albums, People, Places, Search, Favorites, Archive, Trash, Shared links) |
| `composer-attach-menu` | F11 **Attach from Photos** |
| `composer-options-menu` | F12 **Share an album…** (a link in the message) |
| `attachment-menu` / `attachment-actions` | F13 **Save to Photos** on image and video attachments |
| `reader-actions` | F13 **Save all pictures to Photos** |
| `file-actions` (Drive) | F10 **Add to Photos** on pictures in Drive |
| `sidebar-widget` (mail) | F14 **On this day** (memories), optional |
| `settings-section` | Connect / disconnect, the phone app (QR code with the server URL) |
| `command-palette` | "Photos: search", "Photos: upload", "Photos: albums" |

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
  size, people in it (rename a face here), albums it's in, description (editable).
- Actions: favorite, add to album, share, download original, rotate (Immich's
  non-destructive edit, if exposed: `/assets/{id}/edits`), delete, **Add to Drive**,
  **Attach to a new message**.

### F3 Albums
- My albums and albums shared with me, as cards (cover, count, dates, shared with).
- Create, rename, describe, change cover, delete; add or remove photos (from the
  timeline selection, or a picker); share with konbi members (from the directory) as
  viewer or editor; activity (likes, comments) shown read-only in v1.
- **Group albums** (F15) are marked and can't be deleted from here.

### F4 People
- Faces Immich found, by number of photos; name a person (offer names from Contacts),
  hide, merge two people; a person's photos as a timeline.
- Searching "Alice" also finds photos of the person named Alice.

### F5 Search
- One search box: **smart search** (CLIP: "beach at sunset", "whiteboard with diagrams")
  and **text in pictures** (OCR: receipts, slides), plus filters: people, place (city,
  country), dates, camera, file type, favorites (`POST /search/smart`, `/search/metadata`).
- Results as a grid; same selection actions as the timeline.
- Suggestions while typing (`GET /search/suggestions`).

### F6 Places
- Cities and countries with a cover photo and count (`GET /search/cities`); a place's
  photos. No map in v1 (§1).

### F7 Upload
- Drop files on the app or **Upload**: pictures and videos from the computer, with
  progress; duplicates are skipped (Immich checks the checksum, `POST /assets/bulk-upload-check`).
- Files over 100 MB go up in a different way (§7, upload).
- Upload into an album directly.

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
- A picker (timeline, albums, search) like Drive's; pick photos; options: **original**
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
  owned by an Immich service user `konbi`. Members join and leave with the group (a sync
  in the connect service, every minute like Drive's). What members add stays theirs;
  the album shows it to the group.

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
album.* albumAsset.* albumUser.* timeline.read timeline.download person.read person.update
person.merge face.read memory.read map.read search… sharedLink.* tag.read
duplicate.read user.read server.about` (exact list fixed in M1; never `admin*`,
`systemConfig*`, `apiKey.*`, `session.*`, `library.*`).

## 9. Errors and edge cases

- Immich down or not connected: the app says so, with Retry or Connect.
- Machine learning still indexing: search says "still indexing N photos", faces fill in
  later.
- A photo deleted elsewhere while open: the viewer moves to the next one.
- Offline assets (external library file gone): shown greyed with "missing from Drive".
- Big selections (zip > 4 GB, add 10,000 to an album): done in batches with progress.

## 10. Milestones

| | Contents |
|---|---|
| M0 | Immich in the stack (running since 2026-11-27), config file, OIDC with Authelia, `photos` group, connect service; spike: thumbnails through the proxy (timing), video player page, rate limit patch in our Bulwark fork |
| M1 | The app: F1 timeline, F2 viewer (photos, small videos), F7 upload, F8 |
| M2 | F3 albums, F9 shared links, F2 big videos |
| M3 | Mail: F11 attach, F12 share an album, F13 save from mail |
| M4 | F4 people, F5 search, F6 places |
| M5 | F10 Drive and Photos, F15 group albums, F14 on this day |

## 11. Testing

Unit tests (vitest) for the API client, the timeline layout, the thumbnail cache and
queue, the connect flow. Playwright in `infra/stack/tests`: connect, upload a picture,
see it in the timeline, open it, add to an album, share a link and open it signed out,
attach it to a mail (resized) and check the attachment, save an attachment to Photos,
search by text in a picture (OCR), play a video.

## 12. Open questions

1. **Who gets Photos:** a new LLDAP group `photos`, or everyone in `files` (Drive)?
2. **Drive as a library:** index a folder of each Drive (`Photos`) as an Immich library,
   the whole Drive, or nothing (copies only, F10)?
3. **Group albums** (F15): wanted, and owned by a `konbi` service user?
4. **Quota:** a default per person (e.g. 50 GiB) and an LLDAP attribute to change it?
5. **Leaving the group:** disable the Immich account (keep the photos) or delete it after
   a delay?
6. **Big uploads (> 100 MB)** from the plugin: needed in v1, or phone app / Immich web?
7. **Mobile app sign-in:** Authelia needs the `app.immich:///oauth-callback` redirect
   (Immich's mobile scheme) on the client; fine?
8. **Name:** "Photos" in the app bar?
