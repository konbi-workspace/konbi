"""AI drafts (wiki decision 51): a task from an email. The local model (Ollama, internal)
writes a short action title, quotes the deadline words and says how urgent it is; dates
are worked out by ai_dates.py and the project is chosen only if its name is in the email.
The result only fills the draft a person confirms."""
import datetime as dt, json, os, re, threading, urllib.request
import ai_dates

OLLAMA = os.environ.get("OLLAMA_URL", "http://ollama:11434")
MODEL = os.environ.get("AI_MODEL", "qwen3.5:2b")
MAX_TEXT = 3000
_busy = threading.Semaphore(1)   # one generation at a time on this CPU

SCHEMA = {"type": "object", "properties": {
    "title": {"type": "string"},
    "deadline_words": {"type": ["string", "null"]},
    "urgency": {"type": "string", "enum": ["none", "normal", "high", "urgent"]},
    "is_actionable": {"type": "boolean"}},
    "required": ["title", "deadline_words", "urgency", "is_actionable"]}

PROMPT = ("You read one email and propose ONE task for its reader. Answer in JSON.\n"
          "title: what the reader must do, as a short imperative (at most 10 words), in the email's language; not the subject copied, no dates in it.\n"
          "deadline_words: the exact words of the email that give the deadline copied exactly, or null if none.\n"
          "urgency: 'urgent' only if the email says urgent/ASAP; 'high' if there is a near deadline or a consequence; 'normal' otherwise; 'none' for newsletters and ads.\n"
          "is_actionable: false for newsletters, ads and pure information.")
PRIORITY = {"none": 0, "normal": 0, "high": 3, "urgent": 4}

def _chat(system, user, schema, timeout=150):
    body = {"model": MODEL, "stream": False, "think": False, "format": schema,   # think off: no long reasoning on CPU
            "options": {"temperature": 0, "num_ctx": 4096},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
    req = urllib.request.Request(f"{OLLAMA}/api/chat", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with _busy, urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(json.load(r)["message"]["content"])

FR = re.compile(r"\b(le|la|les|des|une|est|pour|vous|nous|avec|merci|bonjour|pouvez|avant|dans|sur|pas)\b", re.I)
EN = re.compile(r"\b(the|and|you|your|for|with|thanks|please|could|can|will|this|that|before|we|on|at|is|are|next|week|hi|shall|would|let|of|to|it)\b", re.I)

def language(text):
    return "French" if len(FR.findall(text)) > len(EN.findall(text)) else "English"

def clean_title(value):
    """The model's title on one line; "" when it wrote that there is none."""
    title = re.sub(r"\s+", " ", str(value or "")).strip()
    return "" if title.lower() in ("null", "none") else title

def without_added_haste(title, email_text):
    """Drops an "immediately" the email never said (ministral-3 adds it to ordinary tasks)."""
    for word in ("immediately", "immédiatement"):
        if word not in email_text.lower(): title = re.sub(rf"\s*\b{word}\b", "", title, flags=re.I).strip()
    return title

def _project(projects, subject, text):
    hay = f"{subject}\n{text}".lower()
    hits = [p for p in projects if p and p.lower() not in ("inbox",) and re.search(rf"(?<!\w){re.escape(p.lower())}(?!\w)", hay)]
    return max(hits, key=len) if hits else None

def task_draft(email, projects, today=None):
    """email: {subject, from, text}. Returns {title, due_date, due_time, priority, project, actionable}."""
    today = today or dt.date.today()
    subject = str(email.get("subject") or "")[:300]
    text = re.sub(r"\n{3,}", "\n\n", str(email.get("text") or ""))[:MAX_TEXT]
    day = today.strftime("%Y-%m-%d (%A)")
    lang = language(f"{subject} {text}")
    out = _chat(PROMPT + f"\nWrite the title in {lang}.", f"Today: {day}\nFrom: {email.get('from') or ''}\nSubject: {subject}\n\n{text}", SCHEMA)
    title = without_added_haste(clean_title(out.get("title")), f"{subject} {text}")
    # The date goes in the due field, not the title: drop a trailing "by Dec 3" / "avant mardi".
    title = re.sub(rf"\s+\b{ai_dates.MARKERS}\b.*$", "", title, flags=re.I).strip(" .,;:")[:200] or title[:200]
    words = out.get("deadline_words")
    # Only words really in the email: a small model sometimes copies the prompt's examples.
    norm = lambda x: re.sub(r"\s+", " ", str(x or "")).strip().lower()
    if words and norm(words) not in norm(f"{subject} {text}"): words = None
    due = ai_dates.resolve(words, today)
    if not due:   # the model missed or misquoted it: look for "by ...", "avant ..." in the email
        found = ai_dates.find_in_text(f"{subject}\n{text}", today)
        if found: due, words = found
    return {"title": title, "due_date": due[0].isoformat() if due else None, "due_time": due[1] if due else None,
            "deadline_words": words, "priority": PRIORITY.get(out.get("urgency"), 0),
            "project": _project(projects, subject, text), "actionable": bool(out.get("is_actionable", True))}
