---
name: clients
description: Suivre les clients, les devis et les règlements.
contrat: 1
requiert: [interface]
menu: Clients
icone: <circle cx="7" cy="6" r="3"/><path d="M1 17v-2a6 4 0 0 1 12 0v2M14 3a3 3 0 0 1 0 6M15 11q4 1 4 6"/>
---
# Clients

## Brancher

Travaille avec le compte propriétaire, dans un AIOS sauvegardé, sans élévation. Vérifie le contrat 1, Interface 1.2.1 ou 1.3.0 configurée, Git, Python 3.10+ et Node 18+. Sous Windows, utilise un dossier local NTFS. Sur un AIOS fraîchement cloné, vérifie les jonctions .agents/skills et .claude/skills avec le vérificateur du socle. Si Git a créé les fichiers texte « ../skills », lance `bash systeme/scripts/liens.sh` dans Git Bash avant de continuer. Le compte qui exécute Interface doit pouvoir appeler `python.exe` sous Windows ou `python3` sous Linux.

Depuis la racine de l’AIOS, clone la version choisie dans un dossier temporaire. Si le catalogue vient de télécharger exactement cette version, utilise son `plugins/clients/installer.py` pour la première activation.

Sous Linux avec Bash

```bash
travail="$(mktemp -d)"
git clone --branch v0.2.0 --depth 1 https://github.com/Synoctia/aios-plugin-clients.git "$travail/clients"
outil="$travail/clients/installer.py"
python3 -I -B "$outil" diagnostic --root .
```

Sous Windows avec PowerShell

```powershell
$travail = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
git clone --branch v0.2.0 --depth 1 https://github.com/Synoctia/aios-plugin-clients.git "$travail"
$outil = Join-Path $travail "installer.py"
python -I -B "$outil" diagnostic --root .
```

Pour la suite, remplace `python3` par `python` sous Windows. Arrête-toi si une commande échoue.

1. Utilise le domaine `clients` s’il existe. Sinon, propose les domaines existants et ajoute `--domaine NOM` à la commande d’installation. Ne déplace aucune fiche.
2. Arrête Interface avec son gestionnaire habituel. Exécute `python3 -I -B "$outil" installer --root .` ou `maj` si Clients est actif. Note le nom de sauvegarde.
3. Vérifie avec `python3 -I -B "$outil" verifier --root .`, `python3 systeme/scripts/plugins.py liste` et `python3 systeme/scripts/index.py --check`. Le catalogue doit contenir une seule entrée Clients.
4. Redémarre Interface. Vérifie la liste dans Clients et les entrées de `creer-client` et `suivi-client` dans `skills/_index.md`. Interface 1.2.1 peut omettre les liens de dossiers dans Système → Skills. Il peut falloir une nouvelle session d’agent.

## Mettre à jour

L’activation ajoute une entrée dans `plugins/catalogue.json` et déclare le type client et ses champs uniquement dans « Ce workspace » de `systeme/metadonnees.md`. Les dossiers `skills/creer-client` et `skills/suivi-client` pointent chacun vers `plugins/clients/skills/<nom>` par un lien symbolique relatif sous Linux ou une jonction NTFS sous Windows. Les guides et les scripts restent ensemble dans le plugin. L’index est régénéré. Les scripts du socle et le code d’Interface restent intacts.


Utilise le script du clone externe avec Interface arrêtée. Pour une mise à jour, clone le nouveau tag puis utilise `maj --root .`. Le téléchargement par le socle seul ne gère ni l’activation ni le retour arrière.

## Débrancher

Avec le script externe et Interface arrêtée, lance `retirer --root .`. Pour retrouver la version sauvegardée, utilise `restaurer --root . --sauvegarde NOM`. Un retour à l’état précédant la première installation retire l’activation.

Lors de la mise à jour depuis 0.1.0, les anciens guides copiés sont remplacés par ces liens uniquement si leur contenu est intact. Un guide modifié ou un lien inattendu interrompt la migration. Les fichiers `feedback.md` sont conservés. En cas de restauration de la version 0.1.0, les guides redeviennent des copies pour rester compatibles avec son vérificateur.

Les sauvegardes locales du code vivent dans `.git/clients/versions/`. Les fiches, la déclaration de leurs champs et le choix de domaine restent en place lors du retrait. Le retrait enlève les deux skills et conserve leurs éventuels retours. Le catalogue retrouve son entrée d’origine si elle existait. Sauvegarde séparément l’AIOS, les PDF et les projets. Voir le [guide](GUIDE.md).
