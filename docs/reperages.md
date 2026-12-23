# Repérages

Les **repérages** sont des posts LinkedIn (missions publiées par des recruteurs, des ESN…)
envoyés par l'extension Chrome de `apps/extension`, et les offres des mails d'alerte
Free-Work. Ils attendent dans la page **Repérages**
qu'on en fasse une piste ou qu'on les écarte.

## D'où viennent-ils

L'extension lit les posts **au moment où ils s'affichent** dans LinkedIn : fil d'actualité,
recherche de posts, page d'un profil. Elle n'envoie aucune requête à LinkedIn et ne fait
défiler aucune page : rien ne la distingue d'une lecture normale.

Un post est **repéré** quand son texte contient un signal de mission (« mission », « freelance »,
« TJM »…) **et** une techno ou un poste recherché (« Angular », « tech lead »…). Les deux listes
et la règle (les deux, ou un seul mot suffit) se règlent dans les options de l'extension. La
comparaison ignore la casse et les accents, et porte sur des mots entiers : « TJM » ne trouve
pas « TJMs », « Angular » ne trouve pas « AngularJS ».

Un post repéré est encadré en bleu dans LinkedIn, avec les mots trouvés, et envoyé d'office
(option « Envoyer d'office ») : c'est le mode « je fais défiler, je trie après ». Chaque post,
repéré ou non, reçoit un bouton **« Ajouter aux repérages »** : le post est envoyé tout de suite,
marqué d'une étoile, et sa piste est créée (voir plus bas).

Un même post n'est enregistré qu'une fois. Revu plus tard, il est mis à jour (texte, date
« vu le ») ; un post écarté reste écarté, sauf s'il est ajouté avec le bouton.

## Alertes mail (Free-Work, LinkedIn, Migbirds, Teamtailor)

Les mails d'alerte de Free-Work sont lus dans Gmail, une fois par jour (réglable), par un script Google
Apps Script (installation : [tools/gmail-alerts](../tools/gmail-alerts/README.md)). Chaque offre
du mail devient un repérage : intitulé, contrat, durée, TJM et lieu viennent tels quels du mail,
et les alertes qui l'ont trouvée (« Angular », « NestJS ») servent de mots-clés. Une offre
signalée par deux alertes, ou reçue deux fois, n'est enregistrée qu'une fois. Une fois ses
offres enregistrées, le mail est mis à la corbeille de Gmail (réglable dans le script).

Le mail ne donne ni la société ni la description : pour chaque **nouvelle** offre, l'API ouvre
sa page publique sur Free-Work. La société vient du titre de la page (« YGL consulting — Offre
d'emploi … | Free-work ») ; télétravail, démarrage, compétences et description viennent du
texte de l'offre. Les infos du mail (contrat, TJM, durée, lieu) restent prioritaires. Une offre
expirée, ou une page illisible, garde les seules infos du mail ; la page est relue à la demande
(**Analyser**, **Créer la piste**) tant que la société manque.

### Migbirds et sites carrière Teamtailor

Le **résumé hebdomadaire Migbirds** (« De nouvelles missions correspondant à votre profil ») donne
pour chaque mission son intitulé et son affinité avec le profil (« 92 % », gardée dans le texte du
repérage). Le lien de la mission n'est que dans le lien « Partager à un ami » du texte brut ; la
société n'est presque jamais nommée (« Une entreprise cliente de Migbirds »).

Les mails des **sites carrière Teamtailor** (« Tiime : 2 nouveaux postes correspondent à votre
profil », expéditeur `…@<société>.teamtailor-mail.com`) donnent l'intitulé (sans « H/F ») et le
lien de chaque poste ; la société qui recrute est le nom de l'expéditeur, le lieu et le mode de
travail (« Fonctions transverses · Paris · Hybride ») viennent du HTML.

Ni l'un ni l'autre n'a de page lue ensuite : la synthèse vient du mail et des règles
(**Analyser** pour la compléter).

### Offres d'emploi LinkedIn

Les mails d'offres d'emploi de LinkedIn (alertes emploi, « offres similaires ») sont lus de la
même façon : intitulé (sans « H/F »), société qui recrute, lieu et mode de travail (« Hybride »,
« Sur site » → 0 jour de télétravail, « À distance » → 5). Les badges que LinkedIn ajoute
sous une offre (« Cette entreprise recrute activement », « Candidature simplifiée »…) sont
ignorés pour la synthèse mais gardés dans le texte du repérage.

Le mail ne donne ni description ni nombre de candidats : l'API lit ensuite la **page publique
de l'offre** (sans connexion), **une page toutes les 2 à 6 minutes**, au hasard, toutes
offres confondues, pour que le trafic reste celui d'une personne qui consulte des offres :
pas à la seconde près, avec les en-têtes de Chrome, et pas la nuit (lecture de 8 h à 23 h,
heure de Paris). Pendant l'attente, l'offre est
dans l'onglet **En attente** (badge « Lecture de l'offre… ») ; une fois lue, elle passe à trier.

Une offre déjà écartée avec les infos du mail (trajet, mot exclu, pas de télétravail), ou
écartée à la main, n'est **pas lue** : autant de lectures en moins pour LinkedIn. Remise à
trier, elle passe dans **En attente** et sa page est lue.

La page complète la synthèse : intitulé exact, société, lieu,
contrat, technos, télétravail cité dans la description, la **fourchette de salaires** que
LinkedIn affiche (« 60 000,00 €/an - 65 000,00 €/an » → 60–65 k€/an ; un montant par mois
compte 12 mois, un montant par jour est un TJM), qui prime sur celle du mail, et le **nombre
de candidats** (« 68 candidats », « Plus de 100 candidats »), affiché dans la synthèse ; la
description s'ajoute au texte du post. Une offre reçue à nouveau par mail est relue, pour mettre à jour ce nombre.

- Les pages sont lues **depuis ton poste**, pendant qu'il tourne :

  ```
  npm run pages:prod
  ```

  (à la racine du dépôt, ou dans `apps/api`)

  La commande lit une page toutes les 2 à 6 minutes et écrit dans la base de production ; elle ne lance ni
  serveur web ni les autres tâches programmées. LinkedIn refuse par intermittence les adresses
  des serveurs (Vercel, Google Apps Script : code 429), pas une connexion personnelle. Les
  offres restent en attente tant qu'elle ne tourne pas, sans rien perdre. (`npm run pages` fait
  de même sur la base de dev ; l'API lancée en local lit aussi les pages, pas sur Vercel.)
- L'API garde ce rythme quel que soit le lecteur ; un appel trop tôt ne
  fait rien. Elle sait aussi recevoir une page téléchargée ailleurs (`pages/claim` puis
  `pages/:id`, fonction `readJobPages` du script Gmail, sans déclencheur).
- Si LinkedIn refuse (code 429, page de connexion…), toute lecture est suspendue 30 min, puis
  1 h ; au troisième refus de suite, toutes les offres en attente passent à trier avec les infos
  du mail (« Page de l'offre non lue »). Une offre disparue y passe tout de suite.

Pour une offre d'emploi, la société est l'**employeur** (entreprise de la piste), pas un
intermédiaire : **Créer la piste** fonctionne donc directement.

## Synthèse

À sa réception, chaque post est analysé pour en tirer : **intitulé**, **type de contrat**,
**lieu**, **TJM** ou **salaire** (CDI, CDD), **télétravail** (en jours par semaine quand le post le chiffre), **durée**,
**démarrage**, **technos**, **société** qui publie l'offre (l'intermédiaire), **client** s'il est
nommé, et **contact** (l'auteur, ses email et téléphone s'ils sont cités).

L'analyse se fait d'abord par des **règles** : lignes étiquetées (« 📍 Lieu : Lille »,
« TJM : 600-700 € »), formulations courantes (« 2 jours de télétravail par semaine »), technos
connues et tags déjà utilisés dans tes pistes. Elle est gratuite et instantanée.

Quand l'intitulé, le lieu, le TJM ou la société manquent, **Claude** complète l'analyse (si
`ANTHROPIC_API_KEY` est renseignée dans `apps/api/.env`) : d'office pour un post ajouté avec
le bouton, à la demande (bouton **Analyser**) pour les autres. Ses valeurs sont contrôlées
(TJM entre 150 et 3 000 €, télétravail de 0 à 5 jours…) et ne remplacent celles des règles
que s'il a trouvé quelque chose.

Les technos s'affichent sur deux lignes :

- **Exigé** (pastilles pleines) : les technos de l'intitulé et celles que le texte demande.
- **Optionnel** (pastilles en contour) : celles que le texte cite seulement comme un plus ou
  en exemple (« Python is a plus », « e.g. React »), selon la même règle que les
  [mots exclus](#mots-exclus).

Une techno de tes mots exclus est en **rouge**. Une techno nommée autrement par Claude, et
introuvable telle quelle dans le texte, est classée exigée.

Le **client**, quand l'offre le nomme, est mis en avant sous l'intitulé (pastille violette).
À côté, après « Déjà chez ce client », apparaissent les **pistes d'autres offres** chez ce
client (avec leur étape, un clic les ouvre) et le nombre d'**autres repérages** à trier chez
lui (leurs intitulés au survol). La piste créée depuis le repérage lui-même n'y figure pas :
elle est rattachée au repérage directement.

Deux offres ont le même client quand elles ont le même **identifiant LinkedIn** de société
(`theodo` dans `linkedin.com/company/theodo`), quel que soit le nom écrit. Cet identifiant
est lu sur la page de l'offre LinkedIn, et reporté sur l'entreprise quand la piste est créée.
Sans identifiant d'un côté (post du fil, page pas encore lue, piste créée avant), c'est le
**nom** qui compte, sans tenir compte de la casse : « Crédit Agricole » et « crédit
agricole » sont le même client, mais pas « Crédit Agricole CIB ».

## Tri par temps de trajet

Dans **Paramètres → Itinéraires et tri des repérages**, le **trajet maximum** (en minutes) écarte d'office les offres
trop loin. Pour chaque lieu d'offre, l'API calcule le temps de trajet en **transports en
commun** depuis l'**adresse de départ**, un matin de semaine à 8 h 15 (API Google Routes, le
même calcul que le lien d'itinéraire de Google Maps). Chaque couple adresse de départ / lieu
n'est calculé qu'une fois, puis gardé en base. L'adresse de départ peut recevoir un **nom**
(« Domicile »), affiché à sa place dans les infobulles des trajets.

- Le temps de trajet s'affiche dans la synthèse du repérage (🚆 « 1 h 10 »), et dans les
  **pistes** : liste, pipeline et fiche (à côté du lien d'itinéraire). Pour une piste, la
  destination est l'**adresse de l'entreprise** si elle est saisie (fiche Entreprises), sinon
  le lieu de l'annonce.
- Le trajet s'affiche en pastille : **verte** jusqu'à 15 min, **jaune** de 16 à 30 min, **rouge** au-delà.
- Il est calculé pour tous les repérages, même en piste ou écartés à la main (ceux-là ne
  sont pas triés). Un repérage reçu sans adresse de départ, sans clé ou pendant une panne de
  l'API Google reçoit son trajet au prochain affichage de la page Repérages.
- Au-delà du maximum, le repérage passe dans **Écartés**, avec sa raison (« Trajet de 2 h 00
  (maximum 1 h 00) ») ; **Remettre à trier** le reprend comme d'habitude.
- Jamais écartés : les offres **full remote** (5 jours de télétravail), les posts **ajoutés
  avec le bouton** de l'extension, et les offres sans lieu ou au lieu trop vague (« France »,
  « Île-de-France », « Remote »…) ou sans itinéraire trouvé.
- Une offre ne donne jamais l'adresse exacte de l'entreprise : un lieu dans la **ville de
  départ** (« Paris », « Paris 8e », « 75013 Paris », « Ville de Paris », « Paris et
  périphérie » depuis une adresse à Paris) n'a donc pas de trajet. Google le placerait au
  centre de la ville, à quelques minutes, sans rapport avec le vrai lieu. L'offre n'est pas
  écartée. La ville de départ est ce qui suit la dernière virgule de l'adresse
  (« 12 rue de Lyon, 75012 Paris » → Paris). Une autre ville (« Paris La Défense »,
  « Nanterre ») ou une adresse avec rue est calculée.
- Pour une piste, l'adresse saisie de l'entreprise est exacte : le trajet est calculé même
  dans la ville de départ.
- Le tri se fait à l'arrivée du repérage, après **Analyser** (le lieu a pu changer), et sur
  tous les repérages sans piste quand l'adresse ou le maximum changent : un repérage écarté
  d'office revient à trier s'il ne dépasse plus. Un repérage écarté **à la main** n'est
  jamais repris.

Le calcul demande une clé d'API Google Maps avec l'API **Routes** activée
(`GOOGLE_MAPS_API_KEY` dans `apps/api/.env`, et sur Vercel). Sans clé, rien n'est trié et les
paramètres le signalent.

## Âge maximum

Dans **Paramètres → Itinéraires et tri des repérages**, l'**âge maximum** (en jours, 30 par
défaut) écarte d'office les repérages à trier reçus il y a plus longtemps : passé un mois,
une offre n'a plus d'intérêt.

- L'âge part de la **première réception** du repérage. Une offre revue plus tard (fil LinkedIn,
  nouvel email d'alerte) garde sa date de réception : elle vieillit quand même.
- Le repérage passe dans **Écartés** avec la raison « Reçu il y a plus de 30 jours ».
  **Remettre à trier** le reprend, mais il est de nouveau écarté au prochain affichage tant
  qu'il dépasse l'âge maximum. Pour le garder, il faut en faire une piste ou augmenter l'âge.
- Jamais écartés : les posts **ajoutés avec le bouton** de l'extension, et les repérages en
  piste.
- Le tri se fait à chaque affichage de la page Repérages et de la pastille du menu, et sur tous les
  repérages sans piste quand l'âge change (l'augmenter ou le vider remet à trier ceux qu'il
  écartait).
- Champ vide : aucun tri par âge.

## Offres sans télétravail

Dans **Paramètres → Itinéraires et tri des repérages**, **Écarter les offres sans télétravail**
écarte d'office les offres qui excluent le télétravail : 0 jour par semaine dans la synthèse
(« 100 % présentiel », « sur site », « pas de télétravail », « sans télétravail », ou Claude
l'a lu dans le post).

- Le repérage passe dans **Écartés** avec la raison « Pas de télétravail » ; **Remettre à
  trier** le reprend.
- Gardées : les offres où le télétravail n'est **pas précisé**, et les posts **ajoutés avec le
  bouton** de l'extension.
- Comme pour le trajet, le tri se fait à l'arrivée, après **Analyser**, et sur tous les
  repérages sans piste quand le réglage change (le couper remet à trier les offres écartées
  d'office pour cette raison).

## Mots exclus

Dans **Paramètres → Itinéraires et tri des repérages**, **Mots exclus** écarte d'office les
offres qui **exigent** l'un des mots ou expressions de la liste (« React », « PHP »,
« alternance »…) : dans l'**intitulé**, la **société** (intermédiaire, client) ou le **texte**.

- Dans le texte, une mention **optionnelle** ne compte pas : la phrase qui contient « un
  plus », « apprécié », « souhaité », « idéalement », « nice to have », « bonus », « is a
  plus »… est ignorée. Un titre de ce genre (« Nice to have : », « Bonus ») fait ignorer les
  lignes qui suivent, jusqu'à une ligne vide ou le titre d'une autre section (« Must have »,
  « Profil », « Avantages »…).
- Une techno citée **en exemple** parmi d'autres ne compte pas non plus : « e.g. », « par
  exemple », « such as », « ou équivalent », « willingness to learn »…
  - « Must have : Node.js, React, MongoDB » → écartée.
  - « C'est un plus si tu la maîtrises déjà : Node JS / React / JS » → gardée.
  - « modern web technologies (e.g., TypeScript, Angular, React) » → gardée.
- C'est une heuristique : une tournure non prévue peut écarter une offre à tort.
  **Remettre à trier** la reprend.
- Comme pour les mots-clés de l'extension, la comparaison ignore la casse et les accents et
  porte sur des mots entiers : « React » trouve « React.js », pas « ReactJS ».
- Une expression (« Chef de projet », « Project Manager ») s'exclut comme un mot.
- **Sauf** liste les exceptions : une expression qui ne compte pas comme mention d'un mot
  exclu. Avec « Chef de projet » exclu et « Chef de projet technique » en exception, l'offre
  « Chef de projet technique Java » est gardée, « Chef de projet MOA » est écartée. Une offre
  qui cite aussi « Chef de projet » ailleurs (« en lien avec le chef de projet métier ») reste
  écartée.
- Le repérage passe dans **Écartés** avec la raison « Mot exclu : « React » » ; **Remettre à
  trier** le reprend. Jamais écartés : les posts **ajoutés avec le bouton** de l'extension.
- Le tri se fait à l'arrivée, après **Analyser** ou la lecture de la page de l'offre, et sur
  tous les repérages sans piste quand la liste change (retirer un mot remet à trier les offres
  qu'il écartait).

## Exclus si seule exigence

Dans **Paramètres → Itinéraires et tri des repérages**, **Exclus si seule exigence** écarte
d'office les offres dont la **seule techno exigée** (ligne « Exigé » de la synthèse) est l'une
de la liste.

- Avec « Java » dans la liste : une offre qui n'exige que Java est écartée ; une offre qui
  exige Java **et** Angular est gardée. Une techno citée comme optionnelle (« Angular is a
  plus ») ne compte pas : Java reste la seule exigence.
- Une offre sans techno identifiée est gardée.
- La comparaison ignore la casse et les accents et porte sur des mots entiers.
- Le repérage passe dans **Écartés** avec la raison « Seule exigence : « Java » » ;
  **Remettre à trier** le reprend. Jamais écartés : les posts **ajoutés avec le bouton** de
  l'extension.
- Le tri se fait à l'arrivée, après **Analyser** ou la lecture de la page de l'offre, et sur
  tous les repérages sans piste quand la liste change.

## Création de la piste

- **Post ajouté avec le bouton de l'extension** : la piste est créée aussitôt. Le bouton
  affiche « ✓ Piste créée ».
- **Post repéré au défilement** : il attend dans Repérages ; **Créer la piste** fait la même
  chose et ouvre la fiche.

La piste reprend l'intitulé, la plateforme, le contrat, le lieu, le télétravail, la durée, le
TJM, les technos (en tags) et le lien ; ses notes gardent le démarrage, le télétravail tel
qu'écrit et le texte du post. L'**intermédiaire** est la société de l'auteur, retrouvée par son
nom ou créée ; le **client**, s'il est nommé, devient l'entreprise. Le **contact** est retrouvé
dans le carnet par son profil LinkedIn ou son email, sinon créé. La piste va dans la campagne
en cours, à la première étape du pipeline.

Sans société identifiable, la piste n'est pas créée (une piste exige une entreprise ou un
intermédiaire) : le post reste dans Repérages, marqué « Piste non créée », et **Créer la
piste** ouvre le formulaire prérempli.

## Page Repérages

| Onglet | Contenu |
| --- | --- |
| **À trier** | Ni écartés ni transformés en piste. Les posts marqués d'une étoile d'abord. Le nombre s'affiche aussi dans le menu. |
| **Ajoutés** | Les posts à trier ajoutés avec le bouton de l'extension (piste non créée). |
| **En piste** | Posts dont une piste a été créée, avec le lien vers la piste. |
| **En attente** | Offres d'emploi LinkedIn dont la page n'est pas encore lue (une toutes les 2 à 6 minutes, de 8 h à 23 h). Elles passent ensuite à trier. |
| **Écartés** | Posts écartés : on peut les remettre à trier ou les supprimer, un par un ou tous d'un coup (**Tout supprimer**). Un post supprimé puis revu (fil LinkedIn, alerte) revient dans « À trier ». |

Chaque repérage affiche sa **fraîcheur**, le temps écoulé depuis sa première réception
(« il y a 5 h », « il y a 3 j » ; date et heure au survol) : verte sous 24 h, bleue sous
7 jours, jaune sous 14 jours, grise au-delà. Au-dessus de la liste :

- un **filtre** de fraîcheur : tous, moins de 24 h, moins de 7 jours, moins de 14 jours ;
- un **tri** : vus récemment (par défaut : ajoutés d'abord, puis par date « vu le »), plus
  frais, moins frais.

Filtre et tri s'appliquent à tous les onglets.

Chaque repérage montre sa synthèse, pas le texte lu (souvent sans sa mise en forme) :
l'intitulé et **Voir l'offre** ouvrent la page d'origine (post LinkedIn, offre Free-Work ou
LinkedIn). Le texte reste utilisé pour la synthèse, les mots exclus et les notes de la piste.

## Jetons d'accès

L'extension s'identifie avec un **jeton d'accès** créé dans **Paramètres → Extension
navigateur**, un par navigateur. Le jeton n'est affiché qu'à sa création (seule son empreinte
est stockée) et peut être révoqué à tout moment.

Un jeton ne permet que d'envoyer des repérages (et de vérifier la connexion) : il ne donne
accès ni aux pistes, ni aux contacts, ni aux paramètres, et ne permet pas de créer d'autres
jetons. Côté API, seules les routes marquées `@TokenAccess()` l'acceptent.
