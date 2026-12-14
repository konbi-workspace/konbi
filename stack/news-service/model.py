"""The small local model: texts to vectors. Nothing of what is read leaves the server.

The model (hundreds of megabytes once loaded) runs in a process of its own, started when texts it
has not seen come in (new articles after a pull of Miniflux) and stopped after IDLE seconds: the
system gets all of its memory back. Let go inside this process, the memory stayed fragmented here
(about 150-250 MB that never came back). The vectors of texts seen are kept here (a theme's text,
say), so asking again costs nothing and starts nothing."""
import os, pickle, subprocess, sys, threading, traceback
import numpy as np

IDLE = int(os.environ.get("MODEL_IDLE", "90"))      # seconds without use, then the model's process stops
KEPT = 6000                                          # vectors of texts kept
_lock, _timer = threading.Lock(), None
_proc = None
_seen = {}


def _start():
    global _proc
    _proc = subprocess.Popen([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "model_worker.py")],
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE)


def _stop():
    global _proc
    if _proc is None: return
    try: pickle.dump([], _proc.stdin); _proc.stdin.close()
    except Exception: pass
    try: _proc.wait(10)
    except subprocess.TimeoutExpired: _proc.kill(); _proc.wait(5)
    try: _proc.stdout.close()
    except Exception: pass
    _proc = None


def _let_go():
    global _timer
    with _lock:
        _stop(); _timer = None
    print("model let go", flush=True)


def loaded():
    return _proc is not None and _proc.poll() is None


def _ask(texts):
    """Vectors from the model's process; started (or started again, after a crash) as needed."""
    for attempt in (1, 2):
        if not loaded():
            _stop(); _start()
        try:
            pickle.dump(texts, _proc.stdin); _proc.stdin.flush()
            got = pickle.load(_proc.stdout)
            if isinstance(got, Exception): raise got
            return got
        except (EOFError, BrokenPipeError, ConnectionResetError, OSError, pickle.UnpicklingError):
            _stop()
            if attempt == 2: raise
    raise RuntimeError("the model's process did not answer")


def embed(texts):
    global _timer
    if not texts: return np.zeros((0, 384))
    with _lock:
        missing = list(dict.fromkeys(t for t in texts if t not in _seen))
        if missing:
            who = " > ".join(f.name for f in traceback.extract_stack()[-4:-1])
            if not loaded(): print("model loaded for", len(missing), "texts, from", who, flush=True)
            else: print("model: embedding", len(missing), "new texts, from", who, flush=True)
            v = _ask(missing)
            if len(_seen) + len(missing) > KEPT: _seen.clear()
            _seen.update(zip(missing, v))
            if _timer: _timer.cancel()
            _timer = threading.Timer(IDLE, _let_go)
            _timer.daemon = True
            _timer.start()
        return np.array([_seen[t] for t in texts])
