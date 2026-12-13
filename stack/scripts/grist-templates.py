#!/usr/bin/env python3
"""konbi's templates in Grist: a franchise restaurant (checklists per shift, deliveries, incidents).

Run inside the grist container (scripts/up.sh does):
    docker compose exec -T -e GRIST_TEMPLATE_USER=<mail> grist python3 - < scripts/grist-templates.py
Makes each document once, and leaves an existing one alone. All names and figures are invented.
"""
import datetime, json, os, sys, urllib.parse, urllib.request

BASE = os.environ.get("GRIST_TEMPLATE_URL", "http://127.0.0.1:8484")
USER = os.environ["GRIST_TEMPLATE_USER"]
SPACE = "Franchise restaurant"


def call(method, path, body=None):
    request = urllib.request.Request(BASE + path, method=method, data=None if body is None else json.dumps(body).encode(),
                                     headers={"Remote-Email": USER, "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest"})
    with urllib.request.urlopen(request, timeout=60) as answer:
        text = answer.read()
    return json.loads(text) if text else None


def col(cid, label, kind="Text", formula=None, **options):
    made = {"id": cid, "label": label, "type": kind, "isFormula": formula is not None, "formula": formula or ""}
    if options:
        made["widgetOptions"] = json.dumps(options, ensure_ascii=False)
    return made


def check(cid, label):
    return col(cid, label, "Bool", widget="CheckBox")


def choice(cid, label, choices):
    return col(cid, label, "Choice", choices=choices)


# Each shift's list: (table, title, its boxes, its temperatures as (column, label, lowest, highest)).
SHIFTS = [
    ("Ouverture", "Ouverture", [("Lavage_mains", "Mains et tenues contrôlées"), ("Plans_travail", "Plans de travail désinfectés"),
                                ("Dates", "Dates limites vérifiées"), ("Caisse", "Fond de caisse compté"), ("Salle", "Salle et toilettes prêtes")],
     [("Temp_frigo", "Chambre froide (°C)", 0, 4), ("Temp_congel", "Congélateur (°C)", -30, -18)]),
    ("Midi", "Service du midi", [("Mise_en_place", "Mise en place complète"), ("Allergenes", "Affichage des allergènes à jour"),
                                 ("Lavage_mains", "Lavage des mains suivi"), ("Salle", "Salle débarrassée après le service")],
     [("Temp_frigo", "Frigo de ligne (°C)", 0, 4), ("Temp_chaud", "Maintien au chaud (°C)", 63, 95)]),
    ("Soir", "Service du soir", [("Mise_en_place", "Mise en place complète"), ("Huile", "Huile de friture contrôlée"),
                                 ("Dechets", "Poubelles vidées"), ("Salle", "Salle débarrassée après le service")],
     [("Temp_frigo", "Frigo de ligne (°C)", 0, 4), ("Temp_chaud", "Maintien au chaud (°C)", 63, 95)]),
    ("Fermeture", "Fermeture", [("Nettoyage", "Cuisine nettoyée et désinfectée"), ("Filmage", "Produits filmés et datés"),
                                ("Gaz", "Gaz et appareils coupés"), ("Caisse", "Caisse comptée et mise au coffre"), ("Alarme", "Portes fermées, alarme mise")],
     [("Temp_frigo", "Chambre froide (°C)", 0, 4), ("Temp_congel", "Congélateur (°C)", -30, -18)]),
]


def who():
    # The date is filled in when the row is made.
    made = {**col("Le", "Date et heure", "DateTime:Europe/Paris"), "formula": "NOW()"}
    return [made, col("Jour", "Jour", "Date", formula="$Le.date() if $Le else None"),
            col("Restaurant", "Restaurant", "Ref:Restaurants"), col("Fait_par", "Fait par")]


def shift_table(table, boxes, temps):
    missing = " + ".join(f"(0 if ${c} else 1)" for c, _ in boxes)
    wrong = "".join(f"if ${c} is None or ${c} == '' or not ({low} <= float(${c}) <= {high}):\n    out.append('{label}')\n"
                    for c, label, low, high in [(c, label.replace(" (°C)", ""), low, high) for c, label, low, high in temps])
    alerts = f"out = []\nn = {missing}\nif n:\n    out.append('%d point(s) non coché(s)' % n)\n{wrong}return ', '.join(out)"
    return (["AddTable", table, who()
             + [check(c, label) for c, label in boxes]
             + [col(c, label, "Numeric", decimals=1) for c, label, _, _ in temps]
             + [col("Photo", "Photo", "Attachments"), col("Remarques", "Remarques"),
                col("Alertes", "Alertes", formula=alerts), col("Conforme", "Conforme", "Bool", formula="not $Alertes")]])


def tables():
    done = [col(f"{t}_du_jour", f"{title} aujourd'hui", "Bool",
                formula=f"bool({t}.lookupRecords(Restaurant=$id, Jour=TODAY()))") for t, title, _, _ in SHIFTS]
    return [
        ["AddTable", "Restaurants", [col("Nom", "Nom"), col("Ville", "Ville"), col("Responsable", "Responsable")]],
        ["AddTable", "Equipe", [col("Nom", "Nom"), col("Courriel", "Adresse du compte"), col("Restaurant", "Restaurant", "Ref:Restaurants"),
                                choice("Role", "Rôle", ["Équipier", "Responsable", "Siège"])]],
        *[shift_table(t, boxes, temps) for t, _, boxes, temps in SHIFTS],
        ["AddTable", "Livraisons", who() + [col("Fournisseur", "Fournisseur"), choice("Famille", "Famille", ["Frais", "Surgelé", "Sec", "Boissons"]),
                                            col("Temperature", "Température à réception (°C)", "Numeric", decimals=1), check("Emballage", "Emballages intacts"),
                                            check("Dates", "Dates conformes"), choice("Decision", "Décision", ["Acceptée", "Acceptée avec réserve", "Refusée"]),
                                            col("Photo", "Photo du bon", "Attachments"), col("Remarques", "Remarques")]],
        ["AddTable", "Incidents", who() + [choice("Type", "Type", ["Matériel", "Hygiène", "Client", "Sécurité", "Personnel"]),
                                           choice("Gravite", "Gravité", ["Faible", "Moyenne", "Urgente"]), col("Description", "Ce qui s'est passé"),
                                           col("Photo", "Photo", "Attachments"), choice("Suivi", "Suivi", ["Ouvert", "En cours", "Réglé"]),
                                           col("Action", "Action menée")]],
        *[["AddVisibleColumn", "Restaurants", c["id"], {k: v for k, v in c.items() if k != "id"}] for c in done],
    ]


def paris_now():
    return datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=1)))


def samples(doc):
    def add(table, rows):
        call("POST", f"/api/docs/{doc}/tables/{table}/records", {"records": [{"fields": r} for r in rows]})
    add("Restaurants", [{"Nom": "Le Comptoir des Halles", "Ville": "Nantes", "Responsable": "Camille R."},
                        {"Nom": "Le Comptoir du Port", "Ville": "La Rochelle", "Responsable": "Sami B."}])
    add("Equipe", [{"Nom": "Camille R.", "Courriel": "camille@exemple.test", "Restaurant": 1, "Role": "Responsable"},
                   {"Nom": "Noa L.", "Courriel": "noa@exemple.test", "Restaurant": 1, "Role": "Équipier"},
                   {"Nom": "Sami B.", "Courriel": "sami@exemple.test", "Restaurant": 2, "Role": "Responsable"}])
    now = paris_now().replace(minute=0, second=0, microsecond=0)
    for table, _, boxes, temps in SHIFTS:
        rows = []
        for days, restaurant, good in ((0, 1, True), (1, 1, True), (1, 2, False), (2, 2, True)):
            if days == 0 and table != "Ouverture":
                continue
            at = (now - datetime.timedelta(days=days)).replace(hour={"Ouverture": 9, "Midi": 14, "Soir": 21, "Fermeture": 23}[table])
            row = {"Le": int(at.timestamp()), "Restaurant": restaurant, "Fait_par": "Noa L." if restaurant == 1 else "Sami B."}
            row.update({c: good or i > 0 for i, (c, _) in enumerate(boxes)})
            row.update({c: (round((low + high) / 2, 1) if good or i else high + 3) for i, (c, _, low, high) in enumerate(temps)})
            rows.append(row)
        add(table, rows)
    add("Livraisons", [{"Le": int((now - datetime.timedelta(days=1)).timestamp()), "Restaurant": 1, "Fait_par": "Camille R.", "Fournisseur": "Marée de l'Ouest",
                        "Famille": "Frais", "Temperature": 3.0, "Emballage": True, "Dates": True, "Decision": "Acceptée"}])
    add("Incidents", [{"Le": int((now - datetime.timedelta(days=1)).timestamp()), "Restaurant": 2, "Fait_par": "Sami B.", "Type": "Matériel", "Gravite": "Moyenne",
                       "Description": "Joint de la chambre froide abîmé", "Suivi": "En cours"}])


FORMS = [(t, title) for t, title, _, _ in SHIFTS] + [("Livraisons", "Réception d'une livraison"), ("Incidents", "Signaler un incident")]


def records(doc, table):
    return call("GET", f"/api/docs/{doc}/tables/{table}/records")["records"]


def forms(doc):
    """A form page per list, published for the people of the site."""
    refs = {r["fields"]["tableId"]: r["id"] for r in records(doc, "_grist_Tables")}
    for table, title in FORMS:
        made = call("POST", f"/api/docs/{doc}/apply", [["CreateViewSection", refs[table], 0, "form", None, None]])["retValues"][0]
        # A new form holds nine columns at most: it is given every one that a person fills in.
        columns = {r["id"]: r["fields"] for r in records(doc, "_grist_Tables_column") if r["fields"]["parentId"] == refs[table]}
        fields = {r["fields"]["colRef"]: r["id"] for r in records(doc, "_grist_Views_section_field") if r["fields"]["parentId"] == made["sectionRef"]}
        wanted = [ref for ref, c in sorted(columns.items(), key=lambda x: x[1]["parentPos"])
                  if not (c["isFormula"] and c["formula"]) and c["colId"] not in ("manualSort", "id", "Le", "Suivi", "Action")
                  and not c["colId"].startswith("gristHelper")]
        hidden = [field for ref, field in fields.items() if ref not in wanted]
        extra = [["AddRecord", "_grist_Views_section_field", None, {"parentId": made["sectionRef"], "colRef": ref}] for ref in wanted if ref not in fields]
        if extra:
            call("POST", f"/api/docs/{doc}/apply", extra)
        # What the list is for must be filled in: who, where, and the temperatures (an empty one reads as 0).
        must = {ref for ref in wanted if columns[ref]["colId"] in ("Restaurant", "Fait_par", "Type", "Description", "Fournisseur", "Decision")
                or columns[ref]["colId"].startswith("Temp")}
        required = [["UpdateRecord", "_grist_Views_section_field", r["id"], {"widgetOptions": json.dumps({"formRequired": True})}]
                    for r in records(doc, "_grist_Views_section_field") if r["fields"]["parentId"] == made["sectionRef"] and r["fields"]["colRef"] in must]
        if required:
            call("POST", f"/api/docs/{doc}/apply", required)
        link = f"konbi-{table.lower()}"
        actions = [["UpdateRecord", "_grist_Views", made["viewRef"], {"name": f"Formulaire : {title}"}],
                   ["UpdateRecord", "_grist_Views_section", made["sectionRef"], {"title": title, "shareOptions": json.dumps({"form": True, "publish": True})}],
                   ["AddRecord", "_grist_Shares", None, {"linkId": link, "options": json.dumps({"publish": True})}]]
        if hidden:
            actions.insert(0, ["BulkRemoveRecord", "_grist_Views_section_field", hidden])
        share = call("POST", f"/api/docs/{doc}/apply", actions)["retValues"][-1]
        page = [r["id"] for r in records(doc, "_grist_Pages") if r["fields"]["viewRef"] == made["viewRef"]]
        call("POST", f"/api/docs/{doc}/apply", [["UpdateRecord", "_grist_Pages", page[0], {"shareRef": share}]])


def columns_of(doc):
    tables_by_ref = {r["id"]: r["fields"]["tableId"] for r in records(doc, "_grist_Tables")}
    return {(tables_by_ref.get(r["fields"]["parentId"]), r["fields"]["colId"]): r["id"] for r in records(doc, "_grist_Tables_column")}


def names_for_references(doc):
    """A reference to a restaurant shows its name, in the tables and in the forms."""
    columns = columns_of(doc)
    for (table, column), ref in columns.items():
        if column == "Restaurant":
            call("POST", f"/api/docs/{doc}/apply", [["UpdateRecord", "_grist_Tables_column", ref, {"visibleCol": columns[("Restaurants", "Nom")]}],
                                                    ["SetDisplayFormula", table, None, ref, "$Restaurant.Nom"]])


# Rows of these tables belong to a restaurant.
BY_RESTAURANT = [t for t, _, _, _ in SHIFTS] + ["Livraisons", "Incidents"]


def rules(doc):
    """Owners and head office see everything; a restaurant's people see and add their own rows only.
    Who is who: the Equipe table, by the address of the account."""
    def add(table, values):
        return call("POST", f"/api/docs/{doc}/apply", [["AddRecord", table, None, values]])["retValues"][0]

    def resource(table):
        return add("_grist_ACLResources", {"tableId": table, "colIds": "*"})

    def rule(ref, formula, permissions, position):
        add("_grist_ACLRules", {"resource": ref, "aclFormula": formula, "permissionsText": permissions, "rulePos": position})

    everything = resource("*")
    add("_grist_ACLRules", {"resource": everything, "rulePos": 1,
                            "userAttributes": json.dumps({"name": "Fiche", "tableId": "Equipe", "charId": "Email", "lookupColId": "Courriel"})})
    boss = 'user.Access == OWNER or user.Fiche.Role == "Siège"'
    for table in BY_RESTAURANT:
        ref = resource(table)
        rule(ref, boss, "all", 10)
        rule(ref, "rec.Restaurant == user.Fiche.Restaurant", "+RC-UD", 11)
        rule(ref, "", "none", 12)
    for table, own in (("Restaurants", "rec.id == user.Fiche.Restaurant"), ("Equipe", "rec.Restaurant == user.Fiche.Restaurant")):
        ref = resource(table)
        rule(ref, boss, "all", 20)
        rule(ref, own, "+R-CUD", 21)
        rule(ref, "", "none", 22)
    # Only an owner changes the tables, the formulas and these rules.
    # (Grist keeps this one among the rules for the whole document.)
    rule(everything, "user.Access != OWNER", "-S", 30)


def links(doc):
    """The forms' addresses, in a table to copy them from."""
    import sqlite3
    home = sqlite3.connect("file:/persist/home.sqlite3?mode=ro", uri=True)
    keys = dict(home.execute("select link_id, key from shares where doc_id = ?", (doc,)))
    home.close()
    public = os.environ.get("APP_HOME_URL", BASE).rstrip("/")
    sections = {r["fields"]["title"]: r["id"] for r in records(doc, "_grist_Views_section") if r["fields"]["parentKey"] == "form"}
    rows = [{"fields": {"Liste": title, "Lien": f"{public}/forms/{keys['konbi-' + table.lower()]}/{sections[title]}"}}
            for table, title in FORMS if "konbi-" + table.lower() in keys]
    call("POST", f"/api/docs/{doc}/apply", [["AddTable", "Formulaires", [col("Liste", "Liste"), col("Lien", "Lien à donner à l'équipe", widget="HyperLink")]]])
    call("POST", f"/api/docs/{doc}/tables/Formulaires/records", {"records": rows})


def document(space, name, filled):
    if any(d["name"] == name for d in space.get("docs", [])):
        print(f"{name}: already there")
        return
    doc = call("POST", f"/api/workspaces/{space['id']}/docs", {"name": name})
    # The day of a list is the restaurant's, not UTC's.
    call("POST", f"/api/docs/{doc}/apply", [["UpdateRecord", "_grist_DocInfo", 1, {"timezone": "Europe/Paris"}]])
    call("POST", f"/api/docs/{doc}/apply", tables() + [["RemoveTable", "Table1"]])
    if filled:
        samples(doc)
    names_for_references(doc)
    forms(doc)
    links(doc)
    rules(doc)
    print(f"{name}: made ({doc})")


MARK = "/persist/konbi-templates.done"


def main():
    # Once only: a template renamed or deleted since is not made again.
    if os.path.exists(MARK):
        return
    org = os.environ.get("GRIST_SINGLE_ORG", "konbi")
    spaces = call("GET", f"/api/orgs/{org}/workspaces")
    if not any(s["name"] == SPACE for s in spaces):
        call("POST", f"/api/orgs/{org}/workspaces", {"name": SPACE})
        spaces = call("GET", f"/api/orgs/{org}/workspaces")
    space = next(s for s in spaces if s["name"] == SPACE)
    document(space, "Restaurant — modèle vierge", False)
    document(space, "Restaurant — exemple (données inventées)", True)
    if os.path.isdir(os.path.dirname(MARK)):
        open(MARK, "w").close()


if __name__ == "__main__":
    try:
        main()
    except urllib.error.HTTPError as e:
        sys.exit(f"grist: {e.code} on {e.url}: {e.read()[:600]!r}")
