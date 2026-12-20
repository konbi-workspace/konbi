# bulwark-pomodoro: Time

Time on tasks, a stopwatch and focus in the konbi webmail, as one app on Home. The plugin keeps the
id `pomodoro`, from when it was only that.

- **Timer**: a stopwatch on a task (or on a few words), as on a forge ticket: stop it, start it
  again, its time adds up. Several may run, up to 30 are kept until removed.
- **Stopwatch**: laps, pause; once stopped, **Put in the calendar**.
- **Focus**: the Pomodoro method (25 minutes of focus, 5 of break, 15 after every fourth), on a
  task from one's tasks or on a few words. A finished focus can be noted in the calendar.

The webmail's bar (konbi114) shows the focus counting down, else the time on the task being
timed; a notification says when a focus or a break ends. Everything lives in the browser: it is not carried to other devices, and
nothing rings while the webmail is closed.

`npm test`, `npm run package`.
