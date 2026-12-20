# Changelog

## 1.25.0

- Zoom in the viewer: pinch or double-tap, wheel or double-click, a button, and the + - 0 keys; drag to move.

## 1.24.0

Immich's machine learning is back in konbi's stack (it starts when needed and stops when idle), so:

- **Search** is back in every view's header: it finds photos by what they show ("beach").
- **People** is back: the menu row, a person's photos (with Rename), and the names in a photo's information.

## 1.23.0

- Select photos, **Reduce**: download lighter copies (one file, or a zip), with the same compression as
  Drive’s. The photos themselves do not change.

## 1.22.0

- A badge on the Photos icon: how many photos and videos arrived since Photos was last open, yours and
  new uploads in shared albums. Opening Photos removes it.

## 1.21.0

- In the photo viewer, J goes to the next photo and K to the previous one, vi style, as in Mail.

## 1.20.2

- The side menu's entries have their icons back; only the section headings are words only.

## 1.20.1

- The side menu's first level is words only; the levels under it keep their icons.

## 1.20.0

- On a phone, one header: the webmail’s takes the view’s title, buttons and menus (needs konbi88).

## 1.19.1

- On a phone, one header: the webmail’s shows the view’s title, its count and the menu button (needs konbi85).

## 1.19.0

- Tags look as in the other apps: the tags icon for the section, each tag its own icon in its colour.

## 1.18.2

- Fixed: Photos crashed as soon as the menu had tags to list.

## 1.18.1

- Fixed: choosing a tag shows its photos (the view stayed empty).
- Drag photos, one or the whole selection, onto a tag of the menu to tag them.
- A photo that cannot be tagged (someone else's) now says so.

## 1.17.1

- Publish to Memos shows konbi's Memos icon, not Memos' own logo.

## 1.17.0

- The menu lists the tags under Favorites, to fold; a tag shows its photos.

## 1.16.0

- Photos are tagged with konbi’s tags: **Tags** on a selection or in the viewer. They appear under the tag in the Tags app.

## 1.15.0

- The menu lists the albums under Albums; the arrow beside it unfolds and folds the list, as you left it (folded at first).

## 1.14.0

- Publish to Memos shows its progress and when it is done, and wears the Memos logo.

## 1.13.0

- Photos can be published to Memos (one private memo, up to ten pictures), from a photo or a selection.

## 1.12.1 (2026-12-12)

- Left menu 256 px wide, as Mail and Calendar.

## 1.12.0 (2026-12-10)

- Credits in Settings: the software this app is built on, with licences and sources.

## 1.11.0 (2026-12-10)

- A server with no public address (its address inside the stack, `http:`) is supported: shared
  links, the phone app page and "Open in Immich" are then left out.
- A key stored for the server's earlier address is replaced by itself.

## 1.10.0 (2026-12-05)

- **The foot of the left menu is one line, as tall as the bar under the list:** the meter and the space used. A warning follows it in colour; the tooltip has all of it.

## 1.9.0 (2026-12-05)

- **The number of photos and videos is back in the bar under the view,** on the right pane. The foot of the left menu keeps the meter, used and allowed, and no longer says what is free.

## 1.8.0 (2026-12-05)

- **The space used is at the foot of the left menu,** as in Drive: the meter, used and allowed, what is free, how many photos and videos. The bar at the bottom keeps the items listed or selected. On phones the figures are in the menu.

## 1.7.0 (2026-12-05)

- **A status bar at the bottom,** the same as Drive's: the space used and allowed with a meter (amber from 90 %, red when full), what is free, how many photos and videos in all, and on the right the items listed or selected. The figures are Immich's.

## 1.6.1 (2026-12-05)

- **Photo editor:** "Edit photo" in the viewer turns, mirrors, crops by dragging, changes brightness, contrast and saturation, and can make the picture smaller. "Save a copy" uploads it as a new photo with the original's date and description (into the open album too); the original is never changed. The same editor as Drive's, from one shared place (`konbi-photo-editor`, the submodule `shared/photo-editor`), in the browser, no library.

## 1.5.4 (2026-12-04)

- Texts name no brand, so the stack can be installed under any; group albums are recognised whatever the brand in their description.

## 1.5.3 (2026-12-03)

- A video's length shows as minutes and seconds (**▶ 0:06**) in the grids; it showed Immich's milliseconds (▶ 6000).

## 1.5.2 (2026-12-02)

- The full-screen viewer uses the theme's colours and the kit's icons (heart, info, plus, link, mail, download, trash, close, arrows) instead of text symbols and emoji.

## 1.5.1 (2026-12-01)

- The phone's upload button stays round under themes that restyle buttons (Aurora Glass). The theme's gradient and glow reach it with webmail konbi27 or later.

## 1.5.0 (2026-12-01)

- **Phones:** a round **Upload** button at the bottom right of the timeline and of your albums, as in Mail and Contacts (on phones, Upload was only inside the menu). It is hidden while pictures are selected and while one is open.

## 1.4.0 (2026-12-01)

konbi's stack no longer runs Immich's machine learning (infra README), so what needed it is gone:

- **Search** is removed from every view's header (it searched by what pictures show).
- **People** is removed: the menu row, a person's photos, and the names in a photo's information.
- Old addresses of both lead to the timeline.

## 1.3.0 (2026-11-30)

- **People** appears only where the server looks for faces, which konbi now leaves off (SPEC F4;
  infra README, "Optional parts"). Elsewhere an address of People leads to the timeline.

## 1.2.0 (2026-11-30)

- Photos has **no settings** any more (SPEC F16): its page under Settings → Add-ons (the connected account, **Open Photos**, the phone steps) is gone. The phone guide stays in the app, **Phone & apps**.
- The account settings of 1.1.0-1.1.2 (never pushed) are removed too, and the plugin's key is back to the rights it had.

## 1.0.4 (2026-11-27)

- Search sits on the right of the view header, like Drive.

## 1.0.3 (2026-11-27)

- **Search** moves from the menu to each view's header, like Drive's filter (an icon on phones);
  Enter runs the smart search.
- The upload button in the menu header is Drive's (same component and icon).

## 1.0.2 (2026-11-27)

- **Upload** moves to the menu header (icon, like Drive): into the open timeline or album you own,
  else into the timeline, which opens. Drop on the timeline still works.

## 1.0.1 (2026-11-27)

- No footer under the side menu (signed-in line and Open Immich link; Open Immich stays on Phone & apps).

## 1.0.0 (2026-11-27)

First stable release. Photos inside Bulwark, each person with their own Immich key, given
automatically (no setup):

- The app: timeline, viewer, upload, favorites, archive, trash, albums, shared links, people,
  places, smart search, On this day, group albums (one per team group), Phone & apps page.
- Mail: attach from Photos (smaller pictures or originals, or a link), share an album in a
  message, save pictures from a message.
- Sign-in to Immich (web and phone app) with konbi (Authelia).
- Not in 1.0: playing videos over 25 MB in place (Open in Immich), merging people, search
  filters. Drive and Photos stay separate (Add to Drive dropped).

## 0.8.0 (2026-11-27)

- Removed **Add to Drive** (0.6.0) and its Drive credential: Photos and Drive stay separate.

## 0.7.0 (2026-11-27)

- **Phone & apps** page: Immich app store links (App Store, Google Play, F-Droid), setup steps
  with the server address, Immich on the web, import tools (immich-go, Immich CLI).
- **Group albums** marked in the album list; **On this day** strip above the timeline.
- Settings → Add-ons → Photos: account and phone setup. Big videos: Open in Immich button.

## 0.6.0 (2026-11-27)

- **Add to Drive** (selection and viewer): the originals go to the Drive folder Photos,
  never replacing a file. Photos has its own Drive key, given automatically.

## 0.5.0 (2026-11-27)

- **Mail**: Attach > **From Photos** in the composer (smaller pictures by default, or the
  originals; or insert a link instead); Options > **Share a Photos album…** puts a link
  card in the message (30 days, no account needed); **Save to Photos** on a picture or
  video attachment; **Save pictures to Photos** on a message (duplicates are skipped).
- Command palette: Photos, albums, shared links.

## 0.4.0 (2026-11-27)

- **The app**: a left menu like Drive's (Photos, Albums, People, Places, Favorites,
  Archive, Shared links, Trash) and a search box; each view has its own address.
- **Select** photos (round check, shift-click for a range, a whole month): favorite,
  add to album, share link, download (zip for several), archive, delete.
- **Upload** (button or drop): duplicates skipped by checksum; over 100 MB refused with a
  pointer to the Immich app. Uploads into an album from the album.
- **Albums**: create, rename, delete, share with members (viewer or editor), public link.
- **Shared links**: expiry, downloads, place details (off by default), password; a list
  to copy, open and revoke.
- **Trash** with restore, delete for good and empty; **archive** and **favorites** views.
- **People** (name a person), **places** (cities), **smart search** (Immich's CLIP).
- Viewer: favorite (F), info panel (I) with an editable description, add to album,
  share, download, delete or restore, swipe on touch screens.
- Texts in English, French and German.

## 0.3.0 (2026-11-27)

- **Each person sees their own photos.** The plugin's key is the person's own Immich key,
  which Bulwark gets by itself from konbi's provisioning service: no sign-in step.
  "Connect Photos" (a tab and Allow) only shows on a Bulwark without provisioning.
- Admin setting is now just the Photos server (`serverUrl`); the shared POC key is gone.

## 0.1.0 (proof of concept, 2026-11-27)

- **Photos** in the app bar: the Immich timeline, newest first, month by month, as justified
  rows; months load as they near the screen, thumbnails when visible (6 at a time, memory
  cache), through Bulwark's proxy.
- Viewer: the picture's preview size; videos under 25 MB as a blob; arrows and Esc.
- One Immich key set by the administrator (no per-user connect yet: SPEC M0).
- Footer with thumbnail timings and proxy-limit waits, for the M0 measurements.
