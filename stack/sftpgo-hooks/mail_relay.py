"""Tasks' emails (wiki decision 50): Vikunja's mailer sends here (port 2525, internal
only, no login); mail for people who turned Tasks emails off is dropped, the rest goes to
Stalwart through submission (465), logged in as the tasks@ mailbox, so it isn't spam.

Opt-outs: /state/mail-optout.json, a list of mail addresses (lower case), set from the
plugin through caldav_tokens.py (GET/PUT /mail-prefs).
"""
import asyncio, json, os, smtplib, ssl, threading

STATE = os.path.join(os.environ.get("STATE_DIR", "/state"), "mail-optout.json")
HOST = os.environ.get("RELAY_SMTP_HOST", "stalwart")
USER = os.environ.get("TASKS_MAIL_USER", "")
PASSWORD = os.environ.get("TASKS_MAIL_PASSWORD", "")
MAX_SIZE = 10 * 1024 * 1024
_lock = threading.Lock()

def opted_out():
    try:
        with open(STATE) as f: return set(json.load(f))
    except (OSError, ValueError): return set()

def set_opt_out(address, off):
    a = address.strip().lower()
    with _lock:
        s = opted_out()
        (s.add if off else s.discard)(a)
        tmp = STATE + ".tmp"
        with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f: json.dump(sorted(s), f)
        os.replace(tmp, STATE)

def forward(sender, rcpts, data):
    keep = [r for r in rcpts if r.lower() not in opted_out()]
    if not keep: return "dropped"
    ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE   # internal hop
    with smtplib.SMTP_SSL(HOST, 465, context=ctx, timeout=60) as s:
        s.login(USER, PASSWORD)
        s.sendmail(USER, keep, data)
    return f"sent to {len(keep)}"

async def session(reader, writer):
    async def say(line): writer.write((line + "\r\n").encode()); await writer.drain()
    await say("220 konbi-tasks-relay")
    sender, rcpts = None, []
    try:
        while True:
            line = await asyncio.wait_for(reader.readline(), 120)
            if not line: break
            cmd = line.decode(errors="replace").strip()
            up = cmd.upper()
            if up.startswith(("EHLO", "HELO")): await say(f"250-konbi-tasks-relay\r\n250 SIZE {MAX_SIZE}" if up.startswith("EHLO") else "250 konbi-tasks-relay")
            elif up.startswith("MAIL FROM:"): sender, rcpts = cmd[10:].strip().split()[0].strip("<>"), []; await say("250 OK")
            elif up.startswith("RCPT TO:"): rcpts.append(cmd[8:].strip().split()[0].strip("<>")); await say("250 OK")
            elif up == "DATA":
                if not rcpts: await say("503 no recipients"); continue
                await say("354 end with .")
                buf, size = [], 0
                while True:
                    l = await asyncio.wait_for(reader.readline(), 120)
                    if l in (b".\r\n", b".\n") or not l: break
                    size += len(l)
                    if size <= MAX_SIZE: buf.append(l[1:] if l.startswith(b"..") else l)
                if size > MAX_SIZE: await say("552 too big"); continue
                try:
                    result = await asyncio.to_thread(forward, sender, rcpts, b"".join(buf))
                    print(f"relay: {result}", flush=True); await say("250 OK")
                except Exception as e:
                    print(f"relay: failed: {e}", flush=True); await say("451 try again later")
                sender, rcpts = None, []
            elif up == "RSET": sender, rcpts = None, []; await say("250 OK")
            elif up == "NOOP": await say("250 OK")
            elif up == "QUIT": await say("221 bye"); break
            else: await say("502 not supported")
    except (asyncio.TimeoutError, ConnectionError): pass
    finally: writer.close()

def serve():
    async def main():
        server = await asyncio.start_server(session, "0.0.0.0", 2525)
        async with server: await server.serve_forever()
    asyncio.run(main())
