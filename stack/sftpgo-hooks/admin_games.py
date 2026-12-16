"""Daily rankings of the games in Calendar (the word search): who finished the day's grid, and how fast.

  GET  /account/games/<game>?day=YYYY-MM-DD   {ranking: the day's [{name, seconds, you}], fastest first,
                                              overall: [{name, wins, podiums, played, best, you}] over the days kept}
  POST /account/games/<game> {day, seconds}   one's own time for the day (the best one stays); answers the same

Games are listed in GAMES. A key of purpose "games" (provision.py, "wordsearch/service") names the
person; the name shown is their first name and the initial of the last. Kept 400 days in
admin-state/game-scores.json (this container only)."""
import json, os, re, threading, datetime
from admin_lldap import Error

GAMES = ("wordsearch", "sudoku")
FILE = os.path.join(os.environ.get("ADMIN_STATE_DIR", "/admin-state"), "game-scores.json")
KEEP_DAYS = 400
MIN_SECONDS, MAX_SECONDS = 10, 86400      # faster than ten seconds is not a finished grid
_lock = threading.Lock()
DAY = re.compile(r"\d{4}-\d{2}-\d{2}")

def _read():
    try:
        with open(FILE) as f: return json.load(f)
    except (OSError, ValueError): return {}

def _write(d):
    tmp = FILE + ".tmp"
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(d, f)
    os.replace(tmp, FILE)

def short(name, uid):
    parts = str(name or "").split()
    if not parts: return uid
    return parts[0] if len(parts) == 1 else f"{parts[0]} {parts[-1][0]}."

def _day(value, today):
    if not DAY.fullmatch(str(value or "")): raise Error("bad day")
    d = datetime.date.fromisoformat(value)
    if abs((d - today).days) > 1: raise Error("bad day")      # a grid is the day's: yesterday to tomorrow, for time zones
    return value

def overall(days):
    """uid -> wins, podiums, days played, best time. Equal times share a place."""
    out = {}
    for scores in days.values():
        for u, s in scores.items():
            place = 1 + sum(1 for other in scores.values() if other < s)
            row = out.setdefault(u, {"wins": 0, "podiums": 0, "played": 0, "best": s})
            row["played"] += 1; row["best"] = min(row["best"], s)
            row["wins"] += place == 1; row["podiums"] += place <= 3
    return sorted(out.items(), key=lambda kv: (-kv[1]["wins"], -kv[1]["podiums"], -kv[1]["played"], kv[1]["best"], kv[0]))

def ranking(game, day, uid, names, data=None):
    days = (data if data is not None else _read()).get(game) or {}
    known = {}
    def name(u):
        if u not in known: known[u] = short(names(u), u)      # one directory lookup per person
        return known[u]
    rows = sorted((days.get(day) or {}).items(), key=lambda kv: (kv[1], kv[0]))[:200]
    return {"day": day,
            "ranking": [{"name": name(u), "seconds": s, "you": u == uid} for u, s in rows],
            "overall": [{"name": name(u), **row, "you": u == uid} for u, row in overall(days)[:200]]}

def route(m, game, query, body, uid, names, today=None):
    if game not in GAMES: raise Error("not found", 404)
    today = today or datetime.datetime.now(datetime.timezone.utc).date()
    if m == "GET": return ranking(game, _day(query.get("day"), today), uid, names)
    if m == "POST":
        b = body(); day = _day(b.get("day"), today); seconds = b.get("seconds")
        if not isinstance(seconds, (int, float)) or isinstance(seconds, bool) or not MIN_SECONDS <= seconds <= MAX_SECONDS: raise Error("bad time")
        with _lock:
            d = _read(); mine = d.setdefault(game, {}).setdefault(day, {})
            if uid not in mine or seconds < mine[uid]: mine[uid] = round(seconds)
            for old in sorted(d[game])[:-KEEP_DAYS]: del d[game][old]
            _write(d)
            return ranking(game, day, uid, names, d)
    raise Error("not found", 404)
