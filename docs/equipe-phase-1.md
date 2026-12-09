# Phase 1 — Rôles et répartition des modules

> **À relire depuis l'arrivée du BRD.** Cette répartition a été écrite avant
> la lecture de `docs/Kashvi-BRD-v1.0.pdf`. Les huit modules ci-dessous
> couvrent le socle, mais le BRD en ajoute trois que personne ne porte encore :
> les **sets et pièces libres** (R27-R30), les **réserves et retouches**
> (R31-R34) et la **liste d'ancienneté** (R35-R37). Il ajoute aussi les
> **commandes fournisseur** (R14-R16) au module réception. À répartir au
> prochain point d'équipe.

> Équipe de 3 personnes, avec séparation front / back.
> Remplacer A, B et C par les prénoms réels dans le tableau ci-dessous.

| Code | Nom | Rôle |
| ---- | --- | ---- |
| A    | _à compléter_ | Lead technique — données & référentiels (backend) |
| B    | _à compléter_ | Backend — flux de stock & intégrations |
| C    | _à compléter_ | Frontend — interface React & temps réel côté client |

---

## 1. Les trois rôles

### A — Lead technique, données & référentiels (backend)

**Responsable de :** le schéma PostgreSQL et les migrations, les conventions de
code backend, la cohérence du modèle de données, l'infrastructure locale
(Docker Compose, Postgres, Redis), la CI.

**Décide en dernier ressort sur :** le schéma de base de données, les règles de
cohérence du stock, le découpage des migrations.

**Ne fait pas :** les écrans React, les imports de fichiers.

### B — Backend, flux de stock & intégrations

**Responsable de :** les modules qui écrivent des mouvements de stock
(réception, transferts, inventaires), l'import de données, et la publication
des événements temps réel côté serveur (Redis pub/sub → SSE/WebSocket).

**Décide en dernier ressort sur :** les règles métier des flux (statuts d'un
bon de réception, d'un transfert, d'un comptage), le format des fichiers
d'import.

**Ne fait pas :** le schéma de base (il le consomme et demande les évolutions à A).

### C — Frontend, interface & temps réel côté client

**Responsable de :** tous les écrans React, le socle d'interface (layout,
navigation, composants de table/formulaire réutilisables), la couche d'accès
aux données côté client (cache, invalidations), le branchement des mises à jour
en direct sur l'interface.

**Décide en dernier ressort sur :** l'architecture front, les conventions de
composants, l'ergonomie des écrans.

**Droit de veto sur :** la forme des payloads d'API — si une réponse oblige
l'interface à faire 4 appels pour afficher une ligne, C peut la refuser.

---

## 2. Répartition des 8 modules

Chaque module a un **responsable back** (schéma + API + règles) et un
**responsable front** (écrans). Le responsable back est le propriétaire du
module : c'est lui qui répond des questions dessus.

| # | Module | Back | Front | Dépend de |
| - | ------ | ---- | ----- | --------- |
| 1 | **Organisation** — sites/dépôts, zones et emplacements, utilisateurs, rôles et permissions, unités de mesure | **A** | C | — |
| 2 | **Base de données articles** — fiche article (SKU, désignation, catégorie, unité, code-barres, seuils, statut), recherche et filtres | **A** | C | 1 |
| 3 | **Grand livre** — journal append-only des mouvements de stock ; le stock courant est un agrégat de ce journal | **A** | C | 1, 2 |
| 4 | **Réception** — bon de réception, lignes, quantités reçues, validation qui écrit au grand livre | **B** | C | 3 |
| 5 | **Transferts** — déplacement entre dépôts/emplacements, état « en transit », double écriture au grand livre | **B** | C | 3 |
| 6 | **Inventaires** — comptage physique, calcul des écarts, ajustements écrits au grand livre | **B** | C | 3 |
| 7 | **Chargement des données** — import CSV/Excel des articles et du stock initial, validation, rapport d'erreurs, reprise idempotente | **B** | **B** | 2, 3 |
| 8 | **Mises à jour en direct** — diffusion des changements de stock : Redis pub/sub côté serveur, SSE/WebSocket, rafraîchissement de l'interface | **B** (serveur) | **C** (client) | 3 |

**Deux écarts volontaires à la règle front/back :**

- **Module 7 (chargement des données)** : B fait aussi l'écran. C'est un outil
  interne (déposer un fichier, lire un rapport d'erreurs), il ne demande pas de
  travail d'interface et cela désengorge C.
- **Module 8** : coupé en deux, le serveur pour B, le client pour C. A fournit
  et configure Redis (déjà en place dans `docker-compose.yml`).

---

## 3. Séquencement en trois jalons

Les dépendances imposent l'ordre : rien ne peut écrire au grand livre avant que
le grand livre existe.

### Jalon 1 — Le socle

| A | B | C |
| - | - | - |
| Modules 1, 2, 3 : schéma, migrations, API de lecture/écriture | Prépare le module 4 contre le schéma de A ; écrit les jeux de données de test | Socle d'interface : layout, navigation, `DataTable`, formulaires, couche de requêtes ; écrans organisation et articles |

**Sortie de jalon :** on peut créer un dépôt, un article, et voir une ligne
apparaître dans le grand livre via l'API.

### Jalon 2 — Les flux

| A | B | C |
| - | - | - |
| Soldes de stock (table ou vue matérialisée), index et performances, revue des PR de B | Modules 4, 5, 6 | Écrans réception, transferts, inventaires |

**Sortie de jalon :** les trois flux écrivent au grand livre et le stock
affiché est juste.

### Jalon 3 — Volume et temps réel

| A | B | C |
| - | - | - |
| Tenue du grand livre sous volume, reprise après import massif | Module 7 (import + son écran), module 8 côté serveur | Module 8 côté client, finition des écrans |

**Sortie de jalon :** un import de plusieurs milliers de lignes passe, et deux
navigateurs ouverts voient le même stock bouger en direct.

---

## 4. Les points de contact entre les trois

Ce sont les endroits où un membre bloque les autres. Ils se traitent en amont,
pas au moment du blocage.

| Interface | Qui écrit | Qui valide | Quand |
| --------- | --------- | ---------- | ----- |
| Schéma PostgreSQL et migrations | A | B (il écrit dedans) | Avant le début du jalon |
| Contrat d'API (routes, payloads) | A et B | C | Avant que C commence l'écran correspondant |
| Format des événements temps réel | B | C | Début du jalon 3 |
| Format des fichiers d'import | B | A (contraintes de données) | Début du jalon 3 |

**Règle pratique :** le contrat d'API d'un module est écrit et validé avant que
l'écran correspondant soit commencé. C ne travaille jamais contre une API qui
n'existe pas encore — s'il faut avancer en parallèle, B livre d'abord les
routes avec des réponses vides mais au bon format.

---

## 5. Règles de travail

- **Branches :** une branche par module (`feat/reception`, `feat/grand-livre`).
- **Revue croisée :** A et B relisent mutuellement le backend. Les PR de C sont
  relues par A. Personne ne fusionne sa propre PR.
- **Définition de « terminé »** pour un module :
  1. migration livrée et rejouable depuis une base vide (`npm run db:reset`) ;
  2. API couverte par au moins un test d'intégration qui passe par la base ;
  3. contrat d'API écrit dans `docs/` ;
  4. écran branché sur l'API réelle, sans données simulées ;
  5. PR relue et fusionnée.
- **Point d'équipe :** 15 minutes en début de journée, et une revue de fin de
  jalon où l'on vérifie les sorties de jalon ci-dessus avant d'enchaîner.

---

## 6. Les deux risques de cette répartition

**C est le goulot d'étranglement.** Un seul frontend pour sept écrans face à
deux backends. Ce qui le contient : le socle de composants construit au jalon 1
et réutilisé ensuite, l'écran d'import confié à B, et aucune recherche
graphique en phase 1 — les écrans sont fonctionnels, pas finis.

**Le grand livre est un point de passage unique.** Les modules 4, 5, 6 et 8 en
dépendent tous. S'il glisse, tout glisse. Il est donc au jalon 1 et porté par A,
qui tient déjà le schéma ; et il est figé à la fin du jalon 1 — toute évolution
ensuite passe par une migration additive, jamais par une reprise du modèle.
