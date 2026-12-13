# Weather

A city's weather now and for seven days, inside Calendar (**Weather** in the calendar's sidebar, a
page with `calendar: true`, webmail konbi74). The week also shows under the calendar's days, and on a
phone today's sky and temperature stand in place of Calendar's icon. The last city searched is kept
with the account (synced), so it is the same on every device.

Data: [Open-Meteo](https://open-meteo.com) (CC BY 4.0), asked by the browser, which sends it the
city searched and the usual connection address. Its free service is for non-commercial use: a
commercial konbi needs its paid plan or another source.

`npm test`, `npm run package`.

The day chosen is drawn large, Mount Fuji under its sky (`src/ui/fuji.js`, one scene per kind of weather and one for a clear night), with the week under it and the temperature hour by hour.
