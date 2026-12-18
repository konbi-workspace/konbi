# Changelog

## 0.5.0

- Word search and sudoku no longer have an entry in Calendar's left menu (`noMenu`): they open from their tiles on Home, at the same `/calendar/…` addresses.

## 0.4.0

- A sudoku of the day, as a second page in Calendar: the same grid for everyone, a mistake costs 30 seconds, ranking of the day and all time.

## 0.3.0

- **Daily ranking** under the grid: everyone who finished the day's grid, fastest first, by first name and the last name's initial. Times go to the server (`admin_games.py`), one best time per person and day.

## 0.2.0

- Each day's time is kept with the account (key `times`, synced, a year at most; the best of the day when a grid is finished again faster). Under the grid, **My times**: the last seven days and the best time.

## 0.1.0

- First version: the day’s word search, in Calendar.
