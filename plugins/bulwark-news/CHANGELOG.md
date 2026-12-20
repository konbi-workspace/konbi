# Changelog

## news-service 1.4.10

- Articles are no longer cleaned by the server's own rules (`noise.txt`, lines repeated across a site, menus and short lines around the text): the feed's text, or Miniflux's scraper. Rules are per source; with scraper or rewrite rules, the source's pages are read.

## 2.17.0

- Publish to Memos takes the article's first picture along, as an attachment of the memo (the text alone is kept when the picture can't be added).

## 2.16.2

- The Categories heading looks like Mail's section headings (14 px, semi-bold, grey chevron).

## 2.16.1

- The menu's **Categories** heading is larger and bold.

## 2.16.0

- The side menu's categories stay folded or unfolded as they were left, after a reload and on the person's other devices.

## 2.15.5

- With the read ones shown, the menu's categories and counts follow: a category whose stories are all read is listed, and each counts its stories read or not (needs news-service 1.4.6).

## 2.15.4

- Publish to Memos wears konbi's Memos icon (the one on Home), not the Memos logo.

## 2.15.3

- Categories in the side menu are words only, without icons.

## 2.15.2

- The side menu's entries have their icons back; only the section headings are words only.

## 2.15.1

- The side menu's first level is words only; the levels under it keep their icons.

## 2.15.0

- On a phone, one header: the webmail’s takes the view’s title, buttons and menus (needs konbi88).

## 2.14.0

- Every view has its address (a category, the sources, the open article): the browser's Back closes the article, then returns to the list before.

## 2.13.0
- Each category has its own coloured icon in the menu (by its name, else a folder).

## 2.12.1
- The weather of 2.12.0 is taken out again: it belongs in Calendar (the Weather plugin, 1.3.0).

## 2.11.0
- The number of stories left to read on Feed's icon in the bar, as Mail counts its unread
  (needs news-service 1.4.3).

## 2.10.0

- Publish to Memos shows its progress, and wears the Memos logo.

## 2.9.0

- An article can be published to Memos (a private memo: title, source, first lines, address).

## 2.8.1 (2026-12-12)

- The widget on the webmail's Home page is removed.

## 2.8.0 (2026-12-12)

- A widget on the webmail's Home page: the unread stories at the head of the feed.

## 2.7.0 (2026-12-12)

- The YouTube video feature is removed (YouTube refuses to play its videos embedded here).

## 2.6.0 (2026-12-12)

- A video plays in the webmail's own small window (the page's frame is sandboxed and stopped the embedded player); it starts when the article is opened and goes on while you read. No picture is repeated after it.

## 2.5.2 (2026-12-12)

- A YouTube video starts playing as soon as its article is open.

## 2.5.1 (2026-12-12)

- Adding a YouTube channel is no longer refused as 'excerpts only'; an already followed feed says so.

## 2.5.0 (2026-12-12)

- A podcast episode in the news has a Listen button: the sound is fetched in pieces and played in the article.

## 2.4.1 (2026-12-12)

- A YouTube video plays in the article (privacy-enhanced player, loaded on a click), with a link to YouTube.

## 2.4.0 (2026-12-12)

- Pictures come in one request when the server has them ready; the last news are kept in the plugin's storage.
- Opening an article no longer fetches its page when the feed already gives the whole text; a YouTube video shows its picture and a Watch button.

## 2.3.0 (2026-12-12)

- Faster display: the last news shown are kept in the browser and appear at once while the server answers, and the pictures already seen come from the browser's own cache (800 kept).

## 2.2.1 (2026-12-12)

- The menu does not list an empty category (the open one stays).

## 2.2.0 (2026-12-12)

- Explore and Podcasts are removed from Feed (menu, pages, texts). The news and the sources stay.

## 2.1.0 (2026-12-12)

- **Explore as a directory, in the style of the web's early ones**: the front page lists every category with its sub-categories as links and counts; a category page lists its sub-categories and then its sites, each with a line about it (the site's own description); a trail (Directory › Category › Sub-category) and a search that can stay in the category shown.
- **Podcasts have a directory too**: 59 French and English shows in categories (news, history, science, tech, economy, crime, humour, sport, English), found by browsing, not only by typing a name; the typed search adds what the fyyd directory knows. Needs news-service 1.2.0.
- The article list is 384 px wide, as Mail's list.

## 2.0.3 (2026-12-12)

- The list of categories in the left menu folds, with a chevron on its title.

## 2.0.2 (2026-12-12)

- Left menu 256 px wide, as Mail and Calendar.

## 2.0.1 (2026-12-12)

- The reading pane has the same background as Mail's (class and pane marker, so themes treat it alike).

## 2.0.0 (2026-12-11)

- **Renamed Feed** (names shown; id, service and credential stay `news`).
- **Podcasts**: follow shows, hear their episodes, resume where you stopped. The sound goes on in the other apps, with five small bars in the app bar (webmail konbi51). Needs news-service 1.1.0.
- **Explore**: the directory of sites and podcasts to follow, by category, language and "readable here".

## 1.15.0 (2026-12-11)

- With "no translation", an article in another language than the webmail's has a Translate button.

## 1.14.0 (2026-12-11)

- Japanese among the reading languages, with translation (server).

## 1.13.2 (2026-12-11)

- Same as 1.12.1: the trial of a directory of sites was dropped.

## 1.12.1 (2026-12-11)

- Blogs are looked up for every category you add, not only for places; the search for sources
  starts as soon as the news are there.

## 1.12.0 (2026-12-11)

- Every category is in Sources, the ones added first, each with its removal button.
- News are kept two weeks (server).

## 1.11.1 (2026-12-11)

- For a category that is a country, a region or a town, blogs about it are suggested too.

## 1.10.1 (2026-12-11)

- The front page tried in 1.10.0 is gone: the pane is as in 1.9.0.

## 1.9.0 (2026-12-11)

- A source whose articles can only be read as excerpts is refused when added, and removed if
  already followed. Menus and banners before an article and after it go, on any site.

## 1.8.2 (2026-12-11)

- The reading language's list shows the flags.

## 1.8.1 (2026-12-11)

- Small flags show languages: on each article, its source, the suggestions and the reading language.
- Suggestions come in several languages (French, English, German, Spanish, Italian, Portuguese,
  Dutch, Japanese), mixed. Translation stays between French, English and German.

## 1.7.0 (2026-12-10)

- Reading language: automatic (the webmail's), English, French or German. Titles and opened
  articles are translated on the server (OPUS-MT, CTranslate2); the original stays one click away.

## 1.6.0 (2026-12-10)

- The webmail's keyboard shortcuts help has a News tab (konbi-bulwark konbi43).
- Top stories have a large picture, fetched before the others.

## 1.5.0 (2026-12-10)

- "Tags" are called categories.
- Every unread story is listed (no more 40, nor 5 a source), so a category's count is its number
  of lines; "All" has one too. A story told several times is read once.

## 1.4.0 (2026-12-10)

- Articles lose the lines sites put around them (regular expressions on the server, `noise.txt`),
  and a source's settings take one's own: "lines to remove". RE2 in the credits.

## 1.3.6 (2026-12-10)

- Only unread articles are listed; read ones are an option. What is read during a visit stays
  listed, greyed, until the next one.

## 1.3.5 (2026-12-10)

- No "fetch the whole article" setting: an opened article is always read whole.

## 1.3.4 (2026-12-10)

- No keyboard icon above the list (the webmail's bar has one); "?" still lists the News keys.

## 1.3.3 (2026-12-10)

- Sources: what is clicked shows at once, the message stays in sight, and the page follows the
  server's work until it is done.

## 1.3.2 (2026-12-10)

- Going back with the keys, a row above the view goes to the bottom of the list.

## 1.3.1 (2026-12-10)

- With the keys, a row below the view goes to the top of the list, and after the last article
  comes the first (before the first, the last).

## 1.3.0 (2026-12-10)

- Keyboard shortcuts and navigation, those of Mail where it has the action; "?" lists them.
- Read and unread: opening marks as read, mark all, unread only; the tags count what is left.
- Miniflux's settings: for one source in Sources (name, tag, scraper, rewrite and filter rules,
  user agent, pause); Settings → News has OPML import and export, fetching now.
- Credits in Settings → News.

## 1.2.0 (2026-12-10)

- A reading pane beside the list: the article read from its page (Miniflux's scraper), else what
  the feed gives. On phones and narrow windows it takes the list's place.

## 1.1.1 (2026-12-10)

- Pictures are asked for four at a time: asking for all at once made the webmail refuse most of
  them, and now and then what was clicked meanwhile (adding a tag).
- The page takes the whole height: the left menu reaches the bottom.

## 1.1.0 (2026-12-10)

- Laid out like the other apps: a left menu (All, the tags, Sources at the foot), a header, and
  the news in the main column. On phones the menu opens from the header.

## 1.0.0 (2026-12-10)

First version: the news-service prototype as a native app, per person.
