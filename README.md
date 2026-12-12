# Weather

A city's weather now and for seven days, inside the webmail. The week also shows under
the calendar's days. Reached from the Home page only:
the webmail keeps it out of the app bar (`HOME_ONLY`, konbi-bulwark `lib/home/layout.ts`).

Data: [Open-Meteo](https://open-meteo.com) (CC BY 4.0), asked by the browser, which sends it the
city searched and the usual connection address. Its free service is for non-commercial use: a
commercial konbi needs its paid plan or another source.

`npm test`, `npm run package`.
