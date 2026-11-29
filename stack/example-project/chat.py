"""The conversation of the example project (story.py) in the project's own room, which the
Chat service makes by itself (wiki decision 91). Runs inside the chat-service container
after seed.py. "remove" (before seed.py's) takes the messages away and frees the room's
name; the service archives the room once the project is gone.
Usage: python3 chat.py add <assets folder> | remove"""
import base64, hashlib, json, mimetypes, os, sys, time, uuid
sys.path.insert(0, "/app")
import accounts as a, chatto, directory, project_rooms as pr
import story

STATE = os.path.join(os.environ.get("STATE_DIR", "/state"), "example-project-chat.json")

def call(method, body, token):
    return pr.call(f"api.v1.{method}", body, token)

def room_id(wait=0):
    """The example project's room, once the whole team is in it."""
    for _ in range(wait // 3 + 1):
        project = next((p for p in directory.projects().values() if p.name == story.NAME), None)
        rec = project and pr.saved()["rooms"].get(project.who)
        if rec:
            ids = {a.record(u)["id"] for u in story.TEAM if a.record(u)}
            try:
                if ids <= pr.members(rec["id"], a._service_token()): return rec["id"]
            except chatto.Error: pass
        time.sleep(3)
    sys.exit("The project's room isn't there. Is the Chat service running?")

def upload(room, path, token):
    with open(path, "rb") as f: raw = f.read()
    digest = hashlib.sha256(raw).hexdigest()
    started = call("AssetUploadService/CreateUpload", {"roomId": room, "filename": os.path.basename(path),
                   "contentType": mimetypes.guess_type(path)[0] or "application/octet-stream", "size": len(raw), "sha256": digest}, token)["upload"]
    ident = started.get("uploadId") or started["id"]
    call("AssetUploadService/UploadChunk", {"uploadId": ident, "offset": 0, "content": base64.b64encode(raw).decode(), "chunkSha256": digest}, token)
    done = call("AssetUploadService/CompleteUpload", {"uploadId": ident}, token)
    asset = done.get("asset") or done.get("upload") or done
    return asset.get("assetId") or asset["id"]

def add(assets):
    if os.path.exists(STATE): sys.exit("The conversation is already there: run \"remove\" first.")
    room = room_id(wait=420)
    tokens = {u: a.issue_api(u) for u in story.TEAM}
    sent, made = {}, {"room": room, "messages": []}
    for key, who, text, files, thread, reactions in story.CHAT:
        body = {"roomId": room, "body": text, "idempotencyKey": str(uuid.uuid4())}
        if files: body["attachmentAssetIds"] = [upload(room, os.path.join(assets, f), tokens[who]) for f in files]
        if thread: body["threadRootEventId"] = sent[thread]
        out = call("MessageService/CreateMessage", body, tokens[who])
        message = out.get("message") or out.get("event") or out
        sent[key] = message.get("eventId") or message["id"]
        made["messages"].append([who, sent[key]])
        with open(STATE, "w") as f: json.dump(made, f)
        for reactor, emoji in reactions:
            call("MessageService/AddReaction", {"roomId": room, "messageEventId": sent[key], "emoji": emoji}, tokens[reactor])
        time.sleep(1)
    print(f"Chat: {len(story.CHAT)} messages in the project's room")

def remove():
    try:
        with open(STATE) as f: made = json.load(f)
    except OSError: made = {"messages": []}
    for who, event in reversed(made["messages"]):
        try: call("MessageService/DeleteMessage", {"roomId": made["room"], "eventId": event}, a.issue_api(who))
        except chatto.Error as e: print(f"Chat: a message stays ({e})")
    # The room's name is freed for the next time; it is archived once the project is gone.
    project = next((p for p in directory.projects().values() if p.name == story.NAME), None)
    rec = project and pr.saved()["rooms"].get(project.who)
    room = made.get("room") or (rec and rec["id"])
    if room:
        try: call("RoomService/UpdateRoom", {"roomId": room, "name": f"removed {int(time.time())}", "updateMask": "name"}, a._service_token())
        except chatto.Error as e: print(f"Chat: the room keeps its name ({e})")
    if os.path.exists(STATE): os.remove(STATE)
    print("Chat: removed")

if __name__ == "__main__":
    if sys.argv[1:2] == ["add"] and len(sys.argv) == 3: add(sys.argv[2])
    elif sys.argv[1:] == ["remove"]: remove()
    else: sys.exit(__doc__)
