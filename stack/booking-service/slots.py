"""What can be offered: a type's hours, in its owner's time zone, less what is busy. No I/O."""
import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

NOTICE = timedelta(hours=4)          # nothing sooner than this
HORIZON = 30                         # days ahead
DURATIONS = (15, 30, 45, 60, 90, 120)
MAX_TYPES = 8
UTC = timezone.utc

class Bad(ValueError):
    pass

def zone(name):
    try: return ZoneInfo(str(name)) and str(name)
    except Exception: return "Europe/Paris"

def minutes_of(text):
    m = re.fullmatch(r"([01]\d|2[0-3]):([0-5]\d)", str(text or ""))
    if not m: raise Bad("hours")
    return int(m.group(1)) * 60 + int(m.group(2))

def clean_type(raw, taken):
    """One appointment type as it is kept, from what the plugin sent."""
    if not isinstance(raw, dict): raise Bad("type")
    title = " ".join(str(raw.get("title") or "").split())[:80]
    if not title: raise Bad("title")
    minutes = raw.get("minutes")
    if minutes not in DURATIONS: raise Bad("minutes")
    days = sorted({d for d in raw.get("days") or [] if d in range(7)})            # 0 is Monday
    if not days: raise Bad("days")
    hours = []
    for pair in (raw.get("hours") or [])[:2]:
        start, end = minutes_of(pair[0]), minutes_of(pair[1])
        if end - start < minutes: raise Bad("hours")
        hours.append([str(pair[0]), str(pair[1])])
    if not hours: raise Bad("hours")
    ident = str(raw.get("id") or "")
    if not re.fullmatch(r"[a-z0-9]{6,12}", ident) or ident in taken: ident = ""
    return {"id": ident, "title": title, "minutes": minutes, "days": days, "hours": hours,
            "meeting": bool(raw.get("meeting")), "place": " ".join(str(raw.get("place") or "").split())[:120]}

def window(now):
    return now + NOTICE, now + timedelta(days=HORIZON)

def candidates(kind, zone_name, now):
    """Every start (aware, UTC) the type's hours allow, earliest first."""
    tz, first, last = ZoneInfo(zone_name), *window(now)
    found, day = [], now.astimezone(tz).date()
    for offset in range(HORIZON + 1):
        date = day + timedelta(days=offset)
        if date.weekday() not in kind["days"]: continue
        for start, end in kind["hours"]:
            at = minutes_of(start)
            while at + kind["minutes"] <= minutes_of(end):
                wall = datetime(date.year, date.month, date.day, at // 60, at % 60, tzinfo=tz)
                moment = wall.astimezone(UTC)
                # an hour the clocks skip doesn't come back the same
                if first <= moment <= last and moment.astimezone(tz).replace(tzinfo=None) == wall.replace(tzinfo=None):
                    found.append(moment)
                at += kind["minutes"]
    return sorted(set(found))

def free(starts, minutes, busy):
    """The starts whose whole length touches no busy period [(start, end)]."""
    length = timedelta(minutes=minutes)
    return [s for s in starts if not any(s < end and start < s + length for start, end in busy)]
