"""The small local model: texts to vectors. Nothing of what is read leaves the server.

The model (hundreds of megabytes once loaded) is there only while it is needed: loaded when texts
it has not seen come in (new articles after a pull of Miniflux), and let go after IDLE seconds. The
vectors of texts seen are kept (a theme's text, say), so asking again costs nothing."""
import ctypes, gc, os, sys, threading, traceback
import numpy as np

IDLE = int(os.environ.get("MODEL_IDLE", "90"))      # seconds without use, then the model is let go
KEPT = 6000                                          # vectors of texts kept
_model, _lock, _timer = None, threading.Lock(), None
_seen = {}


def _let_go():
    global _model, _timer
    with _lock:
        _model, _timer = None, None
    print("model let go", flush=True)
    gc.collect()
    try: ctypes.CDLL("libc.so.6").malloc_trim(0)     # give the memory back to the system
    except Exception: pass


def loaded():
    return _model is not None


def embed(texts):
    global _model, _timer
    if not texts: return np.zeros((0, 384))
    with _lock:
        missing = list(dict.fromkeys(t for t in texts if t not in _seen))
        if missing:
            if _model is None:
                who = [f.name for f in traceback.extract_stack()[-6:-1]]
                print("model loaded for", len(missing), "texts, from", " > ".join(who), flush=True)
                from fastembed import TextEmbedding
                _model = TextEmbedding(os.environ["MODEL"], threads=int(os.environ.get("MODEL_THREADS", "2")), local_files_only=True)
            print("model: embedding", len(missing), "new texts, from", " > ".join(f.name for f in traceback.extract_stack()[-4:-1]), flush=True)
            v = np.array(list(_model.embed(missing, batch_size=16)))
            v = v / np.linalg.norm(v, axis=1, keepdims=True)
            if len(_seen) + len(missing) > KEPT: _seen.clear()
            _seen.update(zip(missing, v))
            if _timer: _timer.cancel()
            _timer = threading.Timer(IDLE, _let_go)
            _timer.daemon = True
            _timer.start()
        return np.array([_seen[t] for t in texts])
