"""Keys for outside services, entered by the administrators (Admin > Services) and used here,
server side, so they never reach a browser.

  GET    /admin/services          each service: name, label, whether a key is set (never the key)
  PUT    /admin/services/<name>   {value}: set or replace the key
  DELETE /admin/services/<name>   remove it
  GET    /account/movies?from=YYYY-MM-DD&to=YYYY-MM-DD   films released in France in that window
                                  (any signed-in person; {configured: false} until a key is set)

The keys live in admin-state/service-keys.json (0600), in this container only."""
import base64, json, os, re, threading, time, urllib.parse, urllib.request
from admin_lldap import Error

SERVICES = {
    "tmdb": {"label": "TMDB (The Movie Database)", "help": "themoviedb.org: Settings > API > API Key (v3) or Read Access Token (v4)"},
}
FILE = os.path.join(os.environ.get("ADMIN_STATE_DIR", "/admin-state"), "service-keys.json")
_lock = threading.Lock()
_cache = {}                       # (from, to) -> (until, movies)
GENRES = {28: "Action", 12: "Aventure", 16: "Animation", 35: "Comédie", 80: "Policier", 99: "Documentaire", 18: "Drame",
          10751: "Familial", 14: "Fantastique", 36: "Histoire", 27: "Horreur", 10402: "Musique", 9648: "Mystère",
          10749: "Romance", 878: "Science-fiction", 10770: "Téléfilm", 53: "Thriller", 10752: "Guerre", 37: "Western"}

def _read():
    try:
        with open(FILE) as f: return json.load(f)
    except (OSError, ValueError): return {}

def key(name): return _read().get(name) or None

def listing():
    kept = _read()
    return [{"name": n, "label": s["label"], "help": s["help"], "set": bool(kept.get(n))} for n, s in SERVICES.items()]

def _write(d):
    tmp = FILE + ".tmp"
    with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(d, f)
    os.replace(tmp, FILE)

def put(name, value):
    if name not in SERVICES: raise Error("not found", 404)
    value = str(value or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9._~-]{8,300}", value): raise Error("bad key")
    with _lock: d = _read(); d[name] = value; _write(d)
    _cache.clear()
    return {"ok": True}

def remove(name):
    if name not in SERVICES: raise Error("not found", 404)
    with _lock: d = _read(); d.pop(name, None); _write(d)
    _cache.clear()
    return {"ok": True}

def route(m, p, body):
    """admin_service's /admin/services/<p...>."""
    if m == "GET" and not p: return listing()
    if m == "PUT" and len(p) == 1: return put(p[0], body().get("value"))
    if m == "DELETE" and len(p) == 1: return remove(p[0])
    raise Error("not found", 404)

DAY = re.compile(r"\d{4}-\d{2}-\d{2}")

def movies(start, end, fetch=None, now=time.time):
    """Films released in France between two days, most popular first; no key set: not configured."""
    if not (DAY.fullmatch(start or "") and DAY.fullmatch(end or "")): raise Error("bad dates")
    k = key("tmdb")
    if not k: return {"configured": False, "movies": []}
    hit = _cache.get((start, end))
    if hit and hit[0] > now(): return {"configured": True, "movies": hit[1]}
    # TMDB has two kinds of credential: the short v3 key (a parameter) and the long v4 "read access token" (a header).
    token = k.startswith("eyJ")
    q = urllib.parse.urlencode({**({} if token else {"api_key": k}), "language": "fr-FR", "region": "FR", "with_release_type": "2|3",
        "release_date.gte": start, "release_date.lte": end, "sort_by": "popularity.desc", "include_adult": "false"})
    try:
        if fetch: data = fetch(q)
        else:
            req = urllib.request.Request("https://api.themoviedb.org/3/discover/movie?" + q, headers={"Authorization": "Bearer " + k} if token else {})
            with urllib.request.urlopen(req, timeout=10) as r: data = json.load(r)
    except Exception: raise Error("upstream", 502)       # the URL holds the key: say nothing of it
    out = [{"id": x["id"], "title": str(x.get("title") or "")[:140], "date": x.get("release_date") or "",
            "overview": str(x.get("overview") or "")[:320], "genres": [GENRES[g] for g in x.get("genre_ids") or [] if g in GENRES][:3],
            "rating": round(x.get("vote_average") or 0, 1),
            "poster": x["poster_path"] if re.fullmatch(r"/[A-Za-z0-9_-]{5,60}\.jpg", str(x.get("poster_path") or "")) else None, "link": f"https://www.themoviedb.org/movie/{int(x['id'])}"}
           for x in (data.get("results") or [])[:30] if x.get("title")]
    _cache[(start, end)] = (now() + 6 * 3600, out)
    return {"configured": True, "movies": out}

_posters = {}                     # path -> {type, data}, the last 80

def poster(path, fetch=None):
    """One film poster from TMDB's image server as {type, data (base64)}: the page can take no image from
    elsewhere, so it asks here and shows it from memory. Only a plain /name.jpg path is taken."""
    if not re.fullmatch(r"/[A-Za-z0-9_-]{5,60}\.jpg", str(path or "")): raise Error("bad poster")
    if path in _posters: return _posters[path]
    try:
        if fetch: raw = fetch("https://image.tmdb.org/t/p/w342" + path)
        else:
            with urllib.request.urlopen("https://image.tmdb.org/t/p/w342" + path, timeout=10) as r: raw = r.read(600_000)
    except Exception: raise Error("upstream", 502)
    if not raw[:3] == b"\xff\xd8\xff": raise Error("upstream", 502)       # a JPEG, nothing else
    while len(_posters) >= 80: _posters.pop(next(iter(_posters)))
    _posters[path] = {"type": "image/jpeg", "data": base64.b64encode(raw).decode()}
    return _posters[path]
