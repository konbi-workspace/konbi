# Weather

A city's weather now and for seven days, inside Calendar (**Weather** in the calendar's sidebar, a
page with `calendar: true`, webmail konbi74). The week also shows under the calendar's days, and on a
phone today's sky and temperature stand in place of Calendar's icon. The last city searched is kept
with the account (synced), so it is the same on every device, and it shows as soon as it arrives
from the account (`api.storage.onChange`, webmail konbi103).

Data: [Open-Meteo](https://open-meteo.com) (CC BY 4.0), asked by the browser, which sends it the
city searched and the usual connection address. Its free service is for non-commercial use: a
commercial konbi needs its paid plan or another source.

`npm test`, `npm run package`.

The day chosen is shown large, its figures beside Mount Fuji, with the week under it and the
temperature hour by hour. Fuji is the mountain of the konbi logo, one line, with one sign for the
sky (`src/ui/fuji.js`: eight skies, a thicker line in the week's tiles), in the theme's colour.
