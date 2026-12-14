"""The model's process (model.py starts it, stops it after IDLE seconds): lists of texts in on
stdin, normalised vectors out on stdout, both pickled; an empty list or the end of stdin stops it."""
import os, pickle, sys
import numpy as np


def main():
    inp, out = sys.stdin.buffer, sys.stdout.buffer
    sys.stdout = sys.stderr                          # nothing else may write to the answers
    from fastembed import TextEmbedding
    model = TextEmbedding(os.environ["MODEL"], threads=int(os.environ.get("MODEL_THREADS", "2")), local_files_only=True)
    while True:
        try: texts = pickle.load(inp)
        except EOFError: return
        if not texts: return
        try:
            v = np.array(list(model.embed(texts, batch_size=16)), dtype=np.float32)
            answer = v / np.linalg.norm(v, axis=1, keepdims=True)
        except Exception as e:
            answer = RuntimeError(f"{type(e).__name__}: {e}")
        pickle.dump(answer, out); out.flush()


if __name__ == "__main__":
    main()
