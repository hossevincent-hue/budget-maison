# Budget maison

Application web de suivi du budget familial : dépenses par famille, trésorerie, abonnements, prévisions, import de relevés et rapprochement bancaire. Pages statiques, sans étape de compilation, données dans Firestore.

## Ce que ce dépôt ne contient pas

- **La configuration Firebase.** L'application la demande au premier lancement et la garde sur l'appareil. « Réglages > Copier le lien d'installation » sert à équiper un autre appareil ; ce lien est à garder pour vous.
- **L'adresse autorisée.** Elle figure uniquement dans les règles publiées dans la console Firebase. `firestore.rules` contient `ADRESSE_MAIL` à la place.
- **Des données bancaires.** Les relevés sont lus dans le navigateur ; seules les opérations validées partent dans Firestore. N'ajoutez jamais de relevé dans ce dépôt.

## Mise en place

1. Firebase > Authentication : activer « Adresse e-mail/Mot de passe », ajouter votre utilisateur, puis désactiver la création de compte dans Paramètres > Actions des utilisateurs.
2. Firebase > Firestore > Règles : coller `firestore.rules` avec votre adresse, publier.
3. GitHub > Settings > Pages : branche `main`, dossier racine.
4. Ouvrir le site, coller le bloc `firebaseConfig`, se connecter, confirmer son adresse par mail.

## Organisation

- `js/calc.js` : montants en centimes, échéances, cumuls, trésorerie, rapprochement
- `js/import.js` : lecture CSV, OFX, QIF et PDF
- `js/store.js` : connexion, Firestore et fichiers joints
- `js/documents.js` : photos et PDF de la bibliothèque
- `alertes/` : script Google qui envoie les alertes par mail
- `js/app.js` : écrans
- `vendor/` : SDK Firebase, pdf.js et polices, hébergés ici pour ne dépendre d'aucun autre site
