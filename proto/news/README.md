# NEWS: prototype (branch feat/news, dev only)

Miniflux collects; `news` sorts by meaning with a small model in its image
(paraphrase-multilingual-MiniLM-L12-v2, CPU) and proposes feeds from the sites the articles link
to. Not part of the stack: no sign-in, one person, everything on 127.0.0.1.

    cd proto/news
    printf 'DB_PASSWORD=%s\nMINIFLUX_PASSWORD=%s\n' "$(openssl rand -hex 16)" "$(openssl rand -hex 16)" > .env
    docker compose up -d --build

From another computer: `ssh -L 8085:127.0.0.1:8085 <dev server>`, then http://localhost:8085.
On dev it is also at https://news.dev.konbi.cc, behind a password (user `lip`, `WEB_PASSWORD` in
`.env`): a block in the Caddyfile of Forgejo's web server.

Themes: `themes.json`. Starting feeds: `feeds.txt`. Stop: `docker compose down` (`-v` erases).

## First measures (2026-12-10, dev)

First themes: 267 articles from 11 feeds sorted in 10 s; looking for sources, 2 min; `news` holds about 780 MB.
14 stories told by several sources, all rightly grouped (read by their titles). Close texts alone
grouped unrelated articles on a broad subject: the titles must be close too. 4 feeds proposed:
2 good, 1 aggregator, 1 weak. onnxruntime 1.32 carries telemetry to Microsoft: 1.20.1 is pinned.

With ten themes and 30 feeds: 651 articles sorted in 30 s, about 770 MB. Each feed about one thing
sits in a Miniflux category named after its theme. New sources, looked for theme by theme: 77 sites
tried, 1 proposed (2026-12-10): links alone find little for travel, Japan or a city.

## Sources (2026-12-10)

The `Sources` page adds a site by its address and removes one. `sources.py` takes its feed (the address,
the declared one, a usual place) or else reads the articles linked on that page itself (no
JavaScript is run). Paywalls: the mark given to search engines (`isAccessibleForFree`), else known
wordings. Half or more paid: refused; less: the paid articles are hidden. `lemonde.fr`,
`leparisien.fr` and a few others turn this reader away: they are refused by name.

RSS-Bridge (`bridge.py`) serves the sites without a feed to Miniflux: a bridge made for the site,
else the generic `CssSelectorBridge` with the folder of the articles found on the page; the own
reader remains the last resort. Its page, to build a bridge by hand, is only on 127.0.0.1:8087
(tunnel); paste the feed address it gives into the `Sources` page. Miniflux is allowed to fetch private
addresses so that it can reach it.

Suggestions sit on the same page, under their theme (add or ignore). They come from `catalog.txt`
(sites chosen by hand) and from the sites the articles link to; a round runs every 15 minutes and
looks at a site again after 7 days. Every article of every source is checked once for a paywall.

## One news page and tags (2026-12-10)

`Actualités` merges the former two views: the stories told by several sources first, then the rest,
one tag after the other, with the tags in a column. A tag added there (or removed) is a theme like
those of `themes.json`; an added one also subscribes to a Bing News search for its word, which is
the only thing sent outside. The sites found are judged as source suggestions.

Pictures are fetched by `news` itself (feed picture, else the page's `og:image`) and served as small
JPEGs, so the reader's browser calls no other site; a row without one has none. Tags are removed on
the `Sources` page. `Tech et numérique` is a broad theme (`"broad": true`): its feeds' articles go
to a more precise theme when one fits.
