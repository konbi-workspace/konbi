"""Compare local models on the three AI jobs (task draft, mail sorting, calendar event),
through the real code of sftpgo-hooks, on made-up French and English emails. Scores what
the person would see (after the code's safeguards), and times each answer.
  docker compose exec -T sftpgo-hooks python3 - <model> < tests/bench_ai.py
Pull the model first: docker compose exec ollama ollama pull <model>."""
import datetime as dt, json, sys, time
sys.path.insert(0, "/app")
import ai_drafts, ai_events, ai_sort

ai_drafts.MODEL = MODEL = sys.argv[1]
TODAY = dt.date(2026, 11, 27)      # a Friday

def mail(subject, text, sender="Paul Durand <paul@client.example>"):
    return {"subject": subject, "from": sender, "text": text}

# (email, actionable, accepted due dates, urgent)
TASKS = [
    (mail("Devis cuisine", "Bonjour, pouvez-vous m'envoyer le devis pour la cuisine avant mardi ? Merci, Paul"), True, {"2026-12-01"}, False),
    (mail("Contract", "Hi, could you send the signed contract by December 3? Thanks, Anna"), True, {"2026-12-03"}, False),
    (mail("URGENT fuite", "Urgent : il y a une fuite d'eau chez Mme Martin. Merci d'appeler le plombier aujourd'hui."), True, {"2026-11-27"}, True),
    (mail("Soldes d'hiver", "Soldes d'hiver : -50 % sur tout le carrelage jusqu'au 31 décembre ! Découvrez nos offres. Se désabonner.", "Carro <promo@carro.example>"), False, None, False),
    (mail("Office closed", "FYI, the office will be closed on December 24. Nothing to do on your side. Best, Anna"), False, None, False),
    (mail("Plan RDC", "Salut, peux-tu relire le plan du rez-de-chaussée et me dire si la cloison te convient ? Rien de pressé."), True, {None}, False),
    (mail("Tiles delivery", "Please confirm the delivery slot for the tiles tomorrow morning, the supplier is waiting."), True, {"2026-11-28"}, False),
    (mail("Facture 2026-118", "Bonjour, veuillez trouver la facture 2026-118 d'un montant de 1 240 €, à régler avant le 15 décembre."), True, {"2026-12-15"}, False),
    (mail("Merci", "Merci encore pour la visite, c'était très agréable. Bonne soirée à toute l'équipe."), False, None, False),
    (mail("Electrician", "Hi, can you book the electrician for next Wednesday? The client wants it done before Friday."), True, {"2026-12-02", "2026-12-04"}, False),
    (mail("Photos du chantier", "Il faudrait envoyer les photos du chantier à l'architecte d'ici vendredi prochain."), True, {"2026-12-04"}, False),
    (mail("Compte rendu", "Compte rendu de la réunion : le client valide la couleur sable pour le salon. La salle de bain reste blanche. Peux-tu commander la peinture avant le 30 novembre ? Les menuiseries arrivent en janvier."), True, {"2026-11-30"}, False),
]

def s(expected, subject, text, sender="Paul Durand <paul@client.example>"): return (expected, mail(subject, text, sender))
SORTING = [
    s("action-needed", "Plan", "Peux-tu me renvoyer le plan corrigé avant ce soir ?"),
    s("action-needed", "Question", "Could you check the measurements of the window and tell me if they are right?"),
    s("action-needed", "Choix du parquet", "Merci de me dire quel parquet vous choisissez pour que je puisse commander."),
    s("invoices", "Facture 2026-118", "Veuillez trouver ci-joint notre facture de 1 240 € payable à 30 jours.", "Compta <compta@fournisseur.example>"),
    s("invoices", "Your receipt", "Thank you for your payment of $49.00. Your receipt is attached.", "Billing <billing@saas.example>"),
    s("invoices", "Rappel de paiement", "Sauf erreur de notre part, la facture 877 reste impayée. Merci de procéder au règlement.", "Compta <compta@bois.example>"),
    s("clients", "Salle de bain", "Nous sommes ravis du résultat de la salle de bain, merci pour votre travail."),
    s("clients", "Our new floor", "The floor your team laid looks great, we really like the finish."),
    s("clients", "Retour sur le chantier", "Petit point d'information : les voisins sont prévenus, le chantier se passe bien de notre côté."),
    s("newsletters", "Nos offres de décembre", "Profitez de -30 % sur les luminaires. Offre valable jusqu'au 15. Voir la boutique.", "Lumina <news@lumina.example>"),
    s("newsletters", "Design weekly", "This week: 10 kitchen trends, our favourite tiles and an interview. Read more online.", "Design Weekly <hello@weekly.example>"),
    s("newsletters", "Salon de l'habitat", "Découvrez nos exposants et réservez votre entrée gratuite au salon de l'habitat.", "Salon <info@salon.example>"),
    s("notifications", "Nouvelle connexion", "Une nouvelle connexion à votre compte a été détectée depuis Lyon.", "Sécurité <no-reply@service.example>"),
    s("notifications", "Your package is on its way", "Your parcel 48213 has shipped and arrives Monday. Track it online.", "Parcel <notifications@parcel.example>"),
    s("notifications", "Backup report", "Backup of server NAS-1 completed successfully. 0 errors.", "NAS <noreply@nas.example>"),
    s("personal", "Dimanche", "Coucou ! Tu viens manger à la maison dimanche ? Les enfants seraient contents. Bisous, maman", "Maman <marie@famille.example>"),
    s("personal", "Holiday photos", "Hey! Here are the photos from our holiday, such good memories. Hugs, Sam", "Sam <sam@friends.example>"),
    s("personal", "Joyeux anniversaire", "Joyeux anniversaire ! Plein de bonnes choses pour cette nouvelle année, on fête ça bientôt ?", "Léa <lea@amis.example>"),
]

# (email, is an event, date, time, duration or None, place words or None, online or None)
EVENTS = [
    (mail("Chantier", "On se voit mardi à 14h au chantier, 12 rue des Lilas ?"), True, "2026-12-01", "14:00", None, "lilas", None),
    (mail("Call", "Can we have a 30 minute call on Thursday at 10am?"), True, "2026-12-03", "10:00", 30, None, True),
    (mail("Réunion de chantier", "Réunion de chantier le 8 décembre à 9h30, durée 1 heure, dans nos bureaux."), True, "2026-12-08", "09:30", 60, "bureaux", False),
    (mail("Lunch", "Lunch tomorrow at 12:30 at Café Lumière?"), True, "2026-11-28", "12:30", None, "lumi", False),
    (mail("Devis", "Merci pour le devis, il nous convient parfaitement."), False, None, None, None, None, None),
    (mail("Unpaid invoice", "The invoice from October 3 is still unpaid. Please have a look."), False, None, None, None, None, None),
    (mail("Échantillons", "Je passerai déposer les échantillons lundi à 8h."), True, "2026-11-30", "08:00", None, None, None),
    (mail("Visio architecte", "Visioconférence jeudi 3 décembre à 16h avec l'architecte, le lien suivra."), True, "2026-12-03", "16:00", None, None, True),
    (mail("Appointment", "Your dentist appointment is confirmed for December 14 at 3:15 pm, 4 High Street."), True, "2026-12-14", "15:15", None, "high street", False),
    (mail("Visite reportée", "La visite prévue mercredi est annulée. Elle est reportée à vendredi 4 décembre à 11h."), True, "2026-12-04", "11:00", None, None, None),
]

def timed(fn, *args):
    t = time.time()
    try: return fn(*args), time.time() - t, None
    except Exception as e: return None, time.time() - t, type(e).__name__

out = {"model": MODEL, "tasks": [], "sorting": [], "events": []}
first, load, err = timed(ai_sort.classify, SORTING[0][1])      # loads the model: not counted
out["first_call_s"] = round(load, 1)
for email, actionable, due, urgent in TASKS:
    r, sec, err = timed(ai_drafts.task_draft, email, [], TODAY)
    checks = {} if r is None else {"actionable": r["actionable"] == actionable}
    if r and actionable: checks["due"] = r["due_date"] in due
    if r and urgent: checks["urgent"] = r["priority"] == 4
    if r and not actionable: checks["not urgent"] = r["priority"] == 0
    out["tasks"].append({"case": email["subject"], "s": round(sec, 1), "ok": checks, "error": err,
                         "title": r and r["title"], "due": r and r["due_date"], "priority": r and r["priority"]})
for expected, email in SORTING:
    r, sec, err = timed(ai_sort.classify, email)
    out["sorting"].append({"case": email["subject"], "s": round(sec, 1), "ok": {"category": r == expected} if not err else {}, "error": err, "expected": expected, "got": r})
for email, is_event, date, clock, dur, place, online in EVENTS:
    r, sec, err = timed(ai_events.event_draft, email, TODAY)
    checks = {} if r is None else {"event": r["is_event"] == is_event}
    if r and is_event:
        checks.update(date=r["date"] == date, time=r["time"] == clock)
        if dur: checks["duration"] = r["duration"] == dur
        if place: checks["place"] = place in str(r["location"] or "").lower()
        if online is not None: checks["online"] = r["online"] == online
    out["events"].append({"case": email["subject"], "s": round(sec, 1), "ok": checks, "error": err,
                          "title": r and r["title"], "got": r and [r["date"], r["time"], r["duration"], r["location"], r["online"]]})
print("RESULT " + json.dumps(out, ensure_ascii=False))
