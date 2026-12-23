# Import des alertes mail dans les Repérages

Script [Google Apps Script](https://script.google.com) qui lit les mails d'alerte
(Free-Work, offres d'emploi LinkedIn, résumé Migbirds, sites carrière Teamtailor) dans Gmail, une fois par jour (réglable), et envoie leurs offres à
Job Search.
Chaque offre devient un repérage avec sa synthèse (contrat, durée, TJM, lieu) ; une offre déjà
reçue n'est pas dupliquée. Fonctionnement côté API : [docs/reperages.md](../../docs/reperages.md).

Le script tourne chez Google : il doit joindre le site **déployé**
(`https://jobs.arnaudpourbaix.fr`), pas `localhost`.

## Installation

1. Job Search (en production) → **Paramètres → Extension navigateur** : créer un jeton
   « Gmail ».
2. [script.google.com](https://script.google.com) → **Nouveau projet**, le nommer
   « Job Search – alertes ». Remplacer le contenu de `Code.gs` par celui de ce dossier.
3. **Paramètres du projet** (roue dentée) → **Propriétés du script** → ajouter :
   - `API_URL` : `https://jobs.arnaudpourbaix.fr`
   - `TOKEN` : le jeton `sjx_…`
   - `KEEP_MAILS` (facultatif) : `true` pour garder les mails dans la boîte de réception.
   - `IMPORT_EVERY` (facultatif) : heures entre deux imports, `1`, `2`, `4`, `6`, `8`, `12`
     ou `24` (par défaut `24` : une fois par jour).
   - `IMPORT_AT` (facultatif) : heure de l'import quotidien, de `0` à `23` (par défaut `8`).
4. Dans l'éditeur, choisir la fonction **`importAlerts`** → **Exécuter**. Google demande
   l'autorisation de lire Gmail et d'appeler un service externe : accepter (« Paramètres
   avancés → Accéder au projet » si l'application n'est pas validée : c'est ton propre script).
   Le journal affiche le nombre d'offres envoyées.
5. Choisir la fonction **`install`** → **Exécuter** : l'import se fait ensuite une fois par
   jour, vers 8 h (Google le lance dans l'heure qui suit). Après une mise à jour du script,
   ou un changement de `IMPORT_EVERY` ou `IMPORT_AT`, relancer `install`. Les pages des offres LinkedIn ne sont
   pas lues par le script mais depuis ton poste (`npm run pages:prod`, voir
   [docs/reperages.md](../../docs/reperages.md)).

Un mail dont les offres ont été enregistrées est **mis à la corbeille** (Gmail l'y garde
30 jours), sauf si `KEEP_MAILS` vaut `true`. Un mail sans offre lisible (newsletter du même
expéditeur) ou refusé par l'API reste dans la boîte.

`reset` fait tout réimporter (mails des 7 derniers jours encore dans la boîte, pas ceux de la corbeille) au passage suivant ; sans risque,
les offres déjà reçues sont reconnues.

## Ajouter une plateforme

1. Côté API : un lecteur dans `apps/api/src/captures/email-alerts.ts` (liste `PARSERS`), testé
   avec un vrai mail dans `fixtures/`.
2. Ici : ajouter l'expéditeur à `QUERY`, ex. `from:(jobs@free-work.com OR jobalerts-noreply@linkedin.com)`.
