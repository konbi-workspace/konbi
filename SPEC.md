# News app: specification

State on 2026-12-10, branch `feat/news` (konbi/infra#153).

- One page on the webmail's NEWS side, two views: **News** and **Sources**.
- News: tags in a column (filter, add one); top stories (several sources), then the others, one tag
  after the other. Each row: title, source (both open in a new tab), time, tag, related articles,
  a picture when there is one.
- Sources: add by address (feed, else RSS-Bridge, else the page itself; paid sources refused),
  followed and suggested sources per tag, remove tags.
- Per person. Everyone with a mail account; the page is added only for who is given a key.
- A tag a person adds is searched in Bing News: the one thing that leaves the server.
- Pictures are fetched and made small by the server: the reader's browser calls no other site.

Not yet: read later into Drive, share by mail, newsletters, morning summary.
