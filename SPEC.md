# Feed app (once News): specification

State on 2026-12-10, branch `feat/news` (konbi/infra#153).

- One page on the webmail's NEWS side, framed like the other apps: a left menu (All, the categories with
  "+" to add one, **Sources** at the foot), a header naming what is shown, and the content. On phones
  the menu covers the page while open.
- Reading: a title opens in a pane beside the list (in its place under 1000 px). The server reads
  the page with Miniflux's scraper, keeps the feed's text when that is longer, and sends text blocks
  and pictures of its own: no HTML of another site reaches the browser. An excerpt is said to be one. Lines are then removed by regular
  expressions (RE2): the service's `noise.txt` (drop a line, start here, end here) and each source's
  own.
- News: all, or one category; top stories (several sources), then all the others, one
  category after the other; the counts are the unread lines. Each row: title (reads it), source (opens its site), time, category, related articles,
  a picture when there is one.
- Sources: add by address (feed, else RSS-Bridge, else the page itself; paid sources refused),
  followed and suggested sources per category, remove categories.
- Read: opening an article marks it; "m" and "mark all". Remembered by the server. Only unread articles are listed unless read ones
  are asked for; those read during a visit stay until the next (another category, Sources, "r").
- Reading language (foot of the left menu): automatic (the webmail's), English, Français, Deutsch, 日本語,
  or no translation (an opened article then has a Translate button, into the webmail's language); kept per person on the server. Titles written in another of the four are
  translated behind (the title's tooltip has the original), articles when opened, with "See the
  original". A translated block loses its inline links and bold; code is left as is; past 30,000
  characters an article stays as written. Other languages and category names are not translated.
- A category the person added, and one that is a country, a region or a town (OpenStreetMap says
  so), also gets blogs about it, found in the directories of Feedly and WordPress.com: only its
  name leaves.
- A small drawn flag shows the language of each article and source, of each suggestion and of the
  language read in (fr, en, de, es, it, pt, nl, ja). Suggestions come from sites in these
  languages, taken in turn, so that one language does not fill the list.
- A source whose articles can mostly (more than half of the last six) not be read whole here
  (under 800 characters) is refused when added, suggested no more, and removed if followed.
- What frames an article goes, on any site: short lines that are no sentence before the first
  paragraph and after the last, and lines that other articles of the same site have too.
- Keys: j/k or arrows, Enter, Esc, Space, v, m, Shift+A, u, r, ?. Never while typing.
  The list goes round, and a row below the view goes to its top, one above to its bottom.
- A source's Miniflux settings open under it. Settings → News: OPML import and export, fetch now,
  the keys, credits. An import takes public addresses only.
- Per person. Everyone with a mail account; the page is added only for who is given a key.
- A category a person adds is searched in Bing News: the one thing that leaves the server.
- Pictures are fetched and made small by the server: the reader's browser calls no other site.

Not yet: read later into Drive, share by mail, newsletters, morning summary.

## Podcasts and Explore (2.0.0)

- The app is called **Feed**; its id, service and credential keep the name `news`.
- **Podcasts** (left menu): follow a show by the address of its feed (or find it in Explore); the episodes to hear
  across shows, then the shows, each with its episodes. An episode is fetched whole, in pieces, then played; where it
  stopped is kept on the server (resumes there) and heard to the end marks it read. The next episode of the list follows.
  The player is one audio element for the life of the frame: the page is kept loaded, so it goes on in the webmail's other apps,
  and the app bar shows five small bars (`ui.setPlayer`, konbi51+) that lead back here. The shows are Miniflux feeds in
  a category the news ignore.
- **Explore** (left menu): the directory in categories and sub-categories, as Yahoo had it. Filters: search, language,
  sites or podcasts, "readable here" (free, whole articles). Podcasts are looked up by name in fyyd: only the words typed leave the server.
  "Follow" adds the source in its category when that is one of the person's, or the show.

