"""Email -> calendar event draft (wiki decision 53). Like task drafts: the model only names
the event and quotes the words giving the date and time; ai_dates.py works out the date in
code; a person checks the draft and creates the event."""
import re, datetime as dt
import ai_dates, ai_drafts

SCHEMA = {"type": "object", "properties": {
    "is_event": {"type": "boolean"},
    "title": {"type": "string"},
    "when_words": {"type": ["string", "null"]},
    "duration_minutes": {"type": ["integer", "null"]},
    "location": {"type": ["string", "null"]},
    "online": {"type": "boolean"}},
    "required": ["is_event", "title", "when_words", "duration_minutes", "location", "online"]}

PROMPT = ("You read one email and propose ONE calendar event for its reader. Answer in JSON.\n"
          "is_event: true if the email proposes or confirms a meeting, call, appointment, visit or event at a date; false otherwise.\n"
          "title: a short event name (at most 8 words) in the email's language, without the date.\n"
          "when_words: the exact words of the email giving the day and time, copied exactly, or null.\n"
          "duration_minutes: only if the email says how long, else null.\n"
          "location: the place or address exactly as written, else null. online: true for a video call or phone call.")

def _norm(x): return re.sub(r"\s+", " ", str(x or "")).strip().lower()

DAYWORDS = r"(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|demain|monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|\d{1,2}(?:er)?\s+[a-zéû]+|\d{1,2}/\d{1,2})"
TIMEWORDS = r"\d{1,2}\s*(?:h|:)\s*\d{0,2}(?:\s*[ap]\.?m\b)?|\d{1,2}\s*[ap]\.?m\b"

def _find_when(text, today):
    """No usable words from the model: the first "day ... time" phrase in the email."""
    for m in re.finditer(rf"{DAYWORDS}[^.\n?!]{{0,40}}?(?:{TIMEWORDS})", text, re.I):
        got = ai_dates.resolve(m.group(0), today)
        if got: return got, m.group(0)
    return None, None

def event_draft(email, today=None):
    """email: {subject, from, text}. Returns {is_event, title, date, time, duration, location, online, when_words}."""
    today = today or dt.date.today()
    subject = str(email.get("subject") or "")[:300]
    text = re.sub(r"\n{3,}", "\n\n", str(email.get("text") or ""))[:ai_drafts.MAX_TEXT]
    lang = ai_drafts.language(f"{subject} {text}")
    out = ai_drafts._chat(PROMPT + f"\nWrite the title in {lang}.",
                          f"Today: {today.strftime('%Y-%m-%d (%A)')}\nFrom: {email.get('from') or ''}\nSubject: {subject}\n\n{text}", SCHEMA)
    hay = _norm(f"{subject} {text}")
    words = out.get("when_words")
    if words and _norm(words) not in hay: words = None          # only words really in the email
    when = ai_dates.resolve(words, today) if words else None
    if not when: when, words = _find_when(f"{subject}\n{text}", today)
    loc = (out.get("location") or "").strip()
    if loc and _norm(loc) not in hay: loc = ""                   # no invented addresses
    dur = out.get("duration_minutes")
    m = re.search(r"\b(\d{1,3})\s*(?:min|mins|minutes)\b|\b(\d)\s*(?:heures?|hours?|hrs?)\b", text, re.I)
    if m: dur = int(m.group(1)) if m.group(1) else int(m.group(2)) * 60   # what the email says wins
    if not isinstance(dur, int) or not 5 <= dur <= 600: dur = 60
    title = ai_drafts.clean_title(out.get("title"))
    title = re.sub(rf"[\s,:-]+{DAYWORDS}\s*\??$", "", title, flags=re.I).strip()[:200] or subject   # the date is in its own fields
    return {"is_event": bool(out.get("is_event")) and bool(when), "title": title,
            "date": when[0].isoformat() if when else None, "time": when[1] if when else None,
            "duration": dur, "location": loc or None, "online": bool(out.get("online")), "when_words": words}
