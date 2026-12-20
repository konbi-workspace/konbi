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


def expression(text):
    """A person's or the file's regular expression, or None when RE2 can't read it."""
    options = re2.Options()
    options.case_sensitive, options.log_errors = False, False
    try: return re2.compile(text, options)
    except re2.error: return None


def hide(found, lines=None):
    """Without the lines a person's own expression names, for one of their sources."""
    own = expression(lines) if lines else None
    if not own: return found
    text = lambda b: " ".join(words(b).split())
    return [b for b in found if b["type"] == "img" or len(text(b)) > 300 or not own.fullmatch(text(b))]
