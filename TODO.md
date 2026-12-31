# À faire

## D'abord

- Utiliser les finances un mois avec de vrais relevés : import, classement des commerçants, connexion de la
  personne invitée via le partage. Revoir cette liste ensuite, selon ce qui manque à l'usage.

## Connecteur Hiway

Facultatif : l'appli doit toujours fonctionner sans. Lecture seule : ni création de facture, ni
relance, ni virement depuis l'appli.

1. ~~**Factures** : les comparer au calendrier, encaissements réels dans la Trésorerie, alertes de
   retard.~~ Fait, voir [Factures](docs/finances.md#factures).
2. **Notes de frais et indemnités kilométriques** (si utilisées) : ce que la société doit au gérant,
   en sortie à venir du compte pro et en rentrée du foyer ; reconnaître le remboursement pour ne pas
   le compter en rémunération. Prérequis : avoir de vraies notes de frais chez Hiway.

À demander à Claude, sans développement :

- Contrôle de fin d'année : CA, rémunération versée, IS et URSSAF de Hiway face à ceux de l'appli.
- Ménage chez Hiway : opérations à classer, justificatifs manquants.

Écarté : TVA et comptabilité (gérées par Hiway), rémunération conseillée par Hiway (l'Optimisation
tient compte du foyer), solde bancaire, devis et clients.

## Opérations du compte : petits ajouts

- Ajouter « Repas au travail » aux catégories par défaut.
- Éventuellement : séparer « Téléphone et internet » des Abonnements ; ajouter « Noël ».
- Bandeau « Aussi à classer » : ne plus signaler les années passées.
- Règles de classement avec conditions de montant ou de jour de la semaine. Exemple : boulangerie,
  moins de 3 € → Courses ; en semaine → Repas au travail.

## Plus utile

1. **Virements d'épargne** : rattacher les « VIR PERM » vers les comptes d'épargne à la répartition de
   l'épargne, pour qu'elle suive les montants réellement versés et non plus les montants prévus.
   Prérequis : lister quels libellés de virement sont de l'épargne, et vers quel support.
2. **Paiements récurrents** : détecter les prélèvements qui reviennent chaque mois (forfaits mobiles,
   alarme, streaming…), signaler les hausses de prix et les abonnements oubliés ou en double.
3. **Alerte de dépassement** : notification quand une catégorie dépasse son budget du mois (la cloche de
   notifications existe déjà).
4. **Rappel d'import** : rappel en début de mois si aucun relevé n'a été importé depuis plus de 30 jours.

## Plus tard, peut-être

- Récupérer les opérations automatiquement auprès de la banque via un agrégateur, sans export OFX.
  Contreparties : compte chez un tiers, consentement à renouveler tous les 90 jours, données bancaires
  confiées à un prestataire. Seulement si l'import manuel devient pénible.
