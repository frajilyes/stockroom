# API des mouvements de stock

> Adresses imposées par l'annexe A.3 du BRD. Le reste de la conception est
> celui de l'équipe.
> Code : [`server/`](../server). Contrôles : `npm run api:check`.

```bash
npm run api:start     # http://localhost:3001/api/v1
npm run api:dev       # avec rechargement
npm run api:check     # 51 contrôles de bout en bout
```

## Le principe

**Aucune route n'écrase une quantité.** Chaque modification ajoute une ligne au
grand livre, portant le SKU, le site, la quantité signée et l'horodatage. Le
stock n'est stocké nulle part : il est calculé en additionnant les mouvements.

Toutes les écritures passent par les fonctions SQL `record_stock_movement`,
`record_stock_transfer` et `reverse_stock_movement`. L'API ne fait **jamais**
d'`INSERT` dans `stock_movement`. Conséquence : les règles R9 à R13 tiennent même
si demain un autre programme attaque la base — elles ne sont pas dans le code
Node, elles sont dans PostgreSQL.

Convention de signe, celle du journal : une vente ou une sortie se saisit en
**quantité négative** (`-3`), une entrée en positive.

## Authentification

`POST /api/v1/auth/login` → `{ token, user }`. Le jeton est un JWT HS256 de 8
heures, à passer en `Authorization: Bearer <token>`. Les mots de passe sont
stockés en scrypt (BRD section 10) ; une adresse inconnue, un mot de passe faux
et un compte désactivé donnent la même réponse 401.

Le jeton porte l'entreprise et les sites de la personne. Deux règles en découlent :

- **Lecture** : tous les sites de son entreprise (R2). Un enregistrement d'une
  autre entreprise répond `404`, jamais `403` (annexe A.2, acceptation 1).
- **Écriture** : seulement ses sites (R2). Exception assumée : l'approbation
  d'un comptage par l'entrepôt ou un administrateur, que la règle 6 leur confie
  précisément pour les écarts qui dépassent le magasin.

Comptes de test créés par `npm run db:seed`, mot de passe `SEED_PASSWORD`
(`Kashvi@2026` par défaut, **développement seulement**) :

| Rôle | Adresse |
| ---- | ------- |
| `ADMINISTRATOR` | `nikhil.jain@kashvi.example` |
| `GODOWN_INCHARGE` | `farukh.sheikh@kashvi.example` |
| `MERCHANDISER` | `pooja.solanki@kashvi.example` |
| `STORE_MANAGER` | `manager.s1@kashvi.example` … `manager.out@kashvi.example` |
| `STORE_STAFF` | `vente.s1@kashvi.example` |
| `VIEWER` | `dinesh.agrawal@kashvi.example` |

## Les adresses

### Imposées par l'annexe A.3

| Méthode | Adresse | Rôle |
| ------- | ------- | ---- |
| `GET` | `/api/v1/health` | public |
| `POST` | `/api/v1/auth/login` | public |
| `GET` | `/api/v1/products?search=` | tous |
| `GET` | `/api/v1/stock?productId=` | tous |
| `POST` | `/api/v1/receipts` | entrepôt, responsable, admin |
| `POST` | `/api/v1/transfers` | entrepôt, responsable, admin |
| `POST` | `/api/v1/transfers/{id}/receive` | responsable, entrepôt, admin |
| `POST` | `/api/v1/counts` | vente et au-dessus |
| `POST` | `/api/v1/counts/{id}/approve` | responsable (≤ 2 pièces), entrepôt, admin |

### Ajoutées par l'équipe

| Méthode | Adresse | À quoi ça sert |
| ------- | ------- | -------------- |
| `GET` | `/api/v1/auth/me` | le compte et ses sites |
| `GET` | `/api/v1/products/{id}` | un style, ses couleurs, ses tailles, ses sets |
| `GET` | `/api/v1/stock/card?skuId=&siteId=` | fiche de stock avec solde courant (R12) |
| `POST` | `/api/v1/movements` | vente du jour, ajustement manuel |
| `POST` | `/api/v1/movements/{id}/reverse` | correction par écriture inverse (R10) |
| `GET` | `/api/v1/movements` | le journal, filtrable |
| `POST` | `/api/v1/purchase-orders` | commande fournisseur (R14) |
| `GET` | `/api/v1/transfers` | suivi, dont ce qui est en transit |
| `GET` | `/api/v1/counts/{id}` | les écarts, pour celui qui approuve |

## La grille de stock

`GET /api/v1/stock?productId=<styleId>` renvoie les couleurs contre les tailles,
une colonne par site — l'écran que le personnel de vente regarde toute la
journée (R7). Trois chiffres par case, qui ne disent pas la même chose :

| Champ | Sens |
| ----- | ---- |
| `onHand` | somme des mouvements : ce qui est physiquement là |
| `held` | pièces réservées pour un client (R31) |
| `available` | `onHand − held` : le seul chiffre qu'on puisse promettre (R32) |

`inTransit` compte les pièces parties mais pas encore reçues : elles ne sont à
aucun site (R19).

## Les règles que l'API refuse d'enfreindre

| Tentative | Réponse | Règle |
| --------- | ------- | ----- |
| Faire descendre le stock sous zéro | `422` | R11 |
| Recevoir plus que la quantité commandée | `422` | R16 |
| Recevoir un transfert deux fois | `409` | acceptation 6 |
| Clore un transfert avec un manque > 1 pour 50, sans note | `422` | règle 5 |
| Approuver un écart > 2 pièces en tant que responsable de magasin | `403` | règle 6, acceptation 9 |
| Approuver un écart sans motif | `422` | R25 |
| Ajustement > 20 pièces ou > 25 000 Rs sans être administrateur | `403` | règle 7 |
| Motif « OTHER » sans note | `422` | règle 9 |
| Modifier ou supprimer une écriture | aucune route ne le permet | R9, R10 |
| Agir sur un site auquel on n'est pas rattaché | `403` | R2 |
| Lire un enregistrement d'une autre entreprise | `404` | annexe A.2 |
| Transfert direct entre deux magasins | `422` | point ouvert 2, non tranché |

Les refus venant de la base (stock négatif, signe, note) arrivent en SQLSTATE
dans une erreur Prisma `P2010` ; le gestionnaire les traduit en `422` ou `409`
avec le message de PostgreSQL. Sans cette traduction, une règle métier
ressortirait en `500` et l'appelant croirait à une panne.

## Deux cas qui méritent un mot

**Le transfert en deux temps.** `POST /transfers` n'écrit que la sortie
(`TRANSFER_OUT`). L'entrée n'est écrite qu'à la réception, pour ce qui est
**réellement** arrivé. Entre les deux, le grand livre montre des pièces sorties
sans contrepartie : c'est exactement la définition du transit (R19). Un manque
reste donc en transit, visible, jusqu'à ce que quelqu'un le traite — le
transfert reste au statut `RECEIVED` au lieu de `CLOSED`.

**Les 50 saisies simultanées.** `record_stock_movement` prend un verrou
consultatif sur le couple (SKU, site) avant d'écrire et de vérifier le solde.
Le contrôle lance 50 ventes en parallèle sur un SKU à 50 pièces : les 50 sont
acceptées et le stock finit à 0, sans qu'aucune se perde (R13, acceptation 3).

## Ce qui n'est pas encore là

- **Les réserves et les retouches** (R31-R34) : le modèle existe et
  `available` les retire déjà du calcul, mais aucune route ne les pose.
- **La liste d'ancienneté** (R35-R37) : les données nécessaires sont en base
  (`first_receipt_at`, `ageing_days` par catégorie).
- **Les mises à jour en direct** (BRD section 10) : Redis tourne, rien ne
  publie encore. Socket.io et BullMQ sont imposés par l'annexe A.1.
- **La définition des sets** : les ratios se créent aujourd'hui en base, pas par
  l'API. Les recevoir et les transférer, en revanche, marche (R28).
- **Les ventes quotidiennes en lot** : `POST /movements` les prend une par une.
  Comment elles arrivent depuis l'ancien programme de caisse est le point
  ouvert 3 du BRD.
