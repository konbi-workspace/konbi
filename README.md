# bulwark-news

A **News** app for [Bulwark](https://github.com/bulwarkmail/webmail): your own sources, sorted by
tags on your own server, stories told by several sources first. It sits on the **NEWS** side of
konbi's webmail (konbi-bulwark).

**Status: 1.0.0, first version, not yet tried in the webmail.** The server part (`news-service`,
Miniflux, RSS-Bridge) is in konbi/infra, `stack/news-service`.

| Command | Does |
|---|---|
| `npm install` | dependencies |
| `npm test` | the page and the client, on a stand-in server |
| `npm run package` | `bulwark-news.zip`, the plugin |

Node runs in a container (`node:24-bookworm-slim`). AGPL-3.0.
