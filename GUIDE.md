# Prendre en main Clients

1. Dans **Clients**, clique sur **Nouveau client**. Un nom suffit. Ajoute un interlocuteur et une première note si tu les connais.
2. Indique une prochaine action et une date. **À relancer** regroupe les rappels du jour et ceux en retard. Aucun message ne part automatiquement.
3. Donne un objet et un montant à l’affaire. Quand ton devis est prêt, saisis sa référence et sélectionne son PDF dans l’AIOS. Clique sur **Devis sans réponse** pour retrouver les devis envoyés. Un devis accepté termine la relance commerciale.
4. Dans **Facturation**, note les sommes à facturer et les factures émises par ton logiciel habituel. Le champ **Déjà reçu** contient le cumul des paiements. **À traiter** masque les lignes soldées. Le rappel tombe le lendemain de l’échéance ou à la date reportée. Un report conserve la date d’échéance.
5. Pour la mission suivante, choisis **Nouvelle affaire** après avoir enregistré la fin de la précédente. L’historique et les impayés restent disponibles.

Les trois indicateurs filtrent la liste. Une recherche affine la sélection. Le CSV exporte les lignes visibles. Le montant potentiel correspond aux affaires ouvertes, hors archives.

## Associer un PDF

Dans la fiche client, déplie **Devis** ou **Facturation**. Le champ **PDF dans l’AIOS** propose les PDF présents dans `domaines/`, `projets/` et `outbox/`. Seul le chemin est enregistré. Si tu déplaces un fichier, rouvre la fiche et sélectionne son nouvel emplacement.

## Avec un agent

- `/creer-client` prépare une fiche et signale les doublons possibles.
- `/suivi-client` répond aux questions sur les devis, les relances et les règlements. Pour une modification, vérifie l’aperçu avant de confirmer. « Je viens de recevoir 200 € » ajoute un versement au cumul existant.

## Projets et sauvegardes

Avec Projets+, active l’édition du projet puis utilise **Projets liés** dans la fiche pour associer un projet existant. À partir de Projets+ 0.22.0, ouvre une fiche client enregistrée et choisis **Créer un projet** dans **Projets liés**. Vérifie le client présélectionné et le domaine d’activité proposé par le carnet. Tu peux changer ce domaine avant de confirmer dans Projets+. Avec une version antérieure, crée le projet dans Projets+ et associe-le ensuite. Une fiche client peut référencer plusieurs projets. Le lien est conservé si Projets+ est absent. Le lien sous le titre du projet ouvre la fiche client. Sans Projets+, les références existantes restent consultables.

Les fiches vivent dans `domaines/<domaine>/<identifiant>/<identifiant>.md`. Conserve la structure des tableaux et réserve la section **Notes libres** à tes ajouts manuels. Les archives restent consultables.

**Sauvegardes** exporte une copie JSON complète du registre, y compris les archives et l’historique. Une restauration remplace les fiches après aperçu et confirmation. Tu peux revenir à l’état précédant le dernier remplacement. Les documents et les projets restent à sauvegarder avec l’AIOS. Le registre est limité à 900 000 octets en JSON. Conserve les pièces jointes dans des fichiers séparés.
