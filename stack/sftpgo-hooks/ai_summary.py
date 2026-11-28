"""The AI part of the summary at the top of a project's page (bulwark-projects SPEC, wiki
decisions 65 and 66): one sentence per latest email of the person in the project, written by
the local model (Ollama, internal), with the actions that fit that email. One email at a
time, so a sentence and its actions can't be mixed up with another's. The actions are
chosen here, in code; the apps' own dialogs do them and the person confirms.
Deadlines, events and documents are not given to the model: the page lists those itself,
because the model got them wrong (it called tasks due next week overdue, and a quote it
only knew by its file name "confirmed"). The emails come from the person's browser, which
reads their mailbox, so each person has their own summary.
Generation is slow on a CPU, so it runs in the background and the page asks again.
Sentences are kept in memory only, for as long as the service runs; neither they nor the
emails are stored or logged."""
import collections, datetime as dt, hashlib, re, threading, time
import ai_dates, ai_drafts

LANGUAGES = {"en": "English", "fr": "French", "de": "German"}
MAX_EMAILS = 5
MAX_PENDING = 4        # pages waiting for the model, for everyone together
MAX_PAGES, MAX_SENTENCES = 300, 1500
MAX_CHARS = 300

SCHEMA = {"type": "object", "properties": {"summary": {"type": "string"}}, "required": ["summary"]}
PROMPT = ("You tell the reader what one email they received says. Answer in JSON.\n"
          "summary: ONE sentence, at most 30 words, plain text: who wrote, and what they ask or report.\n"
          "Speak to the reader as \"you\" (in French \"vous\", in German \"du\"); never call them the "
          "recipient. Use ONLY the email. Never add a name, date, number or event that is not in it. "
          "Keep days in the email's words (\"next Tuesday\"): never work out a date. No greeting, no "
          "advice, no conclusion.")

# A day an email proposes: for the "add to calendar" action.
MONTH = r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*"
DAY = (r"\b(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|demain|monday|tuesday|wednesday|thursday|friday|"
       r"saturday|sunday|tomorrow|\d{1,2}(?:er|st|nd|rd|th)?\s+[a-zéû]{3,}|" + MONTH + r"\s+\d{1,2}(?:st|nd|rd|th)?|\d{1,2}/\d{1,2}(?:/\d{2,4})?)\b")
# A day that is a limit ("by Friday", "avant le 3") is something to do, not an event.
LIMIT = r"(?:\bby|\bbefore|\buntil|\bavant|d['’]ici|au plus tard|jusqu['’]au?|\bbis)\s+(?:(?:le|the|next|this|ce|zum|am)\s+)?$"
ASKS = (r"\?|\b(?:please|can you|could you|would you|let me know|merci de|pouvez|pourriez|peux-tu|pourrais|veuillez|"
        r"n['’]oubliez pas|bitte|kannst du|könnt|könnten)")

_lock = threading.Lock()
_pages = collections.OrderedDict()       # (uid, slug) -> {emails: [{id, key, told, event, task}], language, writing, at}
_texts = collections.OrderedDict()       # (uid, key) -> sentence ("" when none could be kept)

def _line(value, size=140):
    return re.sub(r"\s+", " ", str(value or "")).strip()[:size]

def _date(value, otherwise):
    try: return dt.date.fromisoformat(str(value or "")[:10])
    except ValueError: return otherwise

def proposed_day(text, sent, today):
    """The day an email proposes, "2026-12-02", read from the day it was sent; one given with
    a time first. None without one that is still to come."""
    low = text.lower()
    found = []
    for m in re.finditer(DAY, low):
        if re.search(LIMIT, low[max(0, m.start() - 24):m.start()]): continue
        timed = re.match(r"[^.?!\n]{0,20}?\b\d{1,2}\s*(?:h(?:\s*\d{2})?\b|:\d{2}|\s*[ap]\.?m\b)", low[m.end():])
        got = ai_dates.resolve(m.group(0), sent)
        if got and got[0] >= today: found.append((not timed, len(found), got[0]))
    return min(found)[2].isoformat() if found else None

def asks(text):
    """Does the email ask the reader for something (or set them a limit)?"""
    low = text.lower()
    return bool(re.search(ASKS, low)) or any(re.search(LIMIT, low[max(0, m.start() - 24):m.start()]) for m in re.finditer(DAY, low))

def read(emails, language, today):
    """The browser's emails as what is kept of each: what the model is told, a key for its
    sentence, and the actions that fit."""
    out = []
    for m in emails if isinstance(emails, list) else []:
        if not isinstance(m, dict) or not m.get("id"): continue
        subject, preview = _line(m.get("subject"), 160), _line(m.get("preview"), 300)
        told = f"From: {_line(m.get('from'), 60)}\nSubject: {subject}\n\n{preview}"
        text = f"{subject}. {preview}"
        out.append({"id": _line(m.get("id"), 200), "told": told, "key": hashlib.sha256(f"{language}\n{told}".encode()).hexdigest(),
                    "event": proposed_day(text, _date(m.get("date"), today), today), "task": asks(text)})
        if len(out) == MAX_EMAILS: break
    return out

def tidy(value):
    """The model's text on one line, cut after a full sentence if it is too long."""
    text = _line(str(value or "").replace("**", ""), 4000)           # it likes to bold dates
    if len(text) <= MAX_CHARS: return text
    cut = text[:MAX_CHARS]
    end = max(cut.rfind(c) for c in ".!?")
    return cut[:end + 1] if end > 0 else cut.rstrip() + "…"

def grounded(text, told):
    """The text without the sentences that hold a number the email doesn't: the model works
    out dates that are wrong ("next Tuesday" became a Sunday's date)."""
    known = set(re.findall(r"\d+", told))
    sentences = re.split(r"(?<=[^\s.][^\s.][.!?])\s+", text)          # not after an initial ("M. Dupont")
    return " ".join(x for x in sentences if set(re.findall(r"\d+", x)) <= known)

def _answer(uid, page, state=None):
    """{state, items: [{id, text, event, task}], at}: what is written so far."""
    if not page: return {"state": "none", "items": [], "at": None}
    items = [{"id": e["id"], "text": _texts[(uid, e["key"])], "event": e["event"], "task": e["task"]}
             for e in page["emails"] if _texts.get((uid, e["key"]))]
    return {"state": state or ("writing" if page["writing"] else "ready" if items else "failed"), "items": items, "at": page["at"]}

def current(uid, slug):
    with _lock: return _answer(uid, _pages.get((uid, slug)))

def _write(who):
    """Writes the missing sentences of a page, newest email first, until none is left."""
    uid, tried = who[0], set()
    while True:
        with _lock:
            page = _pages.get(who)
            if not page: return
            todo = next((e for e in page["emails"] if (uid, e["key"]) not in _texts and e["key"] not in tried), None)
            if not todo:
                page.update(writing=False, at=int(time.time())); return
            language = page["language"]
        tried.add(todo["key"])
        # The language again after the email: told only before it, the model wrote in the email's.
        try: out = ai_drafts._chat(f"{PROMPT}\nWrite in {language}.", f"{todo['told']}\n\n(Your answer, in {language}:)", SCHEMA)
        except Exception as e:
            print("ai summary failed:", type(e).__name__, flush=True); continue      # asked again at the next visit
        with _lock:
            _texts[(uid, todo["key"])] = grounded(tidy(out.get("summary")), todo["told"])
            while len(_texts) > MAX_SENTENCES: _texts.popitem(last=False)

def request(uid, project, body):
    """body: {lang, today, emails: [{id, from, date, subject, preview}], refresh}. Answers at
    once: "ready", "writing" (with the sentences there already), "empty", "busy" or "failed"."""
    today = _date(body.get("today"), dt.date.today())
    language = LANGUAGES.get(str(body.get("lang") or "")[:2].lower(), "English")
    emails = read(body.get("emails"), language, today)
    who = (uid, project["slug"])
    with _lock:
        if not emails:
            _pages.pop(who, None)
            return {"state": "empty", "items": [], "at": None}
        page = _pages.get(who)
        if body.get("refresh") and not (page and page["writing"]):
            for e in emails: _texts.pop((uid, e["key"]), None)
        missing = any((uid, e["key"]) not in _texts for e in emails)
        writing = bool(page and page["writing"])
        if missing and not writing and sum(p["writing"] for p in _pages.values()) >= MAX_PENDING:
            return _answer(uid, {"emails": emails, "writing": False, "at": None}, "busy")
        page = {"emails": emails, "language": language, "writing": writing or missing, "at": page["at"] if page else None}
        _pages[who] = page; _pages.move_to_end(who)
        while len(_pages) > MAX_PAGES: _pages.popitem(last=False)
        answer = _answer(uid, page)
    if missing and not writing: threading.Thread(target=_write, args=(who,), daemon=True).start()
    return answer
