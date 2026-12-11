"""Small JSON files, written whole: what each person follows, and what is known about articles."""
import json, os, threading


class Store:
    def __init__(self, path, defaults):
        self.path, self.lock = path, threading.RLock()
        try:
            with open(path) as f: self.data = json.load(f)
        except (OSError, ValueError):
            self.data = {}
        for name, empty in defaults: self.data.setdefault(name, type(empty)(empty))

    def update(self, change):
        """One change at a time, written before anyone reads it back."""
        with self.lock:
            change(self.data)
            tmp = self.path + ".new"
            with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(self.data, f)
            os.replace(tmp, self.path)
