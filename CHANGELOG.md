# Changelog

## 0.5.0

- Film posters are back, asked of the server (base64) like Feed does its pictures, not fetched from the image server by the page.

## 0.4.1

- Pictures removed (events and film posters): they did not show.

## 0.4.0

- Removed the cinemas around and the "shown near you" mark on films (no source for screenings).
- Every outing has a picture: its own when the organiser gave one, else a banner in its kind's colour.

## 0.3.1

- The page scrolls.
- Films: the cinemas around the city (OpenStreetMap), and "Shown near you" on a film a nearby event names. TMDB gives no screening times, so the other films are not confirmed.

## 0.3.0

- A picture on each outing and film that has one (OpenAgenda thumbnails, TMDB posters), fetched by the webmail and shown from memory.

## 0.2.2

- "More information" opens through the webmail (the plain link was blocked in the page).
- "Add to my calendar" on each outing (needs calendar:write).

## 0.2.1

- A colour for each kind of outing (and for films): accent on the card, a dot on the chips.

## 0.2.0

- A page of Calendar (like Weather), with its own tile on Home.
- "In cinemas this week" (Wednesday to Tuesday), from TMDB through the server; needs a key entered under Settings, Services.

## 0.1.0

- First version: events near a city from OpenAgenda open data, Home page only.
