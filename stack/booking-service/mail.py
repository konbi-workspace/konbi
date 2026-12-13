"""The messages about an appointment, sent by the stack's no-reply@ with the event attached.
A guest's mail carries nothing they typed: the public form can't be used to send text."""
import os, smtplib, ssl
from datetime import datetime, timezone
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid

def ics_text(value):
    return str(value).replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\r", "").replace("\n", "\\n")

def fold(line):
    """RFC 5545: lines of 75 bytes at most."""
    out, part = [], ""
    for char in line:
        if len((part + char).encode()) > (75 if not out else 74): out.append(part); part = ""
        part += char
    return "\r\n ".join([*out, part])

def ics(uid, start, end, title, where, cancelled=False, now=None):
    stamp = lambda t: t.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//konbi//booking//EN",
             f"METHOD:{'CANCEL' if cancelled else 'PUBLISH'}", "BEGIN:VEVENT", f"UID:{uid}",
             f"DTSTAMP:{stamp(now or datetime.now(timezone.utc))}", f"DTSTART:{stamp(start)}", f"DTEND:{stamp(end)}",
             f"SUMMARY:{ics_text(title)}", *([f"LOCATION:{ics_text(where)}"] if where else []),
             f"SEQUENCE:{1 if cancelled else 0}", f"STATUS:{'CANCELLED' if cancelled else 'CONFIRMED'}",
             "END:VEVENT", "END:VCALENDAR"]
    return "\r\n".join(fold(line) for line in lines) + "\r\n"

def send(to, subject, text, calendar, reply_to=None, cancelled=False):
    user = os.environ["MAILER_USER"]
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = formataddr((os.environ.get("BRAND_NAME", "konbi"), user)), to, " ".join(subject.split())
    m["Date"], m["Message-ID"] = formatdate(localtime=False), make_msgid(domain=user.rsplit("@", 1)[-1])
    m["Auto-Submitted"] = "auto-generated"
    if reply_to: m["Reply-To"] = reply_to
    m.set_content(text)
    m.add_attachment(calendar.encode(), maintype="text", subtype="calendar", filename="rendez-vous.ics",
                     params={"method": "CANCEL" if cancelled else "PUBLISH", "charset": "utf-8"})
    context = ssl.create_default_context()          # inside the stack: Stalwart's own certificate
    context.check_hostname, context.verify_mode = False, ssl.CERT_NONE
    with smtplib.SMTP_SSL(os.environ.get("STALWART_HOST", "stalwart"), 465, context=context, timeout=30) as s:
        s.login(user, os.environ["MAILER_PASSWORD"])
        s.send_message(m)
