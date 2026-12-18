# Mots mêlés (konbi)

A new word search every day, as a page inside Calendar (opened from Home; no entry in Calendar's menu). The grid is made in the browser
from the date and the language (French, English, German), so everyone gets the same one;
the day's ranking is the one thing kept on the server. Words found and the time spent are kept for the day, in this browser; each
finished day's time is kept with the account (synced, a year), and the page shows the last seven
days and the best time.

Drag over a word, or tap its first then its last letter. Word lists: `src/lib/words.js`.

`npm run package` builds `bulwark-motsmeles.zip`.

## Sudoku

A second page: the day's sudoku, made from the date with exactly one solution, easy on Monday and
hard on Sunday. The clock starts on Start, a wrong digit adds 30 seconds, and there is no starting again.
The grid in progress is kept with the account. Times are measured in the browser: a ranking between friends.
