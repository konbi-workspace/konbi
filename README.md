# Events

What is on near a city: concerts, shows, exhibitions, food and drink, markets, family outings. An app
of the **Home** page only (no rail pin, no calendar flag). Pick a city (kept with the account, like
Weather's but its own), a period (today, weekend, 7 days, 30 days) and a kind.

Data: [OpenAgenda](https://openagenda.com) open data (public events published by their organisers),
served by OpenDataSoft's public API: no key. The browser asks it for the events within 20 km of the city;
only the city's coordinates and the usual connection address leave. Kinds are guessed from titles and
keywords (`src/lib/events.js`). Webinars and what already ended today are left out. Bars and restaurants
show only when they publish an event.

`npm test`, `npm run package` (writes `bulwark-events.zip`).
