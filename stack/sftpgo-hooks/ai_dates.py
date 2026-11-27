"""Deadline words (French / English) to a date, for AI task drafts (wiki decision 51).
The model only quotes the words ("mardi prochain 14h", "by Friday", "tomorrow");
dates are worked out here, never by the model. Returns (date, "HH:MM" | None) or None."""
import datetime as dt, re

DAYS = {"monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3, "friday": 4, "saturday": 5, "sunday": 6,
        "lundi": 0, "mardi": 1, "mercredi": 2, "jeudi": 3, "vendredi": 4, "samedi": 5, "dimanche": 6}
MONTHS = {"jan": 1, "janv": 1, "janvier": 1, "january": 1, "feb": 2, "fev": 2, "févr": 2, "février": 2, "fevrier": 2, "february": 2,
          "mar": 3, "mars": 3, "march": 3, "apr": 4, "avr": 4, "avril": 4, "april": 4, "may": 5, "mai": 5, "jun": 6, "juin": 6, "june": 6,
          "jul": 7, "juil": 7, "juillet": 7, "july": 7, "aug": 8, "août": 8, "aout": 8, "august": 8, "sep": 9, "sept": 9, "septembre": 9, "september": 9,
          "oct": 10, "octobre": 10, "october": 10, "nov": 11, "novembre": 11, "november": 11, "dec": 12, "déc": 12, "décembre": 12, "decembre": 12, "december": 12}

def _time(s):
    half = re.search(r"\b(\d{1,2})(?:\s*[h:.]\s*(\d{2}))?\s*([ap])\.?m\b", s)          # 3pm, 3:15 p.m.
    if half and 1 <= int(half.group(1)) <= 12:
        h = int(half.group(1)) % 12 + (12 if half.group(3) == "p" else 0); mm = half.group(2) or "00"
    else:
        m = re.search(r"\b(\d{1,2})\s*(?:h|:)\s*(\d{2})?\b", s)
        if not m: return None
        h = int(m.group(1)); mm = m.group(2) or "00"
    return f"{h:02d}:{mm}" if 0 <= h < 24 and 0 <= int(mm) < 60 else None

def resolve(phrase, today):
    if not phrase: return None
    s = phrase.lower().strip()
    t = _time(s)
    if re.search(r"\b(today|aujourd'hui|aujourd’hui|ce soir|tonight|eod|end of day|asap|dès que possible)\b", s): return today, t
    if re.search(r"\b(after tomorrow|après-demain|apres-demain)\b", s): return today + dt.timedelta(days=2), t
    if re.search(r"\b(tomorrow|demain)\b", s): return today + dt.timedelta(days=1), t
    m = re.search(r"\b(\d{4})-(\d{2})-(\d{2})\b", s)
    if m:
        try: return dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3))), t
        except ValueError: return None
    m = re.search(r"\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b", s)          # 3/12, 03.12.2026 (day first)
    if m:
        d, mo = int(m.group(1)), int(m.group(2)); y = int(m.group(3)) if m.group(3) else today.year
        if y < 100: y += 2000
        try:
            out = dt.date(y, mo, d)
            if not m.group(3) and out < today: out = dt.date(y + 1, mo, d)
            return out, t
        except ValueError: return None
    for m in list(re.finditer(r"\b(\d{1,2})(?:er|st|nd|rd|th)?\s+([a-zéû]+)\.?", s)) + list(re.finditer(r"\b([a-zéû]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b", s)):
        a, b = m.group(1), m.group(2)
        day, name = (a, b) if a.isdigit() else (b, a)
        mo = MONTHS.get(name.rstrip("."))
        if mo:
            try:
                out = dt.date(today.year, mo, int(day))
                return (out if out >= today else dt.date(today.year + 1, mo, int(day))), t
            except ValueError: return None
    for name, wd in DAYS.items():
        if re.search(rf"\b{name}\b", s):
            ahead = (wd - today.weekday()) % 7
            if ahead == 0: ahead = 7
            if re.search(r"\b(next|prochain|prochaine)\b", s) and ahead < 7 and not re.search(r"\b(this|ce|cette)\b", s):
                pass   # "mardi prochain" = the coming Tuesday (French usage); "next Tuesday" read the same way
            return today + dt.timedelta(days=ahead), t
    if re.search(r"\b(end of (the )?week|fin de (la )?semaine|this week|cette semaine)\b", s): return today + dt.timedelta(days=(4 - today.weekday()) % 7), t
    if re.search(r"\b(next week|semaine prochaine)\b", s): return today + dt.timedelta(days=7 - today.weekday()), t
    if re.search(r"\b(end of (the )?month|fin du mois|fin de mois)\b", s):
        nxt = (today.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
        return nxt - dt.timedelta(days=1), t
    return None


MARKERS = r"(?:by|before|until|no later than|due|deadline|avant|d'ici|d’ici|pour|au plus tard|jusqu'à|jusqu’à|échéance|for)"

def find_in_text(text, today):
    """A deadline in the email itself: the first "by Friday" / "avant le 3 décembre"... that resolves."""
    low = str(text or "").lower()
    for m in re.finditer(rf"\b{MARKERS}\b\s+((?:\S+\s*){{1,5}})", low):
        r = resolve(m.group(1), today)
        if r: return r, m.group(0).strip()
    for m in re.finditer(r"\b(tomorrow|demain|today|aujourd'hui|asap)\b", low):
        r = resolve(m.group(1), today)
        if r: return r, m.group(0)
    return None
