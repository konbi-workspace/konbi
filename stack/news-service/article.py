"""An article's text as Miniflux's scraper reads it, turned into plain blocks: no HTML from
another site ever reaches the browser, and the pictures come through this server."""
import os, urllib.parse
from html.parser import HTMLParser

import re2          # no expression can take forever: people write their own

MAX_BLOCKS, MAX_PICTURES, MAX_CHARS = 400, 30, 100_000
SKIP = ("script", "style", "noscript", "template", "iframe", "object", "form", "button", "select", "textarea", "svg", "math", "nav",
        "video", "audio", "canvas")
AROUND = ("header", "footer", "aside")      # of a whole page, what is the site's and not the article's
KINDS = {"h1": "h", "h2": "h", "h3": "h", "h4": "h", "h5": "h", "h6": "h", "li": "li", "blockquote": "quote", "pre": "pre", "figcaption": "caption"}
BREAKS = ("p", "div", "section", "article", "figure", "ul", "ol", "table", "tr", "br", "hr", "header", "footer", "aside", "dl", "dt", "dd")
MARKS = {"b": "b", "strong": "b", "i": "i", "em": "i"}


def web(base, address):
    """The whole http(s) address, or None."""
    try: full = urllib.parse.urljoin(base, (address or "").strip())
    except ValueError: return None
    return full if full.startswith(("http://", "https://")) else None


class Blocks(HTMLParser):
    def __init__(self, base, skip=SKIP):
        super().__init__()
        self.skip = skip
        self.base, self.out, self.runs = base, [], []
        self.kinds, self.marks, self.href = [], {"b": 0, "i": 0}, None
        self.skipped, self.size, self.pictures = [], 0, 0

    def flush(self):
        kind = self.kinds[-1] if self.kinds else "p"
        runs, self.runs = self.runs, []
        if kind != "pre":
            # one space where the page has any white space, none at the ends
            space = True
            for run in runs:
                text = " ".join(run["t"].split())
                if run["t"][:1].isspace() and not space: text = " " + text
                if run["t"][-1:].isspace() and text.strip(): text += " "
                if text: space = text.endswith(" ")
                run["t"] = text
        while runs:
            runs[-1]["t"] = runs[-1]["t"].rstrip() if kind != "pre" else runs[-1]["t"]
            if runs[-1]["t"]: break
            runs.pop()
        runs = [r for r in runs if r["t"]]
        if any(r["t"].strip() for r in runs) and len(self.out) < MAX_BLOCKS: self.out.append({"type": kind, "runs": runs})

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in self.skip: self.skipped.append(tag)
        if self.skipped: return
        if tag in KINDS:
            self.flush()
            self.kinds.append(KINDS[tag])
        elif tag in BREAKS:
            self.flush()
        elif tag in MARKS:
            self.marks[MARKS[tag]] += 1
        elif tag == "a":
            self.href = web(self.base, a.get("href")) if a.get("href") else None
        elif tag == "img":
            src = web(self.base, a.get("data-src") or a.get("src")) if a.get("data-src") or a.get("src") else None
            dot = a.get("width") in ("0", "1") or a.get("height") in ("0", "1")
            if src and not dot and self.pictures < MAX_PICTURES and len(self.out) < MAX_BLOCKS:
                self.flush()
                self.pictures += 1
                self.out.append({"type": "img", "src": src})

    def handle_endtag(self, tag):
        if self.skipped:
            if tag == self.skipped[-1]: self.skipped.pop()
            return
        if tag in KINDS:
            self.flush()
            if KINDS[tag] in self.kinds: del self.kinds[len(self.kinds) - 1 - self.kinds[::-1].index(KINDS[tag])]
        elif tag in BREAKS:
            self.flush()
        elif tag in MARKS and self.marks[MARKS[tag]]:
            self.marks[MARKS[tag]] -= 1
        elif tag == "a":
            self.href = None

    def handle_data(self, data):
        if self.skipped or self.size >= MAX_CHARS: return
        data = data[:MAX_CHARS - self.size]
        self.size += len(data)
        run = {"t": data, **{m: True for m, n in self.marks.items() if n}}
        if self.href: run["href"] = self.href
        self.runs.append(run)


def blocks(content, base, whole_page=False):
    p = Blocks(base, SKIP + AROUND if whole_page else SKIP)
    try:
        p.feed(content or "")
        p.close()
    except Exception:
        pass
    p.flush()
    return p.out


# How sites name the element that holds an article's text and nothing else: schema.org's mark,
# or the usual class names (also behind a build's prefix: "M8tKAW_articleBody").
DECLARED = re2.compile(r"(^|[ _-])(article|entry|post|story)[_-]?(body|content|text)($| |__)")
VOID = ("area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr")


class Declared(HTMLParser):
    """Where such elements begin and end in the page (the outermost ones)."""
    def __init__(self, page):
        super().__init__()
        self.lines = [0]
        for line in page.split("\n"): self.lines.append(self.lines[-1] + len(line) + 1)
        self.open, self.found, self.at = [], [], None      # at: (depth, start, name) of the one being read

    def where(self):                                  # `offset` is the parser's own
        line, column = self.getpos()
        return self.lines[line - 1] + column

    def handle_starttag(self, tag, attrs):
        if tag in VOID: return
        a = {k: v or "" for k, v in attrs}
        name = " ".join((a.get("class", ""), a.get("id", ""))).strip().lower()
        if self.at is None and tag not in ("html", "body") and ("articlebody" in a.get("itemprop", "").lower() or DECLARED.search(name)):
            self.at = (len(self.open), self.where(), a.get("class", ""))
        self.open.append(tag)

    def handle_endtag(self, tag):
        if tag not in self.open: return
        while self.open.pop() != tag: pass
        if self.at and len(self.open) <= self.at[0]:
            self.found.append((self.at[2], self.at[1], self.where()))
            self.at = None


def declared(page):
    """The page's own article body as HTML, or "" when it declares none worth reading. Of several,
    the one with the most text, with those of the same class (a body cut in two by a banner)."""
    p = Declared(page or "")
    try:
        p.feed(page or "")
        p.close()
    except Exception:
        return ""
    parts = [(name, page[a:b], length(blocks(page[a:b], "https://x.invalid/", whole_page=True))) for name, a, b in p.found]
    if not parts: return ""
    best = max(parts, key=lambda x: x[2])
    if best[2] < 200: return ""
    return "".join(html for name, html, _ in parts if html is best[1] or (best[0] and name == best[0]))


def length(found):
    return sum(len(r["t"]) for b in found for r in b.get("runs", []))


def words(block):
    return "".join(r["t"] for r in block.get("runs", []))


def links_only(block):
    runs = block.get("runs", [])
    total = sum(len(r["t"].strip()) for r in runs)
    return total > 0 and sum(len(r["t"].strip()) for r in runs if "href" in r) >= 0.8 * total


# A sentence that ends: what an article is made of, and menus and banners are not.
SENTENCE = re2.compile(r"[.!?…](\s|[»\"”)\]]|$)|[。！？]")


def prose(block):
    text = " ".join(words(block).split())
    return block["type"] in ("p", "li", "quote") and len(text) >= 60 and not links_only(block) and bool(SENTENCE.search(text))


def loose(block, head):
    """A short line that is no sentence: a menu's word, a section's name, a banner, a button."""
    if block["type"] not in ("p", "li", "h"): return False
    if links_only(block): return True
    text = " ".join(words(block).split())
    # a longer heading before the first paragraph is the article's own
    if head and block["type"] == "h" and len(text) >= 25: return False
    return len(text) < 100 and not text.endswith((".", "!", "?", "…", ":", "。", "！", "？", "»", "”"))


def edges(found):
    """Without the loose lines before the first sentence and after the last one, whatever the
    site. Pictures, code and quotes stay."""
    told = [i for i, b in enumerate(found) if prose(b)]
    if len(told) < 2: return found                    # too little to tell the article from its frame
    first, last = told[0], told[-1]
    head = [b for b in found[:first] if not loose(b, True)]
    tail = found[last + 1:]
    # a paragraph that announces a list keeps it
    # as does an article that is mostly a list: more is said there than in its sentences
    if not words(found[last]).rstrip().endswith(":") and length([b for b in tail if loose(b, False)]) <= length(found[first:last + 1]):
        tail = [b for b in tail if not loose(b, False)]
        while tail and tail[-1]["type"] in ("h", "img"): tail.pop()
    # a label with nothing after it ("Address:"): the page fills it in by script, if at all
    while tail and tail[-1]["type"] in ("p", "li", "h") and len(words(tail[-1]).strip()) < 40 and words(tail[-1]).rstrip().endswith(":"):
        tail.pop()
    return head + found[first:last + 1] + tail


def tidy(found, title):
    """Without what the scraper took of the site around the article."""
    plain = lambda text: "".join(c for c in text.lower() if c.isalnum())
    # what comes before the article's own title is the site's: a heading, or the end of a trail
    # of links ("Home > News > the title")
    for i in range(len(found) - 1, -1, -1):
        if plain(words(found[i])) == plain(title) and length(found[:i]) < 2000 and length(found[i + 1:]) >= 500:
            found = found[i + 1:]
            break
    # menus and "read also": several blocks in a row, or one long row, of nothing but links
    drop, row = set(), []
    for i, b in enumerate([*found, None]):
        if b and (b["type"] == "img" or links_only(b)):
            row.append(i)
            if links_only(b) and sum("href" in r for r in b["runs"]) >= 4: drop.add(i)
            continue
        if sum(found[j]["type"] != "img" for j in row) >= 3: drop.update(row)
        row = []
    found = [b for i, b in enumerate(found) if i not in drop]
    while found and found[-1]["type"] == "h": found.pop()
    return edges(found)


def expression(text):
    """A person's or the file's regular expression, or None when RE2 can't read it."""
    options = re2.Options()
    options.case_sensitive, options.log_errors = False, False
    try: return re2.compile(text, options)
    except re2.error: return None


def noise():
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "noise.txt")) as f:
        lines = [line.strip().split(" ", 1) for line in f if line.strip() and not line.startswith("#")]
    return {kind: [expression(text) for k, text in lines if k == kind] for kind in ("drop", "start", "end")}


NOISE = noise()


# A page's own source code shown as words: an "embed this article" box, mostly.
SOURCE = re2.compile(r"^<(blockquote|iframe|script|div|a|p|span|figure)\b[^>]*>.*</\w+>|^/\*! This file is auto-generated")


# A site's lists of choices read as one line: names stuck together ("BronCaluireEcully"), no sentences.
GLUED = re2.compile(r"\p{Ll}\p{Lu}")


def choices(text):
    stuck = len(GLUED.findall(text))
    return stuck >= 8 and len(SENTENCE.findall(text)) * 5 < stuck


def clean(found, extra=None):
    """Without the lines the rules name. `extra`: a person's own expression for lines to drop."""
    line = lambda b: " ".join(words(b).split())
    matches = lambda kind, b: 0 < len(line(b)) <= 300 and any(e.fullmatch(line(b)) for e in NOISE[kind])
    # an end or a start is believed only when it leaves an article
    for i, b in enumerate(found):
        if matches("end", b) and length(found[:i]) >= 500:
            found = found[:i]
            while found and found[-1]["type"] in ("h", "img"): found.pop()
            break
    starts = [i for i, b in enumerate(found) if matches("start", b) and length(found[:i]) < 2000 and length(found[i + 1:]) >= 500]
    if starts: found = found[starts[-1] + 1:]
    own = expression(extra) if extra else None
    out = []
    for b in found:
        text = line(b)
        if b["type"] != "img":
            if b["type"] != "pre" and (SOURCE.search(text) or choices(text)): continue
            if own and len(text) <= 300 and own.fullmatch(text): continue
            if b["type"] not in ("h", "pre") and matches("drop", b): continue
            if out and out[-1]["type"] != "img" and line(out[-1]) == text: continue          # said twice in a row
        out.append(b)
    return out
