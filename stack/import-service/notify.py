"""The message left in a person's inbox when their import is done, or needs them."""
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

TEXTS = {
    "fr": {
        "done": ("Vos mails de {source} sont arrivés", "L'import est terminé : {count} messages de {source} sont dans le dossier « Import » de votre messagerie.\n\nLe mot de passe d'application a été effacé de {brand}. Vous pouvez aussi le révoquer chez Google."),
        "password": ("L'import de {source} attend votre mot de passe", "Gmail refuse le mot de passe d'application. Créez-en un nouveau, puis collez-le dans Paramètres > Importer mes mails : l'import reprendra où il en était ({count} messages déjà copiés)."),
        "failing": ("L'import de {source} est bloqué", "L'import n'avance plus, après plusieurs essais ({count} messages déjà copiés). Ouvrez Paramètres > Importer mes mails pour le relancer."),
    },
    "en": {
        "done": ("Your mail from {source} is here", "The import is done: {count} messages from {source} are in the “Import” folder of your mailbox.\n\nThe app password has been deleted from {brand}. You can also revoke it at Google."),
        "password": ("The import of {source} needs your password", "Gmail refuses the app password. Make a new one and paste it in Settings > Import mail: the import will go on where it stopped ({count} messages already copied)."),
        "failing": ("The import of {source} is stuck", "The import stopped moving after several tries ({count} messages already copied). Open Settings > Import mail to start it again."),
    },
    "de": {
        "done": ("Ihre Mails von {source} sind da", "Der Import ist fertig: {count} Nachrichten von {source} liegen im Ordner „Import“ Ihres Postfachs.\n\nDas App-Passwort wurde in {brand} gelöscht. Sie können es auch bei Google widerrufen."),
        "password": ("Der Import von {source} braucht Ihr Passwort", "Gmail lehnt das App-Passwort ab. Erstellen Sie ein neues und fügen Sie es unter Einstellungen > Mails importieren ein: Der Import macht dort weiter, wo er aufgehört hat (bereits kopiert: {count})."),
        "failing": ("Der Import von {source} hängt", "Der Import kommt nach mehreren Versuchen nicht voran (bereits kopiert: {count}). Öffnen Sie Einstellungen > Mails importieren, um ihn neu zu starten."),
    },
    "es": {
        "done": ("Tu correo de {source} ya está aquí", "La importación ha terminado: {count} mensajes de {source} están en la carpeta «Import» de tu buzón.\n\nLa contraseña de aplicación se ha borrado de {brand}. También puedes revocarla en Google."),
        "password": ("La importación de {source} necesita tu contraseña", "Gmail rechaza la contraseña de aplicación. Crea una nueva y pégala en Ajustes > Importar correo: la importación seguirá donde se quedó ({count} mensajes ya copiados)."),
        "failing": ("La importación de {source} está bloqueada", "La importación no avanza tras varios intentos ({count} mensajes ya copiados). Abre Ajustes > Importar correo para reiniciarla."),
    },
}


def message(lang, kind, to, source, count, brand):
    subject, text = TEXTS.get((lang or "fr")[:2].lower(), TEXTS["en"])[kind]
    values = {"source": source, "count": count, "brand": brand}
    m = EmailMessage()
    m["From"] = f"{brand} <{to}>"
    m["To"] = to
    m["Subject"] = subject.format(**values)
    m["Date"] = formatdate()
    m["Message-ID"] = make_msgid(domain=to.split("@")[1])
    m["Auto-Submitted"] = "auto-generated"
    m.set_content(text.format(**values))
    return m.as_bytes(policy=m.policy.clone(linesep="\r\n"))
