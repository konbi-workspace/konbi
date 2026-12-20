"""Translation between English, French, German and Japanese by small local models (OPUS-MT, and
FuguMT for Japanese, through CTranslate2): nothing of what is read leaves the server. A pair
without a model of its own goes through English."""
import ctypes, gc, os, re, threading
from collections import OrderedDict, deque

LANGUAGES = ("en", "fr", "de", "ja")
CHOICES = ("auto", *LANGUAGES, "original")
LOADED = 3               # models kept in memory, about 150 MB each (through English takes two)
BATCH = 16
MOST = 20000             # translations remembered

# Words frequent in one language and rare in the others (Japanese is told by its kana). Only those
# above are translated: the others are told apart to show their flag, and so that they are not taken for one of them.
STOPWORDS = {
    "en": set("the of and to is for with that this from are has was will its you your how why new it be by an or".split()),
    "fr": set("le la les des du est une un et pour dans sur avec qui que pas au aux ce cette sont plus son ses vous".split()),
    "de": set("der die das und ist nicht mit für von auf ein eine den dem zu im sich auch wird bei nach über wie".split()),
    "es": set("la que un del el los las una por con como más pero según este esta también ya hay".split()),
    "it": set("la un del il gli della dei delle che per nel alla più sono anche questo nella degli".split()),
    "pt": set("que os um uma não em do da dos ao mais pelo pela você também".split()),
    "nl": set("het een van voor zijn niet ook aan naar wordt deze maar".split()),
}


def detect(text):
    """The language of a text, or None for one not known here or too little to tell."""
    if len(re.findall(r"[\u3041-\u30ff]", str(text))) >= 4: return "ja"      # kana: Japanese
    words = re.findall(r"[^\W\d_]+", str(text).lower())
    hits = {lang: sum(w in known for w in words) for lang, known in STOPWORDS.items()}
    best = max(hits, key=hits.get)
    if hits[best] < max(2, len(words) * 0.08) or list(hits.values()).count(hits[best]) > 1: return None
    return best


def sentences(text):
    """A text cut where its sentences end: the models take one at a time."""
    out = []
    # Japanese ends its sentences with no space after
    for part in re.split(r"(?<=[.!?…])\s+(?=[A-ZÀ-ÖØ-Þ0-9«\"“„(])|(?<=[。！？])(?![」』）])", text):
        while len(part) > 600:           # no end in sight: cut at a space
            at = part.rfind(" ", 0, 600)
            at = at if at > 0 else 600
            out.append(part[:at]); part = part[at:].lstrip()
        if part: out.append(part)
    return out


class Models:
    """The converted models of a folder, one per direction (<folder>/en-fr), loaded as needed."""
    def __init__(self, folder):
        self.folder, self.loaded = folder, OrderedDict()
        self.timer = None

    def release(self):
        """Let the models go (a call in progress keeps its own): they are loaded again when asked for."""
        self.loaded.clear(); self.timer = None
        gc.collect()
        try: ctypes.CDLL("libc.so.6").malloc_trim(0)
        except Exception: pass

    def _idle(self):
        if self.timer: self.timer.cancel()
        self.timer = threading.Timer(int(os.environ.get("MODEL_IDLE", "90")), self.release)
        self.timer.daemon = True
        self.timer.start()

    def direct(self, source, target):
        return os.path.isfile(os.path.join(self.folder, f"{source}-{target}", "model.bin"))

    def has(self, source, target):
        return self.direct(source, target) or (self.direct(source, "en") and self.direct("en", target))

    def __call__(self, texts, source, target):
        if not self.direct(source, target): return self(self(texts, source, "en"), "en", target)
        pair = f"{source}-{target}"
        if pair not in self.loaded:
            import ctranslate2, sentencepiece
            path = os.path.join(self.folder, pair)
            while len(self.loaded) >= LOADED: self.loaded.popitem(last=False)
            self.loaded[pair] = (
                ctranslate2.Translator(path, device="cpu", compute_type="int8", intra_threads=int(os.environ.get("MODEL_THREADS", "2"))),
                sentencepiece.SentencePieceProcessor(os.path.join(path, "source.spm")),
                sentencepiece.SentencePieceProcessor(os.path.join(path, "target.spm")))
        self.loaded.move_to_end(pair)
        model, read, write = self.loaded[pair]
        tokens = [read.encode(t, out_type=str)[:400] + ["</s>"] for t in texts]
        found = model.translate_batch(tokens, max_batch_size=BATCH, beam_size=2, max_decoding_length=512, repetition_penalty=1.1)
        self._idle()
        return [write.decode(r.hypotheses[0]) for r in found]


class Translator:
    """Translations kept in memory. `want` never waits: what is missing is done behind, the latest
    asked first. `now` waits, for the article being opened."""
    def __init__(self, engine):
        self.engine = engine
        self.done, self.queue, self.queued = OrderedDict(), deque(), set()
        self.lock, self.work = threading.Lock(), threading.Condition()
        self.worker = None

    def can(self, source, target):
        return bool(source and target and source != target and self.engine.has(source, target))

    def get(self, text, source, target):
        return self.done.get((text, source, target))

    def want(self, asked):
        """`asked`: (text, source, target) in the order they are wanted. True when some are not there yet."""
        missing = [k for k in dict.fromkeys(asked) if k[0] and k not in self.done and self.can(k[1], k[2])]
        if not missing: return False
        with self.work:
            new = [k for k in missing if k not in self.queued]
            self.queue.extendleft(reversed(new))
            self.queued.update(new)
            if self.worker is None:
                self.worker = threading.Thread(target=self.run, daemon=True)
                self.worker.start()
            self.work.notify()
        return True

    def run(self):
        while True:
            with self.work:
                while not self.queue: self.work.wait()
                first = self.queue.popleft()
                batch = [first]
                while self.queue and len(batch) < BATCH and self.queue[0][1:] == first[1:]: batch.append(self.queue.popleft())
            try: self.translate([k[0] for k in batch], first[1], first[2])
            except Exception as e:
                print("not translated", type(e).__name__, str(e)[:200], flush=True)
                for k in batch: self.keep(k, k[0])          # left as written, not tried over and over
            with self.work: self.queued.difference_update(batch)

    def keep(self, key, value):
        self.done[key] = value
        while len(self.done) > MOST: self.done.popitem(last=False)

    def translate(self, texts, source, target):
        with self.lock:                  # one model at work at a time
            missing = [t for t in dict.fromkeys(texts) if (t, source, target) not in self.done]
            parts = [sentences(t) for t in missing]
            flat = [s for p in parts for s in p]
            said = iter(self.engine(flat, source, target) if flat else [])
            for text, p in zip(missing, parts):
                self.keep((text, source, target), ("" if target == "ja" else " ").join(next(said) for _ in p) or text)

    def now(self, texts, source, target):
        self.translate(texts, source, target)
        return [self.done.get((t, source, target), t) for t in texts]
