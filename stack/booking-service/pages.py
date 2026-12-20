"""The public pages: plain HTML, no script. Everything shown that someone typed is escaped."""
from html import escape
from urllib.parse import quote
import booking, slots

TEXT = {
    "en": {"book": "Book an appointment", "with": "with {name}", "minutes": "{n} min", "video": "Video meeting", "none": "No appointment can be booked at the moment.", "nofree": "No time is free in the next {n} days.", "zone": "Times are shown for {zone}.", "back": "Back", "name": "Your name", "email": "Your e-mail", "note": "Message (optional)", "confirm": "Book", "taken": "That time has just been taken. Choose another.", "name.bad": "Enter your name.", "email.bad": "Enter a valid e-mail address.", "limit": "No more appointments can be booked for now.", "done": "Your appointment is booked", "sent": "A confirmation has been sent to your e-mail.", "yours": "Your appointment", "join": "Join the video meeting", "cancel": "Cancel this appointment", "cancelled": "The appointment is cancelled.", "missing": "This page doesn't exist, or no longer does.", "slow": "Too many requests. Try again later.", "broken": "Something went wrong. Try again in a moment."},
    "fr": {"book": "Prendre rendez-vous", "with": "avec {name}", "minutes": "{n} min", "video": "Visio", "none": "Aucun rendez-vous n'est proposé pour le moment.", "nofree": "Aucun créneau libre dans les {n} prochains jours.", "zone": "Les heures sont celles de {zone}.", "back": "Retour", "name": "Votre nom", "email": "Votre e-mail", "note": "Message (facultatif)", "confirm": "Réserver", "taken": "Ce créneau vient d'être pris. Choisissez-en un autre.", "name.bad": "Indiquez votre nom.", "email.bad": "Indiquez une adresse e-mail valide.", "limit": "Aucune autre réservation n'est possible pour le moment.", "done": "Votre rendez-vous est réservé", "sent": "Une confirmation vous a été envoyée par e-mail.", "yours": "Votre rendez-vous", "join": "Rejoindre la visio", "cancel": "Annuler ce rendez-vous", "cancelled": "Le rendez-vous est annulé.", "missing": "Cette page n'existe pas, ou plus.", "slow": "Trop de demandes. Réessayez plus tard.", "broken": "Un problème est survenu. Réessayez dans un instant."},
    "de": {"book": "Termin buchen", "with": "mit {name}", "minutes": "{n} Min.", "video": "Videotreffen", "none": "Zurzeit kann kein Termin gebucht werden.", "nofree": "In den nächsten {n} Tagen ist keine Zeit frei.", "zone": "Uhrzeiten für {zone}.", "back": "Zurück", "name": "Ihr Name", "email": "Ihre E-Mail", "note": "Nachricht (freiwillig)", "confirm": "Buchen", "taken": "Diese Zeit wurde gerade vergeben. Wählen Sie eine andere.", "name.bad": "Geben Sie Ihren Namen an.", "email.bad": "Geben Sie eine gültige E-Mail-Adresse an.", "limit": "Zurzeit sind keine weiteren Buchungen möglich.", "done": "Ihr Termin ist gebucht", "sent": "Eine Bestätigung wurde an Ihre E-Mail gesendet.", "yours": "Ihr Termin", "join": "Am Videotreffen teilnehmen", "cancel": "Diesen Termin absagen", "cancelled": "Der Termin ist abgesagt.", "missing": "Diese Seite gibt es nicht (mehr).", "slow": "Zu viele Anfragen. Versuchen Sie es später.", "broken": "Etwas ist schiefgelaufen. Versuchen Sie es gleich noch einmal."},
}

STYLE = """:root{--bg:#f4f5f7;--card:#fff;--text:#111827;--muted:#6b7280;--line:#e5e7eb;--main:#2563eb;--soft:#eff6ff;--warn:#b45309}
@media(prefers-color-scheme:dark){:root{--bg:#0f172a;--card:#1e293b;--text:#f1f5f9;--muted:#94a3b8;--line:#334155;--main:#3b82f6;--soft:#172554;--warn:#fbbf24}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:560px;margin:0 auto;padding:24px 16px 48px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:24px;margin-top:12px}
h1{font-size:22px;margin:0}h2{font-size:15px;margin:0}.muted{color:var(--muted);font-size:13px}.warn{color:var(--warn)}
a{color:var(--main)}a.back{text-decoration:none;font-size:14px}
a.type{display:block;text-decoration:none;color:inherit;border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin-top:10px}
a.type:hover{border-color:var(--main);background:var(--soft)}
details{border-top:1px solid var(--line)}summary{cursor:pointer;padding:12px 0;font-weight:600}
.times{display:grid;grid-template-columns:repeat(auto-fill,minmax(88px,1fr));gap:8px;padding:0 0 14px}
.times a{text-align:center;text-decoration:none;border:1px solid var(--line);border-radius:8px;padding:9px 0}
.times a:hover{border-color:var(--main);background:var(--soft)}
label{display:block;font-size:13px;font-weight:600;margin:14px 0 4px}
input,textarea{width:100%;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:9px 12px}
button,.button{display:inline-block;font:inherit;font-weight:600;border:0;border-radius:8px;padding:10px 18px;margin-top:16px;background:var(--main);color:#fff;cursor:pointer;text-decoration:none}
button.quiet{background:none;color:var(--muted);border:1px solid var(--line)}
.trap{position:absolute;left:-9999px}"""

def page(lang, title, body):
    return (f'<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<meta name="robots" content="noindex"><link rel="icon" href="/favicon.ico"><title>{escape(title)}</title><style>{STYLE}</style></head><body><main>{body}</main></body></html>')

def message(lang, key):
    return page(lang, TEXT[lang]["book"], f'<div class="card"><p>{escape(TEXT[lang][key])}</p></div>')

def facts(lang, kind):
    t = TEXT[lang]
    where = t["video"] if kind["meeting"] else kind["place"]
    return escape(" · ".join(filter(None, [t["minutes"].format(n=kind["minutes"]), where])))

def types(lang, handle, entry):
    t = TEXT[lang]
    rows = "".join(f'<a class="type" href="/rdv/{quote(handle)}/{quote(k["id"])}"><h2>{escape(k["title"])}</h2><div class="muted">{facts(lang, k)}</div></a>' for k in entry["types"])
    return page(lang, t["book"], f'<div class="card"><h1>{escape(entry["name"])}</h1><div class="muted">{escape(t["book"])}</div>{rows or "<p>" + escape(t["none"]) + "</p>"}</div>')

def head(lang, handle, entry, kind):
    t = TEXT[lang]
    back = f'<a class="back" href="/rdv/{quote(handle)}">‹ {escape(t["back"])}</a>' if len(entry["types"]) > 1 else ""
    return back, f'<h1>{escape(kind["title"])}</h1><div class="muted">{escape(t["with"].format(name=entry["name"]))} · {facts(lang, kind)}</div>'

def times(lang, handle, entry, kind, starts, problem=""):
    t = TEXT[lang]
    back, title = head(lang, handle, entry, kind)
    days = {}
    for start in starts:
        local = start.astimezone(slots.ZoneInfo(entry["zone"]))
        days.setdefault(local.date(), []).append((local.strftime("%H:%M"), int(start.timestamp())))
    base = f'/rdv/{quote(handle)}/{quote(kind["id"])}'
    listed = "".join(
        f'<details{" open" if i == 0 else ""}><summary>{escape(booking.day_name(day, lang))}</summary><div class="times">'
        + "".join(f'<a href="{base}?at={at}">{label}</a>' for label, at in found) + "</div></details>"
        for i, (day, found) in enumerate(days.items()))
    warn = f'<p class="warn" role="alert">{escape(t[problem])}</p>' if problem else ""
    body = listed or f'<p>{escape(t["nofree"].format(n=slots.HORIZON))}</p>'
    return page(lang, kind["title"], f'{back}<div class="card">{title}{warn}<p class="muted">{escape(t["zone"].format(zone=entry["zone"]))}</p>{body}</div>')

def form(lang, handle, entry, kind, start, typed=None, problem=""):
    t, typed = TEXT[lang], typed or {}
    value = lambda key: escape(str(typed.get(key, "")), quote=True)
    base = f'/rdv/{quote(handle)}/{quote(kind["id"])}'
    _, title = head(lang, handle, entry, kind)
    warn = f'<p class="warn" role="alert">{escape(t[problem])}</p>' if problem else ""
    return page(lang, kind["title"], f'<a class="back" href="{base}">‹ {escape(t["back"])}</a><div class="card">{title}'
        f'<p><strong>{escape(booking.when(start, entry["zone"], lang))}</strong></p>{warn}<form method="post" action="{base}">'
        f'<input type="hidden" name="at" value="{int(start.timestamp())}">'
        f'<label for="n">{escape(t["name"])}</label><input id="n" name="name" required maxlength="80" autocomplete="name" value="{value("name")}">'
        f'<label for="e">{escape(t["email"])}</label><input id="e" name="email" type="email" required maxlength="200" autocomplete="email" value="{value("email")}">'
        f'<label for="m">{escape(t["note"])}</label><textarea id="m" name="note" rows="3" maxlength="500">{value("note")}</textarea>'
        f'<div class="trap" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></div>'
        f'<button type="submit">{escape(t["confirm"])}</button></form></div>')

def appointment(lang, entry, booked, new=False):
    t = TEXT[lang]
    start = slots.datetime.fromtimestamp(booked["start"], slots.UTC)
    where = (f'<p><a class="button" href="{escape(booking.MEET_URL)}/{escape(booked["room"])}" rel="noreferrer">{escape(t["join"])}</a></p>' if booked.get("room")
             else f'<p>{escape(booked.get("place", ""))}</p>')
    return page(lang, t["yours"], f'<div class="card"><h1>{escape(t["done" if new else "yours"])}</h1>'
        f'<p><strong>{escape(booked["title"])}</strong> {escape(t["with"].format(name=entry["name"]))}<br>{escape(booking.when(start, entry["zone"], lang))}</p>'
        f'{where}{"<p class=muted>" + escape(t["sent"]) + "</p>" if new else ""}'
        f'<form method="post" action="/rdv/c/{escape(booked["token"])}"><button class="quiet" type="submit">{escape(t["cancel"])}</button></form></div>')
