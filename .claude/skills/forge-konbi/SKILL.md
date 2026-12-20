---
name: forge-konbi
description: "Comment travailler sur la forge de konbi (forge.konbi.cc) : créer ou découper des tickets, ouvrir une pull request, suivre la CI, fermer un ticket. À utiliser dès qu'il est question d'un ticket, d'une pull request ou d'une nouvelle fonctionnalité de konbi."
---

# Travailler sur la forge de konbi

## Où
- **Ticket et pull request dans le dépôt qui change**, jamais dans un autre. Un travail qui touche deux
  dépôts a un ticket et une PR dans chacun, liés entre eux.

  | Ce qui change | Dépôt |
  |---|---|
  | la pile et son installation | `konbi/infra` |
  | la webmail et ses plugins | `konbi/konbi` |
  | docs.konbi.cc (aide, installation) | `konbi/docs` |
  | konbi.cc (accueil, bêta) | `konbi/site` |
  | la supervision | `konbi/monitoring` |
  | les outils de maquettes | `konbi/konbi-design` |
  | notre installation (serveurs, Hermes, scripts, plan) | `konbi/maison` |
- Les plugins sont dans `konbi/konbi`, un dossier chacun (`plugins/bulwark-*`).

## Tickets
- Un ticket = une chose visible = une pull request, essayable en 2 minutes.
- Champs : **Goal** (ce qu'on pourra faire), **Tasks**, **Done when** (une vérification que n'importe qui peut faire).
- Gros sujet : **un ticket central** et des tickets enfants. Dans la liste du central, mettre **le nom et le numéro**
  (`- [ ] Drive : fusionner des PDF (#51)`), jamais le numéro seul. Ajouter aussi les enfants comme dépendances.
- Chercher d'abord un ticket existant et ce que l'app fait déjà : pas de doublon.
- **Assigné** : la personne (ou `claude`) qui doit agir. Claude s'assigne les tickets qu'il crée, **après** avoir
  posé leurs dépendances : la boucle prend tout ticket assigné à `claude` qui n'attend rien.
- **Épingler** le ticket en cours, avec l'étiquette, et le désépingler en même temps qu'on la retire.
- **Chronomètre** de Forgejo : le lancer quand on commence un ticket, l'arrêter quand on s'arrête. Le temps
  passé reste inscrit sur le ticket.
- **Étiquette `en cours`** : la poser sur le ticket dès qu'on commence à travailler dessus, la retirer dès qu'on
  s'arrête (fini, bloqué, ou en attente d'une réponse). Elle montre sur quoi on travaille en ce moment.
- En s'arrêtant, poser **`à essayer`** (installé) ou **`question`** (bloqué, attend une réponse) ; les retirer
  quand on reprend le ticket.
- **`prioritaire`** : posée par le responsable du projet ; la boucle prend ces tickets avant les autres.
- Créer des tickets quand on le demande, pas de sa propre initiative.

## Du ticket à la mise en ligne
1. Une branche par ticket, à partir de `origin/main`. Son nom porte le numéro du ticket :
   `feat/87-menu-image`.
2. Tests et paquet du plugin touché.
3. Pull request : quoi et pourquoi, `Refs konbi/infra#12`, ce qui a été essayé **et ce qui ne l'a pas été**.
4. Attendre la CI et dire son résultat tel quel.
5. **La fusion dans `main` revient au responsable du projet.** Claude ne fusionne pas et ne pousse pas sur `main`.
6. Le ticket se ferme quand c'est installé et essayé, pas à la fusion (donc `Refs`, pas `Closes`).
7. Cocher la case dans le ticket central.

## Documentation : dans le même changement
Un changement n'est fini que lorsque sa documentation est à jour. Avant d'ouvrir la pull request,
passer chaque ligne ; ce qui ne change pas est dit « sans objet » dans la PR.

| Si on change | Mettre à jour |
|---|---|
| le comportement d'une app ou d'un plugin | son `SPEC.md`, `README.md`, `CHANGELOG.md` |
| la pile (services, adresses, ports, réglages, secours) | `stack/README.md`, `.env.example`, `scripts/test.sh` |
| ce que voit une personne ou un administrateur | l'aide et le guide (dossier Drive « Documentation », dépôt `konbi/docs`) |
| une décision | le ticket ou la PR du dépôt concerné |
| l'état d'un ticket | le ticket et le ticket central |

## Publier un plugin
Après la fusion et l'essai : envoyer le zip sur la forge (paquet générique) et mettre sa version et son SHA-256
dans `stack/release.lock` (`konbi/infra`), par une pull request. Sans cela, une installation depuis la forge
prend encore l'ancienne version.

## Produit
- Les outils vont **là où sont les fichiers** (Drive, Photos), pas dans le mail.
- Pas de nouvelle app dans le menu sans accord ; jamais épinglée dans la barre par défaut.
- Avant d'ajouter un outil, regarder ce que konbi fait déjà : pas de doublon.
- Si un nouveau moteur en remplace un ancien, **retirer l'ancien dans la même pull request**.

## API
`https://forge.konbi.cc/api/v1/repos/konbi/<dépôt>/...` (`issues`, `issues/N/comments`, `issues/N/dependencies`,
`pulls`, `commits/SHA/status`), avec le jeton du compte `claude`, gardé hors du dépôt.
Ne jamais l'écrire dans un fichier suivi, un ticket ou une sortie de commande.
