// The ready-made lists (a restaurant's, to start from). `about` holds more words a search finds it by.
const check = (label) => ({ type: "check", label });
const cold = [{ type: "temp", label: "Frigo", min: 0, max: 4 }, { type: "temp", label: "Congélateur", min: -40, max: -18 }];
const t = (id, name, kind, due, about, items) => ({ id, name, kind, due, about, items });

module.exports = [
  t("ouverture", "Ouverture", "checklist", "10:00", "ouvrir le restaurant le matin, allumer, mise en place",
    [check("Lumières et ventilation allumées"), check("Lavage des mains"), check("Plans de travail désinfectés"), check("Dates des produits vérifiées"), check("Fond de caisse compté"), ...cold]),
  t("midi", "Service du midi", "checklist", "15:00", "contrôles pendant le service du déjeuner",
    [check("Salle prête"), check("Toilettes propres"), check("Stock de la ligne complété"), { type: "temp", label: "Plat chaud au service", min: 63, max: 100 }, ...cold]),
  t("soir", "Service du soir", "checklist", "21:00", "contrôles pendant le service du dîner",
    [check("Salle prête"), check("Toilettes propres"), check("Stock de la ligne complété"), { type: "temp", label: "Plat chaud au service", min: 63, max: 100 }, ...cold]),
  t("fermeture", "Fermeture", "checklist", "23:30", "fermer le restaurant le soir, ranger, éteindre",
    [check("Caisse comptée"), check("Plans de travail nettoyés"), check("Salle rangée"), check("Dates des produits vérifiées"), check("Poubelles sorties"), ...cold]),
  t("friteuse", "Entretien de la friteuse", "checklist", "23:00", "nettoyer la friteuse, changer l'huile, filtre, cuve",
    [check("Appareil éteint et huile refroidie"), check("Huile filtrée ou changée"), check("Filtre nettoyé"), check("Cuve et paniers dégraissés"), check("Parois et sol autour nettoyés"), { type: "number", label: "Litres d'huile ajoutés", min: 0, max: 100 }]),
  t("cuisine", "Nettoyage de la cuisine", "checklist", "23:00", "nettoyer la cuisine, sols, hottes, plonge, hygiène",
    [check("Sols lavés"), check("Plans de travail désinfectés"), check("Hotte et filtres essuyés"), check("Plonge détartrée"), check("Siphons nettoyés"), check("Joints des frigos essuyés"), check("Planches et couteaux désinfectés"), check("Poubelles lavées")]),
  t("nuisibles", "Contrôle des nuisibles", "checklist", "11:00", "rongeurs, insectes, pièges, traces dans la réserve",
    [check("Pièges en place"), check("Aucune trace de rongeur"), check("Aucun insecte"), check("Réserve fermée et rangée")]),
  t("securite", "Sécurité", "checklist", "10:00", "extincteurs, issues de secours, gaz, électricité, incendie",
    [check("Issues de secours dégagées"), check("Extincteurs en place"), check("Robinet de gaz vérifié"), check("Trousse de secours complète")]),
  t("livraison", "Livraison", "report", "", "réception d'une commande, fournisseur, marchandise",
    [{ type: "text", label: "Fournisseur", required: true }, check("Commande complète"), check("Emballages intacts"), check("Dates correctes"), { type: "temp", label: "Température à l'arrivée", min: -40, max: 4 }]),
  { ...t("incident", "Panne ou incident", "report", "", "panne, casse, problème client, accident à signaler",
    [{ type: "text", label: "Ce qui s'est passé", required: true }, { type: "text", label: "Ce qui a déjà été fait" }]), track: true },
];
