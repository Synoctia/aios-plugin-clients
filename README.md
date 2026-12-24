# Clients

Un suivi commercial pour les indépendants dans [SMART AIOS](https://github.com/thomrichard/aios-V2). Retrouve qui relancer, les devis en attente et les montants à encaisser. Les fiches restent en Markdown dans ton AIOS.

### [Nouveautés de la version 0.2.0](CHANGELOG.md)

Depuis une fiche client, ouvre **Projets liés** pour créer un projet dans [Projets+ 0.22.0](https://github.com/Synoctia/aios-plugin-projet-plus) ou plus récent. Le client et le domaine sont présélectionnés.

## Installation par ton agent

> Installe le plugin Clients depuis https://github.com/Synoctia/aios-plugin-clients en suivant PLUGIN.md.

L’installateur ajoute le plugin au catalogue et active les skills. Interface 1.2.1 ou 1.3.0 est nécessaire. Projets+ est facultatif.

## Référencement manuel

Le fichier `plugins/catalogue.json` indique à l’agent où télécharger les plugins. Ajoute cet objet au tableau `plugins` sans remplacer les autres entrées ni créer de doublon.

```json
{
  "nom": "clients",
  "titre": "Clients",
  "description": "Suivre les clients, les devis et les règlements.",
  "poids": "50 Ko",
  "depot": "Synoctia/aios-plugin-clients",
  "version": "0.2.0",
  "signes": [],
  "requiert": ["interface"]
}
```

Demande ensuite à ton agent « Installe Clients et termine son activation selon PLUGIN.md. »

[Guide](GUIDE.md) · [Installation et restauration](PLUGIN.md) · [Licence MIT](LICENSE)
