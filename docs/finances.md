# Finances

Suivi de l'activité de freelance en **EURL à l'IS** (gérant majoritaire) : jours travaillés,
compte rendu d'activité, projection des revenus de l'année, impôt du foyer et surtout position
face au **plafond de ressources CAF**, pour toucher les allocations familiales au taux maximal.

Menu **Finances** : Synthèse mensuelle, Synthèse annuelle, Trésorerie, Budget, Opérations, Plafond CAF,
Calendrier, Missions, Charges et cotisations, Optimisation, Paramètres. Les données sont propres à
chaque utilisateur.

Le menu se replie avec le bouton ☰ (état gardé dans le navigateur). En dessous de 992 px de large
(téléphone, même en paysage), il est fermé par défaut et se referme au choix d'une page.

L'**année** se choisit en haut du menu de gauche et vaut pour toutes les pages des finances. Elle
est gardée dans le navigateur d'une session à l'autre ; ouvrir le calendrier depuis un CRA passe
à l'année de ce CRA.

## Missions

Une mission relie un **client** (une entreprise du carnet) à un **TJM**, une date de début et,
si elle est connue, une date de fin. Le poste et le signataire chez le client sont repris sur le
CRA. Une entreprise cliente d'une mission ne peut pas être supprimée.

La page liste les missions qui couvrent au moins un jour de l'année choisie ; une nouvelle
mission commence par défaut aujourd'hui, ou le 1er janvier pour une autre année.

## Calendrier

Un jour ouvré (ni week-end ni férié) compris dans une mission compte **par défaut** comme une
journée travaillée. On ne saisit donc que les exceptions, d'un **clic par jour** : travaillé
(1) → **congé** (0) → **demi-journée** (½) → travaillé.

Les **week-ends et fériés** ne se travaillent pas : ils ne sont pas cliquables, et l'API refuse
d'y enregistrer une présence (une ancienne saisie sur ces jours est ignorée).

Chaque clic s'affiche tout de suite et s'enregistre dans l'ordre. Revenir à la valeur par
défaut efface la saisie ; un jour saisi à la main est en gras. Un jour hors mission n'est pas
cliquable : prolonger ou ajouter la mission.

En haut de la page, le total de l'année : jours travaillés et **jours de congé**, c'est-à-dire
les jours ouvrés de mission non travaillés (½ pour une demi-journée), fériés exclus.

Fériés, calculés pour chaque année : ceux de métropole (lundi de Pâques et Ascension compris),
hors Alsace-Moselle. Le **lundi de Pentecôte** est un jour ouvré : en freelance, la journée de
solidarité ne s'applique pas. Le client travaille, le jour est travaillé et facturé ; il ne
travaille pas, un clic le passe en congé.

Les jours passés (jusqu'à aujourd'hui) sont **faits**, les suivants **prévus** : la synthèse
compte les deux.

## Compte rendu d'activité (CRA)

Depuis une mission (icône document) : un mois, ses jours ouvrés de mission (et les jours
travaillés hors jours ouvrés), la présence, le total et les blocs de signature datés du dernier
jour du mois. Les jours se modifient dans le calendrier. **Imprimer / PDF** n'imprime que la
feuille (choisir « Enregistrer au format PDF » comme imprimante). Le montant HT est affiché à
l'écran, pas imprimé.

## Synthèse : calcul des revenus

Pour l'année choisie :

| Ligne | Calcul |
|---|---|
| Chiffre d'affaires HT | jours (faits + prévus) × TJM de la mission du jour |
| Marge | CA − charges de la société |
| Rémunération nette | (marge − bénéfice laissé dans l'EURL) ÷ (1 + taux de cotisations) ; en entreprise individuelle, le bénéfice déclaré |
| Cotisations sociales | marge − rémunération nette |
| Dividendes | versés dans l'année (voir [Dividendes](#dividendes)), nets de prélèvements sociaux |
| Revenu du foyer | rémunération nette + dividendes + net à payer avant impôt du conjoint |
| Revenu net imposable | revenu du foyer − abattement de 10 % sur les salaires − versements PER : la ligne « Revenu imposable » de l'avis d'impôt de l'année suivante |
| Impôt sur le revenu | voir ci-dessous |
| Allocations familiales | perçues dans l'année, d'après les ressources de N − 2 (voir [Plafond CAF](#plafond-caf)) |
| Revenu net | revenu du foyer − impôt + allocations familiales |

Les **charges** se saisissent hors TVA récupérable (l'EURL facture la TVA et récupère celle de
ses achats) : HT pour les factures avec TVA (Hiway, expert-comptable, matériel, logiciels),
montant payé pour l'assurance RC Pro, la mutuelle et la prévoyance, qui n'ont pas de TVA.

Le **taux de cotisations** est un paramètre annuel : cotisations du gérant divisées par sa
rémunération nette (46 % dans le simulateur Hiway 2026 : 28 765 € pour 62 532 €). Il se recale
chaque année ; le formulaire le calcule à partir des deux montants, pris :

- dans le [simulateur URSSAF pour dirigeant d'EURL](https://mon-entreprise.urssaf.fr/simulateurs/eurl)
  (gratuit, sans compte), option « Impôt sur les sociétés », avec une rémunération nette proche
  de celle prévue ;
- ou dans les comptes de l'exercice clôturé : rémunération du gérant (compte 644) et ses
  cotisations sociales personnelles (compte 646).

#### Taux estimé

Pour une EURL à l'IS, la page **Charges et cotisations** estime ce taux et l'applique en un clic
(**Appliquer**). Il n'est jamais changé sans toi.

- **Calcul** : le modèle du simulateur de l'URSSAF (paquet `modele-social`), exécuté dans l'API.
  Rien n'est envoyé à l'URSSAF, et Hiway n'est pas nécessaire.
- **Base** : ce que l'EURL peut verser dans l'année, marge moins bénéfice laissé. L'estimation ne
  dépend donc pas du taux déjà saisi.
- **Première année** : la date de création de la société et l'ACRE se saisissent avec le taux
  (Paramètres → Entreprise), une seule fois. Sans date, l'année est comptée en entier.
- **Barèmes** : leur année est affichée. Tant que le modèle n'a pas ceux de l'année, il utilise les
  derniers connus.
- **Mise à jour des barèmes** : Dependabot propose la nouvelle version du modèle le 1er février et
  le 1er août. Les tests comparent quelques cas connus ; la demande est à valider sur GitHub.
- **Limites** : SASU, IR et cotisations sur dividendes non estimés ; l'URSSAF fixe le montant
  définitif avec la régularisation.

### Impôt

> **Année des revenus ≠ année de l'avis d'impôt.** Partout dans l'application, l'année est celle
> des **revenus**. L'impôt sur les revenus 2025 figure sur l'**avis d'impôt 2026** (reçu l'été
> 2026), calculé avec le barème « revenus 2025 ». Comparer la synthèse 2025 à l'avis 2025, c'est
> la comparer aux revenus 2024.

1. Abattement de 10 % sur chaque revenu (rémunération du gérant, revenus du conjoint), borné
   par le minimum et le maximum de l'année.
2. Déduction des versements PER, saisis par déclarant (toi en 6NS, le conjoint en 6NT). Sur
   l'avis d'impôt, c'est le **montant retenu** qui compte, pas le montant déclaré : la déduction
   est plafonnée pour chacun (« plafond épargne retraite » de l'avis), et l'application ne
   recalcule pas ce plafond. Pour l'année en cours, saisir les versements prévus dans cette
   limite.
3. Barème progressif par part, puis **plafonnement du quotient familial** : l'avantage des
   demi-parts au-delà du couple (ou de la personne seule) est limité.
4. **Décote** si l'impôt est faible.
5. **Réductions et crédits d'impôt** saisis dans le foyer (dons, frais de scolarité…), retirés
   sans rendre l'impôt négatif.

L'abattement est arrondi à l'euro, comme sur l'avis.

### Année en entreprise individuelle

Avant l'EURL, le revenu professionnel est un **bénéfice** (BNC ou BIC), sans abattement de 10 %.
Pour une telle année, le foyer passe en statut **Entreprise individuelle** et reçoit le
**bénéfice imposable** (montant retenu de l'avis). Il remplace la rémunération calculée d'après
le calendrier, pour l'impôt comme pour les ressources CAF (y compris les allocations perçues
deux ans plus tard) ; charges et taux de cotisations ne servent pas cette année-là : leurs
cartes sont marquées « Sans objet » dans les paramètres (sans saisie possible, une valeur déjà
saisie peut être supprimée) et aucune notification ne les réclame.

Exemple (revenus 2025, couple, 5 parts) : bénéfice 70 000 €, salaire du conjoint 20 000 €
(− 2 000 €), PER 10 000 €, soit 78 000 € imposables : 2 200 €, décote 487 €, 1 713 € ;
réductions 500 €, **1 213 €**.

Le simulateur Hiway 2026 n'applique pas la décote : pour 105 000 € de CA, il affiche 1 412 €
d'impôt, l'application 581 € (1 412 − décote de 831 €).

## Synthèse mensuelle

Page **Synthèse mensuelle** (`/finances`) : les chiffres d'**un mois donné**, pas un mois moyen. Le
mois se choisit en haut (flèches ou liste) et se garde dans l'adresse (`/finances?mois=3`) ; par
défaut, le mois en cours pour l'année en cours, sinon janvier. Chaque mois de la Trésorerie mène à
sa synthèse. Un badge dit si le mois est **écoulé**, **en cours** ou **prévu**.

En tête : chiffre d'affaires du mois, compte de l'EURL en fin de mois, ce qui est arrivé sur ton
compte, le reste du mois.

- **Travail du mois** : jours travaillés, chiffre d'affaires HT, date de facturation (le 1er du mois
  suivant) et mois où il est encaissé, d'après le délai de paiement de la mission (ou l'année
  suivante).
- **Compte de l'EURL** : les montants du mois de la page Trésorerie, détaillés : solde
  de départ, factures encaissées (par mois de travail payé), charges (une par une), rémunération
  (lissée, réduite ou rattrapée pour la réserve, saisie ou figée ; part de N − 1), PER pro,
  assurance vie, dividendes bruts, cotisations (prélèvement saisi ou lissées, régularisation de
  N − 1), IS (acompte, solde de N − 1), solde de fin de mois face à la réserve de sécurité.
- **Ton foyer** : rémunération et dividendes reçus ce mois-là, net à payer du conjoint et allocations
  (÷ 12), impôt sur le revenu (prélèvement à la source, ÷ 12, hors acompte retenu sur les
  dividendes) ; rentrées du foyer, moins l'épargne programmée (assurances vie, PER perso, livrets) et les
  **dépenses du foyer** : l'estimé du [Budget](#budget) s'il est tenu (réel des relevés, prévu
  ensuite), séparé en train de vie et [hors train de vie](#dépenses-hors-train-de-vie), sinon le revenu
  nécessaire pour vivre d'Optimisation. Le **reste du mois** s'accumule sur le compte courant
  (négatif : il y est pris), avec son cumul depuis janvier : le même que le « Reste du mois » du
  Budget.

Le tableau **Côté foyer** de la Trésorerie compte les mêmes dépenses, mois par mois : Synthèse
mensuelle, Trésorerie et Budget donnent le même reste.

Une personne invitée sans accès au Budget voit les dépenses d'après le revenu nécessaire pour vivre.
Le plan de l'année (marge, bénéfice laissé dans l'EURL, cotisations) est dans la Synthèse
annuelle ; pour le changer, applique un scénario de la page Optimisation au foyer.

## Synthèse annuelle

Page **Synthèse annuelle** (`/finances/annuelle`) : la vue d'ensemble de l'année, de l'entreprise
jusqu'à l'épargne.

En tête : chiffre d'affaires HT, revenu net du foyer (après impôt), dépenses du foyer (dont hors
train de vie) et **épargne de l'année**, avec sa part dans ce qui revient au foyer.

- **Ton foyer sur l'année** : la colonne « Ton foyer » de la Synthèse mensuelle sur les 12 mois.
  Rémunération et dividendes reçus dans l'année (Trésorerie, reste de N − 1 compris), revenus du
  conjoint, allocations, impôt sur le revenu ; rentrées du foyer ; épargne programmée ; dépenses du
  train de vie et hors train de vie ; le **reste de l'année**, le même que le reste cumulé fin
  décembre du Budget.
- **Épargne de l'année** : reste de l'année + épargne programmée (assurances vie, PER perso, livrets) + PER pro et
  assurance vie payés par l'EURL. Sa part se calcule sur ce qui revient au foyer : rentrées, PER
  pro et assurance vie de l'EURL. Le **bénéfice laissé dans la société** est affiché à part, non
  compté : il reste dans l'EURL.
- **Entreprise et impôt** : à l'IS, trois chiffres clés en tête : bénéfice laissé dans l'EURL,
  **impôt sur les sociétés** de l'exercice (acomptes payés dans l'année, d'après l'IS de N − 1,
  et solde le 15 mai N + 1) et trésorerie après IS. Puis du chiffre d'affaires au revenu net du
  foyer (charges, marge, bénéfice laissé et son IS, cotisations, rémunération, dividendes,
  revenu imposable, impôt, allocations), et le chiffre d'affaires par mois. L'IS ne dépend que
  du bénéfice de l'année : la réserve de sécurité du compte pro n'y change rien. Elle décale
  seulement les versements de rémunération, qui restent déductibles de l'année même payés en
  janvier.

Sans foyer ou barème de l'impôt de l'année, ou sans dépenses connues (ni budget tenu ni revenu
nécessaire pour vivre), les montants du foyer et de l'épargne s'affichent « — ».

### Comptes du foyer

L'épargne **constituée**, pas seulement celle de l'année : le solde de chaque compte au 1er
janvier, ce que l'année y ajoute, et le 31 décembre projeté. Sous le tableau, **Fin de chaque
mois** détaille les soldes des 12 mois.

- **Compte courant** : reçoit le reste de chaque mois (rentrées − épargne programmée − dépenses,
  hors train de vie compris). Une alerte signale le mois où il passerait sous zéro.
  Un découvert n'est pas possible : tant qu'une fin de mois est prévue à découvert, du mois en
  cours à la fin de l'année prochaine, la barre du haut affiche « N à découvert » en rouge sur
  toutes les pages (propriétaire seul). L'infobulle liste les mois ; un clic ouvre le Budget de la
  première année concernée, qui l'affiche aussi en tête, tous onglets confondus. À corriger en
  réduisant l'épargne programmée ou les dépenses prévues. Il faut la rémunération de la
  Trésorerie et le solde du compte courant au 1er janvier (saisi ou repris).
- **Livrets** : les versements vers les livrets de l'épargne programmée.
- **Assurances vie** : l'épargne programmée du foyer et l'assurance vie payée par l'EURL.
- **PER** : PER perso (déclarant et conjoint) et PER pro payé par l'EURL.

**Réserve d'intercontrat de l'année** : l'épargne constituée dans l'année sur le compte courant
et les livrets, disponibles à tout moment, sans leurs soldes au 1er janvier (assurances vie et
PER n'y comptent pas). Comptée sur l'année entière, comme dans Optimisation : la rémunération de
l'année que la Trésorerie verse l'année suivante (réserve de sécurité) y compte, celle de l'année
précédente versée cette année non ; la carte indique ce décalage. Sa durée en mois se compte sur ce qui manque
chaque mois sans rémunération : le train de vie du Budget (ou les dépenses saisies dans
Optimisation), moins le salaire du conjoint et les allocations, qui continuent. Face à l'objectif
de réserve d'Optimisation, s'il est coché : atteint, ou ce qui manque en euros.

Les soldes au 1er janvier se saisissent dans Paramètres → **Foyer**, carte « Comptes du foyer au
1er janvier » (le compte courant peut être négatif). Un solde laissé vide reprend le 31 décembre projeté de l'année précédente, si son solde y
est saisi et ses mouvements calculables ; sinon il est inconnu (« — »). Pas d'intérêts ni de
rendement : saisir les vrais soldes au 1er janvier suivant recale la projection. Réservé au
propriétaire ; une personne invitée sur la Synthèse annuelle les voit en lecture.

L'**épargne programmée** se saisit avec le foyer : assurances vie (un montant par mois), PER perso
(versements de l'année), et **livrets** (tous les mois, certains mois ou mois par mois). Elle est
retirée du reste du mois partout : Budget, Trésorerie, Synthèses.

Dès qu'une opération de l'année est classée dans une catégorie d'**épargne**, le compte concerné suit
les **relevés** : le réel pour les mois qu'ils couvrent, le prévu avant et après (premier et dernier
mois des relevés, incomplets : le plus grand des deux). Le nécessaire du foyer garde les montants
prévus, et l'impôt le PER saisi avec le foyer : c'est lui qui est déclaré.

## Plafond CAF

Les allocations familiales d'une année dépendent des **ressources de deux ans avant** : les
revenus 2026 comptent pour les allocations 2028. La synthèse compare donc les ressources
projetées de l'année au plafond **de l'année des allocations**, ou à défaut au dernier plafond
connu (signalé ; il sera revalorisé, ce qui laisse une petite marge).

- **Ressources** : revenu net catégoriel du foyer, c'est-à-dire rémunération du gérant et
  revenus du conjoint **après l'abattement de 10 %**. Les versements PER ne sont **pas**
  déduits (ils ne réduisent que l'impôt). À vérifier une fois sur l'avis d'imposition ou
  l'attestation CAF.
- **Plafonds** : saisis pour 2 enfants, majorés par enfant au-delà ; le nombre d'enfants à
  charge est celui du foyer de l'année.
- **Marge** : chiffre d'affaires encore possible avant le premier plafond, et son équivalent en
  jours au TJM de la mission en cours (ou de la plus récente), par demi-journée. Négative :
  dépassement.
- **Montant** (facultatif, saisi avec les plafonds) : les allocations familiales mensuelles
  du foyer **au taux plein**, pour son nombre d'enfants (caf.fr ou attestation CAF). Entre les
  deux plafonds, elles sont divisées par 2, au-delà par 4. La synthèse affiche l'allocation
  selon la tranche des ressources projetées, et la perte annuelle si le premier plafond est
  franchi.
- **Complément dégressif** : juste au-dessus d'un plafond, la baisse est lissée. Le foyer touche
  le montant du palier précédent diminué d'un douzième du dépassement, sans descendre sous celui
  de son palier. Exemple pour 400 € à taux plein : 1 200 € au-dessus du premier plafond donnent
  400 − 100 = 300 € par mois au lieu de 200 €.

### Dépasser le plafond : combien ça rapporte ?

En EURL, avec le montant à taux plein saisi, la carte compare le **revenu du foyer**
(rémunération + conjoint − impôt de l'année + allocations perçues deux ans plus tard) en trois
points :

| Colonne | Chiffre d'affaires |
|---|---|
| Au plafond | le plus haut qui garde les ressources sous le premier plafond |
| Perte maximale | celui où le complément dégressif s'arrête, les allocations tombant à la moitié |
| Ton année | celui de la synthèse |

Au-dessus du plafond, le complément dégressif retire **1 € d'allocations par euro de
ressources**. Un euro de rémunération en plus donne 0,90 € de ressources, à cause de
l'abattement de 10 %. Ce même euro rapporte donc 1 € − l'impôt sur 0,90 € − 0,90 €
d'allocations perdues. Avec une tranche à 30 %, c'est environ **− 0,17 €** : travailler plus
fait **baisser** le revenu du foyer. Avec une tranche à 11 %, le bilan est à peu près nul.

Une fois les allocations à la moitié, chaque euro rapporte de nouveau. La carte donne le
**seuil de rentabilité** : le chiffre d'affaires au-delà duquel le foyer gagne plus qu'au
plafond. Elle le traduit aussi en jours de plus au TJM de référence. Entre le plafond et ce
seuil, mieux vaut ne pas facturer plus. On peut aussi décaler la facturation ou laisser le
bénéfice dans l'EURL, mais l'application ne le calcule pas.

### Allocations perçues dans le revenu net

Les allocations de l'année N (non imposables) s'ajoutent au revenu net du foyer. Elles se
calculent avec les mêmes règles, sur les **ressources de N − 2** : rémunération du gérant
d'après le calendrier de N − 2, et revenus du conjoint du **foyer N − 2**, comparés aux plafonds
et au montant à taux plein de N, avec les enfants à charge du foyer de N.

Tant que le **foyer de N − 2** n'est pas saisi, la ligne affiche **N/A** et le revenu net est
calculé sans les allocations. Elle l'affiche aussi sans plafonds ni montant à taux plein. Si
l'activité de N − 2 n'est pas dans le calendrier (avant le passage en EURL par exemple), la
rémunération comptée pour cette année est nulle : le calcul suppose que le calendrier est complet.

## Optimisation

La page simule, pour l'année choisie, des **leviers** qui réduisent l'impôt sur le revenu, et
compare le résultat au foyer tel que saisi (« Actuel »). Le calcul est refait à chaque
modification.

| Levier | Effet sur l'impôt | Effet sur la CAF |
|---|---|---|
| PER (6NS, 6NT) | déduit du revenu imposable, dans la limite du plafond disponible | aucun |
| Bénéfice laissé dans l'EURL | moins de rémunération, donc moins d'impôt et de cotisations, mais IS : 15 % jusqu'à 42 500 €, 25 % au-delà | ressources en baisse |
| Dons | réduction de 75 % jusqu'à 1 000 € (aide aux personnes en difficulté), puis 66 % dans la limite de 20 % du revenu imposable | aucun |
| Enfants scolarisés | réduction de 61 € (collège), 153 € (lycée), 183 € (supérieur) par enfant | aucun |
| Emploi à domicile | crédit de 50 % de 12 000 € + 1 500 € par enfant, 15 000 € au plus | aucun |
| Garde des moins de 6 ans | crédit de 50 % de 3 500 € par enfant | aucun |

Les **réductions** ne vont pas au-delà de l'impôt ; les **crédits** sont remboursés.

Le tableau de résultat compare :

- la rémunération, les cotisations, l'IS ;
- le revenu imposable, l'impôt, les ressources CAF et les allocations de N + 2 ;
- le **disponible** de l'année : revenus + allocations perçues dans l'année − impôt − PER −
  dons et services payés, et le **revenu net du foyer par mois** qui en découle ;
- ce qui est **mis de côté** : PER et trésorerie de l'EURL après IS ;
- le **bilan** : disponible + mis de côté + allocations.

**Objectifs** : en haut de la page, des cases à cocher disent ce que l'on cherche. Elles sont
enregistrées sur le serveur, les mêmes sur tous les appareils (celles qu'un navigateur gardait
avant sont reprises à la première visite) :

- réduire l'impôt avec le PER ;
- garder les allocations familiales au taux plein ;
- garder une réserve d'intercontrat de N mois ;
- garder un revenu nécessaire pour vivre (en euros par mois).

**Optimiser** calcule alors une proposition à partir du foyer saisi :

- **PER** : les versements sont complétés jusqu'au plafond disponible pour les stratégies
  de référence. Le meilleur dosage choisit lui-même le montant, de 0 au plafond. Chaque euro
  versé fait gagner l'impôt à la tranche marginale et ne coûte que l'impôt de sortie à la
  retraite, mais il réduit le disponible de l'année. Le montant retenu garde donc le revenu
  nécessaire et la réserve. Sans l'objectif, les versements du foyer restent tels quels.
- **Allocations au taux plein** : l'EURL garde le plus petit bénéfice qui ramène les
  ressources CAF sous le premier plafond, moins une **marge de sécurité** (1 000 € par
  défaut, réglable à côté de la case). Dépasser le plafond n'a pas d'effet couperet : grâce
  au complément dégressif, chaque euro de ressources au-delà retire environ 1 € d'allocations
  sur l'année. Mais une erreur d'estimation (jours facturés, taux de cotisations réel,
  charges) se paie euro pour euro : la marge l'absorbe. Elle vaut aussi pour le meilleur
  dosage et pour le bouton « Repasser sous le plafond CAF » ; les allocations affichées
  restent calculées avec les vrais plafonds.
- **Réserve d'intercontrat** : N mois couverts par l'**épargne de l'année sur le compte
  courant et les livrets**, comme dans la Synthèse annuelle, sans leurs soldes au 1er janvier :
  versements vers les livrets, moins les dépenses hors train de vie, plus le surplus de chaque
  stratégie au-delà du nécessaire. La **trésorerie de l'EURL** est donnée en complément (« + N mois dans
  l'EURL », pour ce qu'elle donnera une fois versée : après cotisations et impôt au taux de la
  reprise), sans compter pour l'objectif : elle n'est pas disponible tout de suite. La réserve
  demande un nécessaire. Sa durée se compte sur **ce qui manque** chaque mois pendant
  l'intercontrat : le train de vie (l'épargne programmée s'arrête), moins le salaire du conjoint
  et les allocations (calculées sur N − 2), qui continuent. Par exemple, avec 6 000 € de train
  de vie, 2 000 € de salaire du conjoint et 771 € d'allocations, il manque 3 229 € par mois :
  40 000 € épargnés dans l'année couvrent environ 12 mois.
- **Revenu nécessaire** : le [nécessaire du foyer](#nécessaire-du-foyer), repris du Budget
  (train de vie et épargne programmée) ; sans budget tenu, les dépenses saisies ici plus
  l'épargne programmée. Tu reçois juste de quoi garder ce revenu net mensuel pour le
  foyer, et tout le reste est laissé dans l'EURL. Ce revenu compte l'impôt, le PER, les dons
  et les allocations perçues. Il passe avant les autres objectifs : s'il ne laisse pas assez
  de bénéfice pour eux, la proposition le dit. S'il est hors d'atteinte même en versant toute
  la marge, elle indique ce qui manque par mois.

**Proposition** : la stratégie la plus rentable qui garde le revenu nécessaire et la réserve,
présentée en chiffres simples :

- ce que l'EURL doit te verser chaque mois, net de cotisations, avant impôt ;
- revenu net mensuel du foyer ;
- épargne personnelle mensuelle ;
- bénéfice laissé dans l'EURL et trésorerie après IS ;
- PER par mois et impôt économisé ;
- réserve couverte, en mois ;
- valeur finale, comparée à « tout verser ».

**Comparaison** : avec le PER de l'objectif coché, la page compare :

- tout te verser, l'épargne allant sur une assurance vie personnelle ;
- te verser le nécessaire et laisser le reste dans l'EURL ;
- rester sous le plafond CAF ;
- le **meilleur dosage** : le bénéfice laissé dans l'EURL et, avec l'objectif PER, les
  versements PER qui donnent la plus grande valeur finale, en gardant le revenu nécessaire et
  la réserve.

Pour chacune : ce que l'EURL te verse par mois, revenu net et épargne par mois, bénéfice
laissé, PER et impôt économisé, réserve, allocations et
valeur finale. Une stratégie qui ne garde pas le nécessaire ou la réserve est signalée.

La **valeur finale** est ce que le foyer garde une fois tout sorti. C'est la somme de quatre
montants :

1. le disponible de l'année ;
2. les allocations de N + 2 ;
3. le PER, moins l'impôt de sortie à la retraite, puis moins le coût de son blocage ;
4. la trésorerie de l'EURL reprise plus tard en rémunération : divisée par (1 + taux de
   cotisations), puis moins l'impôt au taux de l'année de reprise.

Trois hypothèses se choisissent :

- la tranche d'impôt à la reprise de la trésorerie (0 %, 11 % ou 30 %) ;
- la tranche d'impôt à la sortie du PER (0 %, 11 % ou 30 %) ;
- le **coût du blocage du PER** (0 %, 10 % ou 20 %, 10 % par défaut) : la part de sa valeur
  retirée parce que l'argent reste indisponible jusqu'à la retraite, face à une assurance vie
  disponible à tout moment.

Sans ce coût, l'optimisation remplit le PER dès qu'il économise un peu plus d'impôt qu'il n'en
coûtera à la sortie. Or l'économie baisse à mesure que le revenu imposable descend : avec le
plafonnement du quotient familial, les premiers euros économisent 30 %, les suivants parfois
11 % seulement. Avec un coût du blocage, seuls les versements qui économisent vraiment
beaucoup restent sur le PER ; le reste va à l'épargne libre. La proposition indique l'économie
moyenne du PER et celle de ses 1 000 derniers euros. Sans versement, elle indique ce
qu'économiseraient les 1 000 premiers, et l'économie qu'il faudrait pour battre une épargne
disponible : 1 − (1 − taux de sortie) × (1 − coût du blocage), soit 20 % avec 11 % et 10 %.
Quand l'économie est à peu près la même pour chaque euro, le dosage est tout ou rien : tout le
plafond si elle dépasse ce seuil, rien sinon. Les rendements des placements ne sont pas comptés. Les
allocations de l'année de reprise non plus : on suppose ce jour-là des revenus bas, sous le
plafond.

Pour 1 € de marge en plus, avec une tranche à 30 % et 46 % de cotisations :

| Stratégie | Ce qu'il reste |
|---|---|
| Versé tout de suite | 1 ÷ 1,46 × 0,70 ≈ 0,48 € |
| Versé tout de suite, dans la zone du complément dégressif CAF | ≈ − 0,14 €, car il fait perdre 0,62 € d'allocations |
| Laissé dans l'EURL et repris avec une tranche à 11 % | 0,85 ÷ 1,46 × 0,89 ≈ 0,52 € (0,46 € au-delà de 42 500 €, IS à 25 %) |

« Optimiser » charge la proposition dans le scénario : le tableau Résultat montre aussitôt
ses chiffres. Sa première ligne donne ce que l'EURL doit te verser chaque mois. Ce tableau
distingue l'épargne de l'année selon sa nature, par mois :

- **Épargne libre** : le surplus au-delà du revenu nécessaire (compte, assurance vie),
  disponible à tout moment. Elle n'apparaît qu'avec un revenu nécessaire.
- **Réserve d'intercontrat dans l'EURL** : la trésorerie après IS, comptée pour ce qu'elle
  donnera une fois versée en rémunération, après cotisations et impôt au taux de reprise
  choisi. Elle n'est pas librement accessible. Versée pendant un intercontrat, elle remplace
  des revenus absents, et les ressources CAF restent basses. Versée en plus d'une année
  travaillée, elle les fait monter.
- **PER** : bloqué jusqu'à la retraite, sauf pour l'achat de la résidence principale.

Les objectifs sans effet sont expliqués : plafond inconnu, ressources déjà sous le plafond,
réserve sans revenu nécessaire ou hors d'atteinte… **Reprendre dans le scénario** applique la
proposition, ou une stratégie de la comparaison, aux leviers, sans toucher aux dons ni aux
enfants déjà saisis.

Le bouton **Repasser sous le plafond CAF** propose le bénéfice à laisser dans l'EURL pour
ramener les ressources au plafond. C'est une estimation, que le calcul vérifie.

**Appliquer au foyer** enregistre dans le foyer de l'année :

- les versements PER ;
- le bénéfice laissé dans l'EURL ;
- le total des réductions et crédits (les autres réductions déjà saisies comprises).

Avant de compter des dons ou des frais de scolarité, vérifier qu'ils ne sont pas déjà dans les
« autres réductions » du foyer.

À retenir :

- **Assurance vie** : pas déductible. L'avantage vient à la sortie, après 8 ans (abattement
  de 9 200 € par an sur les gains pour un couple).
- **PER** : il baisse l'impôt, pas les ressources CAF. L'épargne reste bloquée jusqu'à la
  retraite, sauf pour l'achat de la résidence principale, et elle est imposée à la sortie.
- **« IS à 0 »**, le conseil de Hiway : verser toute la marge en rémunération. C'est ce qui donne
  le plus de revenu disponible tout de suite et le plus de droits à la retraite. Laisser du
  bénéfice dans l'EURL ne sert qu'à garder une trésorerie ou à rester sous le plafond CAF.
- **Dividendes** : ceux saisis comptent dans chaque scénario, tels quels (voir
  [Dividendes](#dividendes)). L'optimisation ne les propose pas : la valeur finale compte la
  trésorerie reprise en rémunération. En EURL, sous 10 % du capital, des primes d'émission et
  du compte courant d'associé, ils ne paient que la flat tax (31,4 %) ou le barème après
  abattement de 40 %, et battraient la rémunération. Au-delà, des cotisations TNS, sans droits,
  remplacent les 18,6 % de prélèvements sociaux, en plus de l'impôt. Après l'IS, 1 € de bénéfice
  garde alors environ 0,45 €, contre 0,52 € repris en rémunération (tranche à 11 %, 46 % de
  cotisations). Avec 100 € de capital et sans compte courant, le seuil est de 10 € par an.

### Réoptimiser en cours d'année : les mois écoulés sont figés

Appliquer un scénario change des totaux de l'année (bénéfice laissé dans l'EURL, PER), mais
pas les mois déjà passés. Chaque mois clos est **figé** avec ses montants calculés :
rémunération, PER pro, cotisations lissées et PER perso. Le gel a lieu chaque nuit pour le mois
qui vient de se clore, et juste avant tout changement du foyer, des charges ou des cotisations.

- **Mois restants** : le total de l'année moins les mois figés ou saisis, réparti à parts
  égales. Exemple : 5 000 € versés en janvier et en février, puis 12 000 € laissés dans l'EURL
  en mars pour un total ramené à 48 000 € : 3 800 € par mois de mars à décembre.
- **Versement réel** : la rémunération et le PER pro saisis mois par mois dans Charges et
  cotisations l'emportent toujours sur le mois figé. L'assurance vie payée par l'EURL se saisit
  de même (elle n'a pas de mois figés) : un contrat commencé en cours d'année, avec 0 sur les
  mois d'avant, voit son montant annuel réparti sur les mois suivants.
- **Synthèse mensuelle** : un mois écoulé montre ses montants figés, un mois restant sa part du
  reste de l'année.
- **Trésorerie** : les mois figés portent un cadenas. « Recalculer les mois écoulés » les
  recalcule avec les données et le plan actuels (après une correction d'un mois passé), puis
  les refige.

## Budget

Page **Budget** (`/finances/budget`) : les dépenses du foyer, prévues et réelles, ce qu'il reste
chaque mois, et le **nécessaire du foyer** que reprennent Optimisation et la Trésorerie.

### Nécessaire du foyer

Une seule source pour ce dont le foyer a besoin chaque mois :

- **Nécessaire** = train de vie moyen du Budget (estimé de l'année ÷ 12, sans les dépenses hors
  train de vie, payées par l'épargne) + épargne programmée vers les assurances vie et les livrets
  (moyenne par mois). Budget non tenu (ni ligne ni dépense relevée dans l'année) : les dépenses saisies
  dans Optimisation remplacent le train de vie.
- **Optimisation** le garde comme revenu net du foyer (objectif « Garder le nécessaire du
  foyer ») : la case affiche le montant repris, et le champ de saisie n'apparaît que sans budget.
  L'alerte « optimisation à revoir » utilise le même.
- **Rémunération minimale** de la Trésorerie : calculée, c'est ce que l'EURL doit verser chaque
  mois pour le couvrir : nécessaire + PER perso + impôt sur le revenu (par mois) − salaire du
  conjoint − allocations. Elle se **force** dans Paramètres → Entreprise (champ vide : calculée ;
  0 : la réserve de sécurité n'est jamais entamée).
- Le Budget n'a plus d'« écart au nécessaire » : il se comparait à un chiffre saisi à part. Ce
  qui dit si le foyer tient, c'est le reste et le compte courant en fin de mois.

- **Lignes** : libellé, catégorie (proposées : Logement, Courses, Transport… ou libres),
  récurrente ou non, et 12 montants prévus. Une ligne est **au mois** ou **à la semaine** : le
  montant est alors celui d'une semaine.
- **Semaines** : une semaine compte dans le mois de son **lundi** (le lundi 28 décembre 2026 compte
  en décembre 2026). Un mois a 4 ou 5 semaines ; rien ne se perd sur l'année.
- **Prévu du mois** : le montant, ou montant par semaine × nombre de lundis du mois.
- **Réel** : par catégorie et par mois, tiré des opérations du compte commun (page
  [Opérations](#opérations-du-compte)) : dépenses moins remboursements, sans les opérations hors
  budget ; un mois remboursé plus que dépensé compte 0. Les opérations pas encore classées
  comptent dans « À classer ».
- **Estimé** : selon la dernière opération importée. Mois couverts par les relevés : le réel ; mois
  de la dernière opération (pas fini) : le plus grand du réel et du prévu ; mois suivants : le
  prévu. Sans relevé importé : le prévu partout.
- **Rentrées du mois** : la rémunération versée ce mois-là (Trésorerie, reste de l'année
  précédente compris) + salaire du conjoint et allocations, lissés sur 12 mois, − impôt sur le
  revenu (prélèvement à la source). Même calcul que « Côté foyer » de la Trésorerie.
- **Reste du mois** : rentrées − dépenses estimées − épargne programmée (assurances vie, PER
  perso et livrets, saisis avec le foyer : inutile de les compter en dépenses), et son cumul depuis janvier.
  Il s'accumule sur le compte courant, ou y est pris (voir les [comptes du foyer](#comptes-du-foyer)). Les dépenses hors train de vie y comptent :
  le reste est détaillé en train de vie et hors train de vie.

### Dépenses hors train de vie

Vacances, achat d'un lit… Ces dépenses entrent dans le budget de l'année, mais elles sont payées
par l'**épargne** constituée, pas par le nécessaire du foyer : sinon ce nécessaire, et donc
la rémunération que l'Optimisation propose de te verser, gonflerait pour elles.

- Une catégorie se marque **hors train de vie** dans l'onglet **Catégories** des Paramètres
  (toutes années). La marque porte sur la catégorie, pas sur la ligne : le réel vient des
  opérations, classées par catégorie. Pour un achat ponctuel d'une catégorie du train de vie (le
  lit, d'habitude en Logement), le classer dans une catégorie marquée (« Logement exceptionnel »).
- Hors budget et Inconnu ne se marquent pas. À ne pas confondre : **Hors budget** n'est pas une
  dépense (rien n'en compte) ; une dépense hors train de vie en est bien une.
- Elles sortent du nécessaire du foyer, mais restent dans les dépenses et le reste du mois : elles
  font bien baisser l'épargne.
- Budget : badge « hors train de vie » sur la carte de la catégorie (onglet Mois), sur les
  catégories des dépenses prévues et dans les listes de catégories (panneau, filtre) ; sous les
  dépenses prévues, le total « dont hors train de vie » et le train de vie prévu ; dans la
  Synthèse, chiffre clé « Hors train de vie », repère dans l'anneau de répartition, colonne « dont
  hors train de vie » et, dans « Comprendre ces chiffres », ces dépenses face au reste que laisse le
  train de vie.
- Synthèse mensuelle et Trésorerie (Côté foyer) séparent dépenses du train de vie et hors train de
  vie.
- Renommée, une catégorie garde sa marque ; fusionnée dans une autre, elle prend celle de la
  catégorie d'arrivée.

Trois onglets. Mois et Dépenses prévues ont au-dessus un filtre par catégories et une recherche
dans les libellés : ils masquent des lignes, sans changer les totaux ni le reste.

- **Synthèse**, ouverte par défaut : les chiffres clés de l'année (reste fin décembre et mois le
  plus bas, train de vie estimé par mois face au prévu et au nécessaire du foyer, hors train de
  vie), le tableau **mois par mois** (prévu, réel, estimé, rentrées, reste et leurs cumuls, et le
  **compte courant en fin de mois** :
  son solde au 1er janvier, saisi dans Paramètres → Foyer ou repris du 31 décembre projeté, plus
  le reste cumulé ; le chiffre clé devient alors le compte courant fin décembre et son mois le plus
  bas), puis l'anneau de **répartition par
  catégorie** des dépenses prévues (année ou mois ; au-delà de 7 catégories, « Autres »). Un clic
  sur une catégorie affiche le sous-anneau de ses dépenses (même libellé : additionnées ; « Autres »
  s'ouvre sur ses catégories) ; un bouton revient au niveau au-dessus. À côté, l'anneau du
  **réel** : les opérations du compte du foyer (remboursements déduits, « À classer » à part),
  détaillées par commerce ; il ne s'affiche que sur une période entièrement couverte par les
  relevés, sinon la comparaison n'aurait pas de sens. La période « Mois complets » (par exemple
  juil. → nov.) compare prévu et réel sur ces seuls mois tant que l'année n'est pas couverte.
  Dessous, les **écarts notables** par catégorie (au moins 50 € et 20 % du prévu ; les 5 plus
  gros). Les
  explications (nécessaire du foyer et ce qui le reprend, dépenses hors train de
  vie, définitions des colonnes) sont repliées sous « Comprendre ces chiffres ».
- **Mois**, pour le téléphone : rentrées, dépenses prévues et réelles, épargne, compte courant
  en fin de mois, reste ; une carte
  par catégorie avec réel / prévu, l'écart (pour le mois en cours : ce qui reste du prévu), ses
  lignes prévues et ses opérations (dépliables, à reclasser d'un clic) ; boutons « Dépense en
  espèces » et « Dépense ponctuelle prévue » (ligne non récurrente sur le mois).
- **Dépenses prévues** : la liste et son panneau d'édition, ci-dessous.

Les dépenses prévues se lisent en **liste**, regroupée par catégorie (repliable, avec son total
par mois et par an), triée par libellé. Chaque ligne montre son montant en clair : « 1 200 €/mois »,
« 180 €/sem », « 450 € en oct. », « 100 €/mois, janv., avr., juil., oct. » ou « variable », et son
total de l'année ; badges « à la semaine », « ponctuelle », « hors train de vie ». Sur ordinateur,
l'onglet **Tableau** montre les 12 mois, par catégorie avec sous-totaux, en lecture seule. Sous la
liste : total prévu, part hors train de vie et train de vie prévu ; puis la reprise des dépenses
récurrentes d'une autre année (sans réels ni doublon).

Un clic sur une dépense (ou **Ajouter**) ouvre son panneau, plein écran sur téléphone : libellé,
catégorie, montant **par mois** ou **par semaine**, réparti **tous les mois** (un seul montant),
sur **certains mois** (mois cochés, un montant) ou **mois par mois** (12 montants), récurrente,
total de l'année. **Enregistrer** n'enregistre que cette dépense ; **Supprimer** la retire.

Sans trésorerie (entreprise individuelle, charges ou taux manquants) ou sans foyer saisi, le
budget reste utilisable : rentrées et reste s'affichent « — », avec un lien vers les paramètres.

Chaque dépense s'enregistre seule : une dépense ajoutée entre-temps sur un autre appareil est
gardée.

Les réels saisis à la main par ligne (avant l'import des relevés) restent en base mais ne
comptent plus.

### Sous-catégories

Une catégorie se rattache à une catégorie parente dans l'onglet **Catégories** des Paramètres,
colonne « Sous-catégorie de », ou dans sa fenêtre de modification (crayon) ou de création
(Transport → Carburant, Navigo, Entretien voiture). Un seul niveau :
une sous-catégorie n'a pas de sous-catégorie, et une catégorie qui en a ne se rattache pas.
Hors budget, Inconnu, À classer et l'épargne n'en ont pas. Les trois épargnes (livrets,
assurance vie, PER) sont toutefois rangées sous **Épargne**, un regroupement d'affichage et
pas une catégorie : les listes les montrent ensemble, et choisir « Épargne » dans le filtre
des opérations du mois retient les trois. On n'y classe rien, et le nom est réservé.

- Une sous-catégorie est une catégorie comme une autre : opérations, règles et lignes du budget
  s'y classent directement. La catégorie parente reste choisissable : ce qui n'est pas détaillé
  y va, et apparaît « (non détaillé) » dans le découpage.
- Chaque sous-catégorie a **sa propre** marque hors train de vie, sans hériter de celle du parent
  (Logement dans le train de vie, Logement → Travaux en dehors).
- Renommer le parent emmène ses sous-catégories ; le supprimer (sans usage) ou la détacher les
  remet au premier niveau.
- **Estimé** : le prévu peut être au parent et le réel dans une sous-catégorie. Pour le mois en
  cours (le plus grand du réel et du prévu), le calcul porte donc sur le parent et celles de ses
  sous-catégories qui ont la même marque hors train de vie ; une sous-catégorie marquée autrement
  est estimée seule. Les autres mois (réel, puis prévu) ne changent pas.
- **Vues** : le Budget additionne les sous-catégories sous leur parent (une carte par catégorie
  dans l'onglet Mois, avec le découpage réel / prévu de chacune ; dépenses prévues groupées, avec
  un sous-total par sous-catégorie, en liste comme en tableau). L'anneau de répartition s'ouvre
  sur les sous-catégories, puis sur leurs dépenses. Dans les listes de catégories (classement,
  panneau, filtres, règles), une sous-catégorie suit sa parente, décalée ; chercher le parent
  montre aussi ses sous-catégories, et filtrer sur le parent garde ses sous-catégories.

## Opérations du compte

Page **Opérations** (`/finances/operations`) : les opérations du compte commun, importées d'un
relevé, qui donnent le réel du budget.

- **Import** : fichier **OFX** exporté depuis l'espace de la banque (UTF-8 ou Windows-1252,
  3 Mo au plus). Une opération déjà importée (même identifiant FITID) est ignorée : réimporter
  une période qui chevauche n'ajoute que les nouvelles. Les longs numéros (comptes, références)
  du détail sont masqués avant enregistrement. Un relevé ne doit jamais être mis dans le dépôt
  (`*.ofx` est ignoré par git).
- **Date** : un achat par carte est daté du jour de l'achat (« CARTE X1234 29/11 »), pas du jour
  où il passe sur le compte.
- **Commerce** : reconnu dans le libellé (format Société Générale) : nom du magasin pour la carte,
  créancier pour un prélèvement (`PRLV …`), bénéficiaire ou émetteur pour un virement
  (`VIR → …`, `VIR ← …`), `ECHEANCE PRET`, `CHEQUE`, `BANQUE` (frais, cotisations). Ailleurs, le
  libellé court.
- **Classement** : dans l'ordre, la première règle selon le montant ou le jour qui est remplie,
  sinon la règle du commerce, sinon un classement automatique (grandes
  enseignes en Courses, carburant en Transport, remboursements CPAM et mutuelles en Santé, impôt
  à la source et rentrées en Hors budget, prêt en Logement…), sinon **À classer**. Une opération
  classée automatiquement est marquée « auto » dans la liste (infobulle) ; ce classement n'est
  pas une règle : la liste de ses mots-clés, dans l'ordre où ils s'appliquent, est sous les
  règles de l'onglet **Règles** (compte du foyer).
- **Classer** une opération ou tout un commerce : « Mémoriser pour les prochaines » (coché par
  défaut) crée la règle du commerce, qui reclasse aussi ses autres opérations. Décoché, seule
  l'opération change, et elle est **classée à la main** : aucune règle ne la changera. Une
  opération se remet à classer.
- **Règles** : changer la catégorie d'une règle reclasse ses opérations (sauf celles classées à la
  main) ; la supprimer leur rend le classement automatique, ou les remet à classer.
- **Règles selon le montant ou le jour** (compte du foyer, onglet **Règles**) : un début de mot du
  commerce, un montant (« à partir de » compris, « moins de » non compris) et/ou des jours (en
  semaine, du lundi au vendredi, jours fériés compris, ou le week-end). Exemple : boulangerie,
  moins de 3 € → Courses ; en semaine → Repas au travail. Elles passent devant les règles des
  commerces et ne valent que pour les dépenses, pas les remboursements. La première remplie
  l'emporte : la flèche en fait passer une avant la précédente. Ajouter, modifier, déplacer ou
  supprimer une règle reclasse les seules opérations dont le résultat change, sauf celles classées
  à la main.
- **Hors budget** : ce qui n'est pas une dépense (salaires, allocations, impôt à la source,
  épargne, virements entre comptes) ; ne compte pas dans le budget.
- **Épargne** (compte du foyer) : trois catégories fixes, **Épargne (livrets)**, **Épargne (assurance
  vie)** et **Épargne (PER)**, pour les versements vers ces comptes. Ce ne sont pas des dépenses : voir
  l'[épargne programmée](#comptes-du-foyer). Un retrait vers le compte courant se classe pareil et la
  réduit. Le PER et l'assurance vie payés par l'EURL se rattachent, eux, sur le compte pro.
- **Remboursement** : classé dans la catégorie de la dépense, il la réduit.
- **Créer une catégorie** : onglet **Catégories** des Paramètres, bouton « Nouvelle catégorie »
  (hors train de vie ou non, et sous-catégorie d'une catégorie de premier niveau si on la
  choisit : voir [Sous-catégories](#sous-catégories)). Elle existe sans usage et est proposée partout où l'on choisit une
  catégorie. Une catégorie sans opération, règle ni ligne du budget se supprime (corbeille) ;
  utilisée, on la renomme vers une autre pour la fusionner.
- **Renommer une catégorie** : onglet **Catégories** des Paramètres, crayon (toutes
  années, avec ce qui utilise chacune ; la même fenêtre change son parent).
- **Usages d'une catégorie** : dans ce même onglet, chaque compteur est un lien. « opérations »
  ouvre la vue **Par catégorie** des Opérations (toutes ses opérations, toutes années, avec le
  total ; sans celles de ses sous-catégories). « règles » ouvre les Règles filtrées sur elle.
  « lignes du budget » ouvre les Dépenses prévues du Budget filtrées sur elle, sur l'année
  affichée si elle y a des lignes, sinon sur la dernière année qui en a. Le nouveau nom remplace l'ancien partout à la fois :
  opérations, règles des commerces, lignes du budget de toutes les années. Vers un nom qui
  existe déjà, les deux catégories sont fusionnées. Le renommage est gardé : le classement
  automatique des prochains relevés et les catégories proposées prennent le nouveau nom (sinon
  « Courses » reviendrait au prochain supermarché) ; revenir à l'ancien nom l'efface. Hors budget
  et Inconnu, traitées à part, ne se renomment pas.
- **Dépense en espèces** : seule opération saisie à la main ; elle se supprime, pas une opération
  importée (on change sa catégorie).

Quatre vues : **Mois** (dépenses du budget, hors budget, opérations filtrables par catégorie et
recherche), **À classer** (celles de l'année choisie, regroupées par commerce, les plus fréquents
d'abord ; un lien mène aux autres années où il en reste, sans les
années passées pour le compte du foyer), **Récurrents** (compte du foyer), **Règles**.

**Récurrents** : ce qui est payé chaque mois (abonnements, assurances, crédits, dons), sur les douze
mois avant le dernier relevé, avec le coût mensuel et annuel.

- **Reconnaissance** : des paiements d'un même fournisseur espacés d'environ un mois. Un prélèvement
  compte dès trois mois, une marque de téléphone ou de vidéo dès deux. Par carte, il faut en plus un
  montant stable et peu de paiements : des courses régulières n'en font pas partie. Les virements,
  retraits et chèques non plus. Plusieurs abonnements d'un même fournisseur sont séparés.
- **Montant** : le médian des trois derniers, ou le dernier après une hausse.
- **En hausse** : le dernier montant dépasse d'au moins 2 % et 0,50 € le dernier montant prélevé deux
  fois de suite. Une facture qui change chaque mois n'est donc pas signalée.
- **À comparer** : plusieurs abonnements de téléphone et internet, de vidéo et musique, ou deux
  identiques chez un même fournisseur. À vérifier : ce peut être normal.
- **Plus prélevés** : aucun paiement dans les 41 jours avant le dernier relevé.

Le filtre d'**À classer** cherche un libellé ou un montant : « 250 » trouve de 250,00 à 250,99 €,
« 12,50 » ce montant exact. Un commerce dont le filtre cache des opérations se classe opération par
opération : le classer d'un coup toucherait aussi celles qu'on ne voit pas.

Sur chaque commerce à classer, **Rechercher** cherche son nom sur le web pour l'identifier
(pas pour les virements, retraits, chèques et frais bancaires), et **Je ne sais pas** classe ses
opérations de l'année en « Inconnu » : elles comptent comme une dépense, sans règle.

### Compte pro

En haut de la page, **Compte du foyer / Compte pro** (choix gardé dans le navigateur). Le compte
pro est celui de l'EURL, chez **Swan**. Son but n'est pas de classer les dépenses : il sert à
**vérifier chaque opération face à ce qui était prévu**.

- **Import** : export **CSV** de Swan (colonnes Date, Name, Type, Amount). Swan n'exporte pas
  d'identifiant : chaque opération reçoit une empreinte (date, montant, libellé, rang parmi les
  opérations identiques du même jour), si bien qu'un réimport qui chevauche n'ajoute que les
  nouvelles. Les longs numéros sont masqués. Un export ne doit jamais être mis dans le dépôt
  (`*transaction_export*.csv` est ignoré par git).
- **Hiway** (facultatif) : voir [Connecteur Hiway](#connecteur-hiway).
- **Fournisseur** : reconnu dans le libellé Swan (`HOSTINGER`, `ABEILLE VIE`, `SWISSLIFE AR`,
  `URSSAF`, `TVA`…). C'est la clé des règles, propres au compte pro.
- **Poste prévu** : chaque opération est rattachée à une **charge** (page Charges et
  cotisations, par son libellé), à un poste de la **Trésorerie** (Encaissements clients,
  Rémunération, PER pro, Assurance vie (EURL), Cotisations URSSAF, Impôt sur les sociétés), ou à
  TVA ou Mouvement interne (capital, apports, virements entre comptes : sans montant prévu).
  Sinon, elle est **sans correspondance**.
- **Rattachement automatique** : la règle du fournisseur, sinon URSSAF → cotisations, TVA → TVA,
  IS → impôt sur les sociétés, virement au nom du gérant → rémunération, rentrée → encaissement
  client (sauf capital, apport, ou « Transfer from » à son nom : mouvement interne). Rattacher
  avec « Mémoriser pour les prochaines » crée la règle : les mois suivants se rapprochent seuls.
- **Refusé** : l'export Swan ne signale pas les virements refusés, ils y figurent comme les
  autres. Rattacher une telle opération au poste **Refusé** la fait ignorer : ni dans les
  entrées et sorties du mois, ni dans le réel d'un poste ou d'une charge au réel, ni dans
  l'alerte ; le rapprochement la montre en « Ignoré ». Cela vaut pour cette opération seulement :
  aucune règle ne peut rattacher à Refusé, et le choix n'est pas proposé pour tout un fournisseur.
- **Ajouter aux charges** : une opération sans correspondance crée sa charge dans le tableau des
  charges de son année (chaque mois à partir de son mois, reprise les années suivantes, ou ce
  mois seulement), et son fournisseur y est rattaché.
- **Rapprochement** : pour chaque mois, chaque poste avec son prévu, son réel et l'écart.
  L'état vaut **Conforme** (au centime près), **Écart**, **Pas d'opération** (prévu sans
  opération), **Non prévu** (opération sans prévu ce mois-là), **Sans prévu** (TVA, mouvements
  internes) ou **À venir** (mois après le dernier relevé, ou poste encore sans opération dans le
  dernier mois du relevé s'il n'est pas fini). En dessous, les opérations sans correspondance du
  mois. Les charges sont réparties comme dans la Trésorerie.
- **Alerte** : tant qu'un mois couvert par les relevés a un poste en **Écart**, **Pas
  d'opération** ou **Non prévu**, ou une opération sans correspondance, la barre du haut affiche
  « N à rapprocher » en rouge, sur toutes les pages, même pour un écart d'un centime : la
  Trésorerie, l'IS et la rémunération sont faussés tant que ce n'est pas traité. Un clic ouvre
  le rapprochement sur le premier mois à traiter. Les charges au réel et les postes sans prévu
  (TVA, mouvements internes) n'en déclenchent pas.
- **TVA** : factures et charges sont prévues **HT**, le compte est prélevé **TTC**. Les factures
  sont comparées au prévu + 20 %, ainsi que les charges cochées **TVA** (pas de TVA sur les assurances, la mutuelle, la prévoyance, les frais bancaires ni un
  fournisseur étranger). « Ajouter aux charges » enregistre le montant prélevé moins la TVA si la
  case « Facturée avec TVA » est cochée (par défaut).
- **Part pro** : une dépense partagée (box internet, mobile) n'est qu'en partie une charge de
  l'EURL. On saisit le **montant facturé**, avec sa part pro (champ **Part pro** de la charge, 100 %
  par défaut). Le compte pro paie le tout et l'autre part n'est pas remboursée à l'EURL : la
  Trésorerie le sort en entier et le rapprochement l'attend tel quel (TVA comprise si la charge
  est cochée TVA). La synthèse, l'IS et la rémunération n'en comptent que la part pro
  (24 € à 50 % → 12 €), totalisée sous la liste des charges (« Charge de l'EURL »).
- **Retenir le réel** : sur une ligne en **Écart** ou **Non prévu** qui correspond à une seule
  charge, le prélèvement du mois remplace le prévu de ce mois dans les charges (HT si
  la charge est cochée TVA). Les autres mois gardent leur prévu. La Trésorerie, l'IS et la
  rémunération suivent, puisqu'ils partent des charges. Une **charge annuelle** (un seul mois
  dans l'année, reprise d'une année sur l'autre) plus chère que prévu est une hausse de tarif :
  la même charge de l'année suivante, si elle est déjà saisie, peut être alignée sur le nouveau
  montant (case cochée par défaut).
- **Au réel** : pour une dépense qui ne sera jamais égale au prévu (électricité, frais
  bancaires…), la case **Au réel** de la charge, ou « Toujours retenir le réel » dans
  la fenêtre ci-dessus. À chaque import du relevé pro, rattachement ou changement de règle, et
  à chaque enregistrement des charges, l'API remplace les mois de la charge que le relevé
  couvre par le total de ses opérations rattachées (HT si la charge est cochée TVA) :
  - un mois couvert en entier sans opération passe à 0 ;
  - un mois couvert en partie (début ou fin du relevé) garde son prévu tant qu'il n'a pas
    d'opération ;
  - les mois après le relevé gardent le montant saisi, une estimation pour la Trésorerie et
    l'IS de fin d'année.

  Les mois clos sont figés avant, comme pour tout changement des charges. Le rapprochement
  affiche « Au réel » au lieu d'un écart. Décocher la case laisse les mois déjà remplacés tels
  quels.

Une charge renommée ne suit pas : ses opérations restent rattachées à l'ancien libellé. Il faut
les rattacher à nouveau (changer la règle).

### Connecteur Hiway

Facultatif, pour les sociétés dont Hiway tient la comptabilité : le bouton **Synchroniser avec
Hiway** lit les opérations du compte pro sans export CSV. L'appli n'en dépend pas : sans lui, tout
passe par l'import CSV, qui reste disponible à côté. Le code est à part
(`apps/api/src/connectors`), les finances ne connaissent aucun service particulier.

- **Activer** : définir `CONNECTORS_KEY` dans l'environnement de l'API (voir
  `apps/api/.env.example`), une clé par environnement. Sans clé, rien n'est proposé à l'écran.
- **Se connecter** : lien « Client Hiway ? » sur le compte pro, puis connexion sur le site de
  Hiway. L'appli ne voit pas le mot de passe ; elle garde un jeton chiffré, en lecture seule.
  Quand Hiway le refuse, le bouton devient **Reconnecter Hiway**.
- **Opérations** : toutes celles de la société principale. Celles en attente sont ignorées
  jusqu'à leur passage, celles rejetées ou annulées ne sont pas ajoutées.
- **Déjà importées par CSV** : reconnues au montant et au libellé (sinon au fournisseur) à 5 jours
  près, ou au montant seul à un jour près s'il n'y a qu'une possibilité. Elles gardent leur
  rattachement. Celles que Hiway ne connaît pas sur la même période sont listées, jamais
  supprimées. À l'inverse, un CSV importé ensuite n'ajoute pas ce que Hiway a déjà apporté.
- **Refusé** : une opération du CSV que Hiway donne pour rejetée passe seule en « Refusé », sauf si
  elle a été classée à la main.
- **Rattachement** : la règle du fournisseur, sinon la catégorie Hiway (facture, rémunération,
  URSSAF, TVA, IS, capital et virements entre comptes), sinon le rattachement automatique habituel.
- **Partage** : seul le titulaire du compte peut se connecter et synchroniser.
- **Technique** : Hiway n'a pas d'API publique classique ; l'appli utilise son serveur MCP
  (`https://mcp.hiway.fr/users`, OAuth), que Hiway peut modifier. En cas d'échec : l'import CSV.

## Factures

Page **Factures** (`/finances/factures`), dans le menu seulement si un connecteur (Hiway) a donné des
factures. Sans elles, la Trésorerie garde ses estimations. Les factures sont relues à chaque
synchronisation du compte pro (page Opérations). La page est partagée avec les Opérations.

- **Mois travaillé** : le connecteur ne le donne pas. Il est déduit de la date de la facture : le mois
  précédent, ou le même mois à partir du 25. Il se corrige sur la ligne, et la correction est gardée.
- **États** : **Encaissé**, **En attente**, **À facturer** (jusqu'au 10 du mois suivant), **Écart**
  (HT facturé différent d'un euro ou plus des jours du calendrier × TJM), **Pas de facture** (après
  le 10), **En retard** (échéance passée). Rien n'est réclamé avant la première facture connue.
- **Envoi** : pas suivi. Selon le client, la facture part par mail ou se dépose sur son portail : le
  « non envoyée » de Hiway dit seulement que Hiway ne l'a pas envoyée lui-même.
- **Encaissement** : première rentrée « Encaissements clients » du compte pro au même montant TTC
  depuis la facture (120 jours au plus après l'échéance). Une facture ainsi retrouvée est payée, même
  si le service ne le sait pas encore.
- **Trésorerie** : les factures d'un mois remplacent son estimation, montant et date : arrivée réelle
  sur le compte, sinon échéance ; une facture en retard est attendue dans le mois en cours. Un mois à
  plusieurs missions pas entièrement facturé garde l'estimation du reste. Le chiffre d'affaires, lui,
  vient toujours du calendrier.
- **Notifications** : facture en retard, mois sans facture, écart avec le calendrier. Elles valent à la
  date de la dernière synchronisation, indiquée dans le message.

## Paramètres annuels

La page est découpée en onglets, gardés dans l'adresse (`?onglet=…`) pour que les liens des
autres pages ouvrent le bon : **Foyer**, **Entreprise** (entreprise, charges de la société, taux
de cotisations), **Impôt et CAF** (barèmes), **Catégories** (catégories du budget, toutes années)
et **Partage**.

Chaque valeur est enregistrée **par année**, et une année ne prend **que ses propres valeurs** :
rien n'est repris d'une autre année. Dans la synthèse, un bandeau liste les valeurs non saisies
et les montants qui en dépendent affichent **N/A** (sans charges ni taux de cotisations, la
rémunération et tout ce qui suit ne sont pas calculables).

**Charges de la société** (page Charges et cotisations) : une liste regroupée par fréquence (tous
les mois, certains mois, une fois dans l'année, sans montant), triée par libellé, comme les
dépenses prévues du Budget : montant en clair, total de l'année (et part de l'EURL si elle est
partagée), badges TVA, au réel, part pro, ponctuelle. Sur ordinateur, l'onglet **Tableau** montre
les 12 mois en lecture. Un clic (ou **Ajouter**) ouvre le panneau de la charge, plein écran sur
téléphone : libellé (unique ; renommée, ses opérations du compte pro ne suivent pas), montant HT
tous les mois, certains mois ou mois par mois (mois avant l'ouverture du compte verrouillés),
TVA, au réel, récurrente, part pro. Chaque charge s'enregistre seule. **Reprendre les charges
récurrentes** d'une autre année remplace, après confirmation, celles de l'année.

Seule exception, les **barèmes officiels** (impôt, CAF) **pas encore publiés** : le barème des
revenus 2026 paraît début 2027, les plafonds CAF 2028 en janvier 2028. D'ici là, le plus récent
barème antérieur sert de provisoire (badge orange). Une fois l'année publiée (voir « Attendue à
partir du » ci-dessous), il faut la saisir : plus de reprise.

La page affiche les valeurs de **l'année choisie dans le menu** :

- valeur de l'année : **Modifier** ou supprimer ;
- barème repris faute de publication (badge « Reprise de 2025 ») : **Saisir 2026** ouvre le
  formulaire prérempli avec lui ;
- rien (badge « Non saisi ») : **Saisir** part de la valeur de l'année la plus proche, ou d'un
  formulaire vide.

Sous chaque carte, les autres années saisies permettent de passer de l'une à l'autre.

| Valeur | Année | Attendue à partir du | Source |
|---|---|---|---|
| Barème de l'impôt (tranches, quotient familial, décote, abattement) | des revenus | 15 février de l'année suivante | loi de finances |
| Allocations familiales (plafonds, montant au taux plein) | des allocations | 15 janvier | caf.fr, attestation |
| Taux de cotisations sociales | des revenus | 31 janvier | simulateur, comptes |
| Charges de la société | des revenus | 31 janvier | contrats, comptable |
| Foyer (conjoint, parts, enfants, PER, plafond PER, bénéfice laissé dans l'EURL) | des revenus | 31 janvier | fiches de paie, déclaration, avis d'impôt |

**Plafond PER disponible** : sur l'avis d'impôt de l'année (revenus N − 1), « plafond pour les
cotisations versées en N », la dernière ligne du cadre « plafond épargne retraite ». L'avis en
donne un par déclarant (Déclar. 1, Déclar. 2) : chacun se saisit dans son champ, et la page
Optimisation utilise leur somme, le plafond du foyer (mutualisé par la case 6QR). Les lignes
« plafond total » et « après mutualisation » de l'avis portent sur l'année précédente, déjà
passée : elles ne servent pas.

Tant que l'avis de l'année n'est pas arrivé, laisse ces champs vides : la page Optimisation
**estime** le plafond d'après le foyer de l'année précédente, comme le fait l'administration :

- le reste du plafond de N − 1, une fois les versements de N − 1 déduits (s'il est saisi) ;
- plus, pour chaque déclarant, 10 % de ses revenus d'activité de N − 1 après l'abattement de
  10 %, au moins 10 % et au plus 80 % du PASS de N − 1 (48 060 € en 2026).

L'estimation est signalée sous le PER, avec son détail. Elle demande le foyer, le barème et,
en EURL, les cotisations et les charges de N − 1. Elle signale les versements au-delà (non déductibles).

**PER payé par l'EURL** : en EURL, si ton contrat PER est au nom de la société et ses
cotisations comptabilisées par l'expert-comptable, coche « Ton PER est payé par l'EURL ». Tes
versements (champ « PER toi ») sont alors :

- pris sur ta rémunération de gérant : le coût pour l'EURL ne change pas, la rémunération
  versée baisse d'autant ; par prudence, les cotisations sociales restent calculées sur la
  rémunération PER compris, à confirmer avec l'expert-comptable ;
- déduits de tes revenus professionnels (article 154 bis), avant l'abattement de 10 % : ils
  baissent l'impôt **et** les ressources CAF, contrairement à un PER personnel (6NS) ;
- plafonnés à 10 % de ta rémunération jusqu'à 8 PASS, plus 15 % de la part entre 1 et 8
  PASS, au moins 10 % du PASS ; au-delà, l'excédent reste imposable. Le plafond de l'avis
  ne vaut alors que pour le PER du conjoint, toujours personnel.

Ils ne sortent pas du revenu du foyer : la Synthèse mensuelle ne déduit que les
versements personnels, et la page Optimisation dose le PER jusqu'au plafond du 154 bis.

**Assurance vie payée par l'EURL** : versements de l'année sur une assurance vie **à ton nom**
payés par la société. Ce n'est pas une charge de la société (ne pas la mettre dans les charges) :
c'est de la rémunération, en nature. Elle est donc :

- soumise aux cotisations : la marge versée ne change pas, la rémunération est calculée dessus ;
- comprise dans ta rémunération nette **imposable** et dans les ressources CAF, contrairement
  au PER payé par l'EURL ;
- versée à l'assureur et non sur ton compte : la synthèse affiche ce qui reste sur ton compte,
  la trésorerie la sort du compte de l'EURL par douzièmes, et la page Optimisation la compte
  comme mise de côté, pas comme revenu disponible.

Par rapport à une charge, elle coûte ses cotisations (1 200 € à 46 % : 1 200 × 0,46 / 1,46
≈ 378 € de rémunération versée en moins) et son impôt. Un contrat au nom de la société
(contrat de capitalisation) est un placement de trésorerie : il se finance avec le bénéfice
laissé dans l'EURL, après IS, et ne se saisit pas ici.

**Bénéfice laissé dans l'EURL** : part de la marge non versée en rémunération. La synthèse la
retire de la marge avant les cotisations, et affiche l'IS et la trésorerie qui restent. Par
défaut 0 : toute la marge est versée, l'IS est nul.

**Forme et régime de la société** : EURL (gérant associé unique, travailleur non salarié) ou
SASU (président assimilé salarié), à l'IS ou à l'IR, choisis par année avec le statut.

| | À l'IS | À l'IR |
|---|---|---|
| EURL | rémunération imposée après abattement de 10 % ; bénéfice laissé soumis à l'IS | **tout le bénéfice** imposé chez toi en BIC ou BNC, **sans abattement**, prélevé ou non ; cotisations TNS dessus ; ni IS, ni bénéfice laissé, ni dividendes |
| SASU | rémunération (salaire) après abattement ; bénéfice laissé soumis à l'IS | rémunération (salaire) après abattement ; **bénéfice laissé imposé chez toi** au barème, sans abattement, avec 18,6 % de prélèvements sociaux payés par le foyer ; l'argent reste dans la société et en sort ensuite sans autre coût |

À l'IR, les ressources CAF comptent le bénéfice de la même façon, sans abattement : laisser du
bénéfice dans une SASU à l'IR ne les fait pas baisser. La SASU ne peut opter pour l'IR que
5 exercices au plus ; en SASU à l'IR, l'assujettissement du bénéfice aux prélèvements sociaux
est la position de l'administration, contestée : à confirmer avec l'expert-comptable. La carte
« Dépasser le plafond » de la synthèse n'est calculée qu'à l'IS.

En SASU :

- le **taux de cotisations** de l'année est celui d'un assimilé salarié, bien plus lourd
  (environ 75 à 80 % du net) : à saisir comme en EURL, cotisations ÷ rémunération nette ;
- pas de **PER pro** déduit de la rémunération (article 154 bis, réservé au gérant non
  salarié) : le champ disparaît, l'optimisation ne le propose pas ;
- les **dividendes** ne paient jamais de cotisations.

**Salaire du conjoint** : deux montants annuels, obligatoires dans le formulaire du foyer.

- Le **net imposable**, pour l'impôt sur le revenu, la CAF et le plafond PER : le cumul « net
  imposable » de la fiche de paie de décembre, ou le montant des salaires prérempli sur la
  déclaration de revenus. L'abattement de 10 % est appliqué par l'application : ne pas le retirer.
- Le **net à payer avant impôt**, pour les rentrées du foyer (Trésorerie, Budget, comptes du
  foyer, Optimisation, rémunération minimale, réserve d'intercontrat) : ce qui arrive sur le
  compte, prélèvement à la source compris (l'impôt du foyer est retiré à part). Il est un peu plus
  bas que le net imposable : la CSG non déductible et la CRDS sont imposables mais ne sont pas
  versées (environ 3,4 % de moins).

Le brut ne sert à rien. En cours d'année, une estimation suffit (salaire du mois × 12), à corriger
avec la fiche de décembre. Les foyers enregistrés avant le second champ l'ont vide : le net
imposable le remplace jusqu'à ce qu'il soit saisi.

Au premier accès, l'application crée le barème des revenus 2024 et les charges et le taux de
cotisations du simulateur Hiway 2026 ; plafonds et montants CAF sont à saisir.

## Dividendes

Uniquement pour une société **à l'IS** : à l'IR, le bénéfice est imposé chez toi l'année où il
est fait, et le sortir ensuite ne coûte rien de plus.

Saisis dans **Charges et cotisations**, mois par mois : le montant **brut** décidé par
l'associé unique, le mois du virement. Avant de les verser : comptes de l'exercice approuvés
(dans les 6 mois de la clôture), procès-verbal, puis versement au plus tard 9 mois après la
clôture. Ils viennent du bénéfice laissé les années précédentes ; l'application ne vérifie pas
qu'il y en a assez.

| | EURL (gérant TNS) | SASU |
|---|---|---|
| Jusqu'à 10 % du capital, des primes et du compte courant moyen | prélèvements sociaux | prélèvements sociaux, sur tout le montant |
| Au-delà | cotisations TNS au taux de l'année, sans droits, à la place des prélèvements | — |
| Impôt | prélèvement forfaitaire de 12,8 %, ou barème sur option | idem |

- **Prélèvements sociaux** : 18,6 % à partir des revenus 2026 (17,2 % avant). La société les
  retient au versement, avec un **acompte d'impôt de 12,8 %** (formulaire 2777), et les reverse
  à l'administration. Sur ton compte arrive le reste.
- **Cotisations TNS** (EURL, au-delà du seuil) : appelées par l'URSSAF avec tes autres
  cotisations et payées par la société. La trésorerie les ajoute aux cotisations de l'année,
  et les compare aux prélèvements URSSAF saisis.
- **Capital et compte courant** : saisis avec l'entreprise de l'année. Le compte courant est
  la somme que tu as laissée ou apportée à la société, en moyenne sur l'année.
- **Impôt** : au prélèvement forfaitaire, 12,8 % du brut s'ajoutent à l'impôt du barème. Au
  barème (case de l'entreprise de l'année), 60 % du brut entrent dans le revenu imposable, et
  6,8 % des montants soumis aux prélèvements sociaux en sortent (CSG déductible). L'option vaut
  pour **tous** les revenus du capital du foyer de l'année. Dans les deux cas, l'acompte est
  déduit de l'impôt : le prélèvement à la source mensuel ne compte pas la part déjà retenue.
- **CAF** : ils comptent dans les ressources de l'année (allocations de N + 2) : le brut au
  prélèvement forfaitaire, 60 % du brut au barème. À vérifier sur l'attestation CAF.
- **Où ils apparaissent** : synthèse (ligne Dividendes, impôt, revenu net), trésorerie (sortie
  du compte de la société le mois du versement ; côté foyer, ce qui arrive sur ton compte),
  budget (rentrées), page Optimisation (dans chaque scénario).

Non compté : la CSG déductible sur les cotisations TNS des dividendes, la dispense d'acompte
(revenu fiscal de référence sous 50 000 € pour une personne seule, 75 000 € pour un couple), et
l'effet des cotisations sur les dividendes sur l'IS.

## Partage

Carte **Partage des finances** dans Finances → Paramètres : ouvrir des pages des finances à une autre
personne (le conjoint), qui se connecte avec son compte Google et voit **tes** données.

- **Accès par page** : aucun, lecture, ou modification. Synthèses (mensuelle et annuelle),
  Trésorerie et Plafond CAF : lecture seule. Budget : modifier, c'est prévoir les dépenses.
  Opérations : importer les relevés, classer, saisir les espèces. Par défaut : tout en lecture,
  budget et opérations en modification.
- **Jamais partagé** : recherche de missions, missions, calendrier, CRA, charges, paramètres,
  optimisation. Le revenu nécessaire pour vivre reste lu par les pages partagées.
- **Personne invitée** : son adresse n'a pas à être dans `ALLOWED_EMAILS` ; elle n'a pas
  d'espace à elle, seulement les pages partagées (menu réduit, bandeau « Finances de … »). Un
  compte de la liste qui reçoit un partage passe de ses données à celles partagées par le menu
  du compte.
- **Contrôle côté serveur** : chaque requête de la personne invitée porte l'en-tête `X-Act-As`
  (id de celui qui partage) ; la route doit être marquée `@Shared(...)` pour une page partagée,
  en lecture (GET) ou en modification. Un changement d'accès vaut à la requête suivante ;
  retirer le dernier partage supprime ses sessions.

## Notifications

Une fois les finances utilisées, la cloche signale :

- **À mettre à jour** : une valeur annuelle ou le foyer de l'année attendue n'est pas saisi ;
- **Plafond CAF** : ressources projetées de l'année en cours à 90 % du premier plafond ou plus ;
- **Plafond CAF dépassé** : au-dessus du premier plafond, avec le nombre de jours de trop ;
- **Optimisation à revoir** : avec les objectifs enregistrés de la page Optimisation, la
  meilleure stratégie de l'année en cours (meilleur dosage du bénéfice laissé et du PER) vaut
  500 € de plus en valeur finale que le plan du foyer (PER et bénéfice laissé saisis), ou le
  plan du foyer ne garde plus le revenu nécessaire ou la réserve alors qu'une stratégie le
  peut. Le message donne le gain et les montants proposés ; elle ouvre la page Optimisation,
  où « Optimiser » puis « Appliquer au foyer » remet le plan à jour ;
- **Budget dépassé** : une catégorie dont les opérations dépassent d'au moins 1 € le montant prévu,
  ce mois-ci ou le mois dernier (un relevé s'importe souvent une fois le mois fini). Une catégorie
  sans montant prévu ce mois-là n'est pas signalée ;
- **Relevé à importer** : plus de 30 jours sans nouvelle opération importée, pour chaque compte déjà
  importé une fois. Une synchronisation Hiway vaut un import du compte pro. Lue, elle revient le
  mois suivant ;
- **Prélèvement en hausse** : un paiement récurrent du foyer a augmenté dans les 60 derniers jours ;
- **Taux de cotisations à revoir** : pour l'année en cours ou la suivante si son taux est saisi, le
  taux saisi est à un demi-point ou plus de l'[estimation](#taux-estimé), parce que les barèmes ou
  la rémunération prévue ont changé. Lue, elle revient si le taux saisi change ou si l'estimation
  bouge encore d'un demi-point. Elle ouvre Charges et cotisations.

Le contrôle est refait chaque matin et à chaque ouverture de la cloche : un changement du
calendrier, des missions, des charges, des paramètres ou du foyer est donc vu sans rien
relancer. Sous 500 €, l'écart est laissé de côté : les estimations ne sont pas si précises, et
il ne vaut pas de changer le plan à chaque jour ajouté.

Elles disparaissent d'elles-mêmes quand la valeur est saisie ou que la projection repasse sous le
seuil ; le message du plafond suit la projection. Une optimisation à revoir marquée comme lue
revient si la proposition bouge encore d'au moins 1 000 € environ.
