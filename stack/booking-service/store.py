"""The service's state: each person's public address and types, and the appointments taken.
One JSON file, written whole, under one lock."""
import json, os, threading
from contextlib import contextmanager

PATH = os.path.join(os.environ.get("STATE_DIR", "/state"), "booking.json")
LOCK = threading.RLock()

def read():
    with LOCK:
        try:
            with open(PATH) as f: return json.load(f)
        except FileNotFoundError:
            return {"people": {}, "bookings": []}

@contextmanager
def change():
    with LOCK:
        state = read()
        yield state
        with open(PATH + ".tmp", "w") as f:
            json.dump(state, f)
            f.flush(); os.fsync(f.fileno())
        os.replace(PATH + ".tmp", PATH)
