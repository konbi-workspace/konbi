#!/usr/bin/env python3
"""chatto-platform 1.0.3 speaks Chatto 0.4's live protocol; konbi's Chatto is 0.6. Its calls still
work, so this makes it ask for new messages every 3 seconds instead. Appends to the installed plugin,
once; run again after a plugin update: python3 -I ~/konbi/hermes/chat-poll.py, then restart hermes."""
import os

ADAPTER = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "plugins", "chatto-platform", "adapter.py")
MARK = "# --- konbi: polling ---"
PATCH = '''

# --- konbi: polling ---
async def _konbi_poll(self):
    while True:
        await asyncio.sleep(3)
        for rid in list(self._watch_room_ids):
            try:
                status, resp = await self._rpc(_PATH_GET_ROOM_EVENTS, {"roomId": rid})
                if status != 200:
                    logger.warning("Chatto poll: %s answered %s", rid, status)
                    continue
                for ev in resp.get("page", {}).get("events", []):
                    ev_id = str(ev.get("id", ""))
                    if not ev_id or self._is_seen(rid, ev_id):
                        continue
                    self._mark_seen(rid, ev_id)
                    msg = (ev.get("messagePosted") or {}).get("message")
                    if msg:
                        await self._dispatch_message(msg, rid)
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.warning("Chatto poll: failed for %s", rid, exc_info=True)


async def _konbi_start(self):
    self._ws_task = asyncio.create_task(_konbi_poll(self))
    return True


ChattoAdapter._start_websocket = _konbi_start
'''
text = open(ADAPTER).read()
if MARK not in text:
    open(ADAPTER, "a").write(PATCH)
print("Chat: polling in place")
