"""Live updates for the Chat plugin (bulwark-chatto SPEC 6.3).

Bulwark's plugin proxy carries no WebSocket, and Chatto refuses one from the plugin's
sandbox (Origin "null"). So the browser opens /chat-relay?t=<ticket> on the mail host;
this relay swaps the one-time ticket for the person's token (chat_connect.py), puts it in
the first message (Chatto's RealtimeSubscribe) and then passes Chatto's frames back.
The browser sends nothing after that first message. No content is stored or logged.
"""
import asyncio, json, logging, os, signal, urllib.error, urllib.parse, urllib.request
from http import HTTPStatus
from websockets.asyncio.client import connect
from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed, InvalidHandshake

PATH = "/chat-relay"
UPSTREAM = os.environ.get("CHAT_REALTIME_URL", "ws://chatto:4000/api/realtime")
SERVICE = os.environ.get("CHAT_SERVICE_URL", "http://sftpgo-hooks:8005")
SECRET = os.environ.get("CHAT_RELAY_SECRET", "")
PORT = int(os.environ.get("PORT", "8080"))
MAX_SUBSCRIBE = 16 * 1024
SUBSCRIBE_SECONDS = 10

def _varint(n):
    out = bytearray()
    while n > 0x7f:
        out.append(n & 0x7f | 0x80); n >>= 7
    out.append(n)
    return bytes(out)

def with_token(subscribe, token):
    """RealtimeSubscribe with bearer_token (field 2) set. In protobuf the last value of a
    field wins, so appending it replaces whatever the browser put there."""
    raw = token.encode()
    return bytes(subscribe) + b"\x12" + _varint(len(raw)) + raw

def redeem(ticket):
    """The person's token, or None when the ticket is refused."""
    req = urllib.request.Request(SERVICE + "/redeem", json.dumps({"ticket": ticket}).encode(),
                                 {"Content-Type": "application/json", "X-Relay-Secret": SECRET})
    try:
        with urllib.request.urlopen(req, timeout=20) as r: return json.load(r)["token"]
    except urllib.error.HTTPError as e:
        if e.code in (401, 403): return None
        raise

async def check(connection, request):
    """Before the WebSocket opens: the path and the ticket."""
    url = urllib.parse.urlsplit(request.path)
    if url.path == "/healthz": return connection.respond(HTTPStatus.OK, "ok\n")
    if url.path != PATH: return connection.respond(HTTPStatus.NOT_FOUND, "not found\n")
    ticket = (urllib.parse.parse_qs(url.query).get("t") or [""])[0]
    try: token = await asyncio.to_thread(redeem, ticket) if ticket else None
    except Exception as e:
        print(f"relay: ticket check failed: {type(e).__name__}", flush=True)
        return connection.respond(HTTPStatus.BAD_GATEWAY, "unavailable\n")
    if not token: return connection.respond(HTTPStatus.UNAUTHORIZED, "bad ticket\n")
    connection.token = token

async def _downstream(upstream, browser):
    async for frame in upstream: await browser.send(frame)

async def _browser_quiet(browser):
    async for _ in browser:
        await browser.close(1008, "only one message is expected"); return

def _passable(code):
    """Close codes a server may send on; the others (1005, 1006, 1015) are only observed."""
    return code is not None and (1000 <= code <= 1003 or 1007 <= code <= 1014 or 3000 <= code <= 4999)

async def relay(browser):
    try:
        try: first = await asyncio.wait_for(browser.recv(), SUBSCRIBE_SECONDS)
        except TimeoutError: return await browser.close(1008, "no subscription")
        if not isinstance(first, bytes): return await browser.close(1003, "binary messages only")
        async with connect(UPSTREAM, max_size=None, open_timeout=20) as upstream:       # no Origin header
            await upstream.send(with_token(first, browser.token))
            tasks = [asyncio.create_task(_downstream(upstream, browser)), asyncio.create_task(_browser_quiet(browser))]
            done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for t in pending: t.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)
            code, reason = upstream.close_code, upstream.close_reason
            # Chatto's reason for closing reaches the browser (it decides how to reconnect).
            await browser.close(code if _passable(code) else 1011, reason or "")
    except ConnectionClosed: pass
    except (OSError, InvalidHandshake) as e:
        print(f"relay: Chat unreachable: {type(e).__name__}", flush=True)
        await browser.close(1013, "try again later")

async def main():
    if len(SECRET) < 32: raise SystemExit("CHAT_RELAY_SECRET is missing")
    logging.getLogger("websockets").setLevel(logging.CRITICAL)     # its messages hold request paths (tickets)
    stop = asyncio.get_running_loop().create_future()
    asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, stop.set_result, None)
    async with serve(relay, "0.0.0.0", PORT, process_request=check, max_size=MAX_SUBSCRIBE):
        print(f"chat relay on :{PORT}", flush=True)
        await stop

if __name__ == "__main__":
    asyncio.run(main())
