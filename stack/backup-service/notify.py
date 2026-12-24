"""The mail that says how each backup went, sent through Stalwart by the mailer account. It is
ordinary mail: a phone with the webmail's notifications announces it."""
import os, smtplib, ssl
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
import signature

SERVICE = {"en": "Backups", "fr": "Sauvegardes", "de": "Sicherungen"}   # in the signature
TEXTS = {
    "en": {"ok": "Backup done", "partial": "Backup incomplete", "stale": "Backup of old data", "failed": "Backup failed", "running": "Backup still running",
           "server": "whole server", "mine": "your data", "ok.body": "The backup of {what} to {where} worked.",
           "partial.body": "The backup of {what} to {where} ran, but not everything was saved.",
           "stale.body": "The backup of the whole server to {where} ran, but the nightly export is old or failed: the copy does not hold today's data.",
           "failed.body": "The backup of {what} to {where} failed.", "running.body": "The backup of {what} to {where} has been running for twelve hours.",
           "missed": "Not saved: {list}.", "reason": "Reason: {error}", "see": "Details in the webmail: Settings, Backups."},
    "fr": {"ok": "Sauvegarde réussie", "partial": "Sauvegarde incomplète", "stale": "Sauvegarde de données anciennes", "failed": "Échec de la sauvegarde", "running": "Sauvegarde toujours en cours",
           "server": "tout le serveur", "mine": "vos données", "ok.body": "La sauvegarde de {what} vers {where} a réussi.",
           "partial.body": "La sauvegarde de {what} vers {where} a eu lieu, mais tout n'a pas été enregistré.",
           "stale.body": "La sauvegarde de tout le serveur vers {where} a eu lieu, mais l'export de la nuit est ancien ou a échoué : la copie ne contient pas les données du jour.",
           "failed.body": "La sauvegarde de {what} vers {where} a échoué.", "running.body": "La sauvegarde de {what} vers {where} tourne depuis douze heures.",
           "missed": "Non enregistré : {list}.", "reason": "Raison : {error}", "see": "Détails dans le webmail : Réglages, Sauvegardes."},
    "de": {"ok": "Sicherung erfolgreich", "partial": "Sicherung unvollständig", "stale": "Sicherung alter Daten", "failed": "Sicherung fehlgeschlagen", "running": "Sicherung läuft noch",
           "server": "den ganzen Server", "mine": "Ihre Daten", "ok.body": "Die Sicherung für {what} nach {where} war erfolgreich.",
           "partial.body": "Die Sicherung für {what} nach {where} lief, aber nicht alles wurde gesichert.",
           "stale.body": "Die Sicherung des ganzen Servers nach {where} lief, aber der nächtliche Export ist alt oder fehlgeschlagen: Die Kopie enthält nicht die heutigen Daten.",
           "failed.body": "Die Sicherung für {what} nach {where} ist fehlgeschlagen.", "running.body": "Die Sicherung für {what} nach {where} läuft seit zwölf Stunden.",
           "missed": "Nicht gesichert: {list}.", "reason": "Grund: {error}", "see": "Details im Webmail: Einstellungen, Sicherungen."},
}


def language(wanted):
    code = str(wanted or "")[:2].lower()
    return code if code in TEXTS else "en"


def message(lang, kind, server, where, missed=(), error=None, brand="konbi"):
    """(subject, text) for one finished backup; kind: ok | partial | stale | failed | running."""
    t = TEXTS[language(lang)]
    what = t["server" if server else "mine"]
    lines = [t[f"{kind}.body"].format(what=what, where=where)]
    if missed: lines.append(t["missed"].format(list=", ".join(missed)))
    if error and kind != "ok": lines.append(t["reason"].format(error=str(error)[:600]))
    return f"{t[kind]} ({brand})", "\n\n".join([*lines, t["see"]]) + "\n"


def mailer():
    """fn(to, subject, text, lang), or None until the mailer account is set up."""
    user, password = os.environ.get("MAILER_USER"), os.environ.get("MAILER_PASSWORD")
    if not (user and password): return None
    def send(to, subject, text, lang=None):
        m = EmailMessage()
        m["From"], m["To"], m["Subject"] = formataddr((os.environ.get("BRAND_NAME", "konbi"), user)), to, subject
        m["Date"], m["Message-ID"] = formatdate(localtime=False), make_msgid(domain=user.rsplit("@", 1)[-1])
        m["Auto-Submitted"] = "auto-generated"
        code = language(lang)
        plain, page = signature.signed(text, code, os.environ.get("KONBI_WEBMAIL_URL", ""), SERVICE[code])
        m.set_content(plain); m.add_alternative(page, subtype="html")
        m.get_payload()[1].add_related(signature.LOGO, "image", "png", cid=f"<{signature.CID}>", disposition="inline", filename="konbi.png")
        context = ssl.create_default_context()      # inside the stack: Stalwart's own certificate
        context.check_hostname, context.verify_mode = False, ssl.CERT_NONE
        with smtplib.SMTP_SSL(os.environ.get("STALWART_HOST", "stalwart"), 465, context=context, timeout=30) as s:
            s.login(user, password)
            s.send_message(m)
    return send
