"""The small local model: texts to vectors. Nothing of what is read leaves the server."""
import os, threading
import numpy as np

_model, _lock = None, threading.Lock()


def embed(texts):
    global _model
    if not texts: return np.zeros((0, 384))
    with _lock:
        if _model is None:
            from fastembed import TextEmbedding
            _model = TextEmbedding(os.environ["MODEL"], threads=int(os.environ.get("MODEL_THREADS", "2")), local_files_only=True)
        v = np.array(list(_model.embed(texts, batch_size=16)))
    return v / np.linalg.norm(v, axis=1, keepdims=True)
