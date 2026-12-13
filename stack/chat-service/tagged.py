"""The messages that name a tag ("#name"), for the Tags app: searched with the person's own
sign-in, so only what they can read."""
import re
import accounts, chatto

API = "/api/connect/chatto.api.v1."
MOST = 50

def hashtag(name):
    """How a tag is written in a message: "#name", several words joined by dashes."""
    return "-".join(str(name or "").split())

def names(body, tag):
    return bool(re.search(r"(?<![\w&])#" + re.escape(tag) + r"(?![\w-])", body or "", re.IGNORECASE))

def _call(uid, method, body):
    rec = accounts.record(uid)
    status, answer = chatto.api(API + method, body, rec.get("token")) if rec.get("token") else (401, {})
    if status == 401:
        with accounts.locked(uid):
            token = accounts.access_token(uid, accounts.record(uid))
        status, answer = chatto.api(API + method, body, token)
    if status != 200: raise chatto.Error(f"{method.split('/')[-1]}: {status}")
    return answer

def messages(uid, name, call=_call):
    tag = hashtag(name)
    if not tag or len(tag) > 100: return {"messages": []}
    found = call(uid, "MessageSearchService/SearchMessages",
                 {"query": tag.replace('"', ""), "order": "MESSAGE_SEARCH_ORDER_NEWEST", "pageSize": 100}).get("results") or []
    kept = [r["message"] for r in found if names(r.get("message", {}).get("body"), tag)][:MOST]
    if not kept: return {"messages": []}
    rooms = call(uid, "RoomDirectoryService/BatchGetRooms", {"roomIds": sorted({m["roomId"] for m in kept})}).get("rooms") or []
    users = call(uid, "UserService/BatchGetUsers", {"userIds": sorted({m["actorId"] for m in kept if m.get("actorId")})}).get("users") or []
    room = {r["room"]["id"]: r["room"].get("name", "") for r in rooms}
    who = {u["user"]["id"]: u["user"].get("displayName") or u["user"].get("login", "") for u in users}
    return {"messages": [{"id": m["id"], "text": " ".join(m["body"].split())[:200], "at": m.get("createdAt", ""),
                          "who": who.get(m.get("actorId"), ""), "room": room.get(m["roomId"], ""),
                          "path": f"r/{m['roomId']}" + (f"/t/{m['threadRootEventId']}" if m.get("threadRootEventId") else "") + f"/m/{m['id']}"}
                         for m in kept]}
