# Modèle de données — Kashvi Apparel Retail

> D'après le BRD LV/DEL/BRD/2026-115 v1.0.
> Source de vérité : [`prisma/schema.prisma`](../prisma/schema.prisma).
> Les noms de tables et de colonnes sont en `snake_case` côté base, pour que le
> SQL écrit à la main reste lisible.

## Le principe du catalogue

Le BRD définit le SKU en une phrase : *« one style in one colour and one size »*.
Le modèle la suit à la lettre.

```
Style         KRT-1042, "Cotton Kurta Straight", catégorie Kurta, saison FEST26,
              fournisseur, tissu
  └ StyleColor   KRT-1042 + Maroon  -> porte le MRP (règle 4) et la date de
                 première réception (règle 2)
      └ Sku        KRT-1042 + Maroon + M  -> l'unité de stock, avec son code
                   et son code-barres
```

Ce qui est en base après le chargement du fichier client : **1 144 styles**,
2 386 style-couleurs, **4 798 SKU** — l'ordre de grandeur annoncé par le BRD
(« around 1,200 styles... close to 4,800 SKUs »).

| Modèle | Table | Rôle |
| ------ | ----- | ---- |
| `Style` | `style` | Le produit : code, nom, catégorie, tissu, fournisseur, saison, retiré ou non (R5, R8) |
| `StyleColor` | `style_color` | Un style dans une couleur : MRP, première réception |
| `Sku` | `sku` | Style + couleur + taille : l'unité de stock |
| `Color`, `Size` | `color`, `size` | Les deux axes de variante |
| `Category` | `category` | Catégorie, segment ethnique/décontracté, seuil d'ancienneté (règle 8) |
| `Season`, `Supplier` | `season`, `supplier` | Saison (pilote l'ancienneté) et fournisseur |

Les tailles gardent leur famille dans `size.kind` : `LETTER` (S à XXL),
`NUMERIC` (38 à 44), `FREE`. Les fusionner est un point ouvert du BRD.

## Les sept sites

Cinq magasins à Indore, un magasin d'usine à Dewas Naka, un entrepôt à Palda.
Les codes sont ceux des colonnes du fichier client.

| Code | Nom | `kind` |
| ---- | --- | ------ |
| `S1` à `S5` | Store S1 … Store S5 — **noms réels à confirmer** | `STORE` |
| `OUT` | Dewas Naka Outlet | `OUTLET` |
| `GDN` | Palda Godown, 27 Palda Industrial Area, Indore 452020 | `GODOWN` |

Le BRD ne nomme que deux magasins (Rajwada, le premier, et Vijay Nagar, visité)
et ne dit pas lesquels sont `S1` à `S5` : c'est la question Q1 du
[journal de décisions](journal-decisions.md).

Un `Rack` appartient à un site : les magasins comptent un rack par jour à
l'ouverture (R23). Aucune liste de racks n'est fournie, la table est vide.

## Les utilisateurs

Les six rôles du BRD 6, dans `StaffRole` : `ADMINISTRATOR`, `GODOWN_INCHARGE`,
`MERCHANDISER`, `STORE_MANAGER`, `STORE_STAFF`, `VIEWER`.

Un utilisateur est rattaché à **un ou plusieurs sites** (`user_site`) : il voit
le stock partout mais n'agit que sur ses sites (R1, R2). Un départ se traite par
`is_active = false` le jour même (R4, règle 10).

Les comptes en base sont les personnes nommées dans le BRD — Nikhil Jain
(administrateur), Farukh Sheikh (entrepôt), Pooja Solanki (merchandising),
Dinesh Agrawal (lecture seule) — plus un compte par magasin et les adjoints
annoncés. Les ~35 comptes de personnel de vente ne sont pas créés : le client
n'a fourni aucun nom.

## Le grand livre

`StockMovement` / `stock_movement` : journal en ajout seul, une ligne par
modification. Voir [`grand-livre.md`](grand-livre.md).

## Les documents de travail

| Modèle | Table | Exigences |
| ------ | ----- | --------- |
| `PurchaseOrder` + `PurchaseOrderLine` | `purchase_order`, `purchase_order_line` | R14 à R16 : commande, réception partielle, pas de réception au-delà du commandé |
| `Receipt` + `ReceiptLine` | `receipt`, `receipt_line` | R17 : numéro de challan et saison sur chaque ligne |
| `Transfer` + `TransferLine` | `transfer`, `transfer_line` | R18 à R20 : expédié puis reçu, quantité réellement arrivée, note de manque (règle 5) |
| `StockCount` + `StockCountLine` | `stock_count`, `stock_count_line` | R23 à R25 : comptage par rack, le compteur ne voit pas le chiffre système, approbation avec motif |
| `Hold` | `hold` | R31 à R33 : réserve client de 3 jours, une prolongation de 2 jours |
| `SetDefinition` + `SetRatioLine` | `set_definition`, `set_ratio_line` | R27 à R29 : un set est un ratio de tailles, pas une unité de stock (règle 1) |

Ces documents sont **modifiables tant qu'ils sont en brouillon** : ce sont des
intentions. Leur validation écrit au grand livre, et cette écriture-là est
définitive. D'où les deux régimes dans la même base.

`StockCountLine` garde `counted_quantity` **et** `system_quantity` : sans la
seconde, figée à la soumission, l'écart ne serait plus explicable plus tard.

## Le chargement des données

`ImportBatch` + `ImportRow` : un lot par chargement, et **une ligne de rapport
par ligne du fichier** (R39). Voir
[`chargement-donnees.md`](chargement-donnees.md).

## Mise en place

```bash
npm run db:up       # PostgreSQL + Redis
npm run db:deploy   # migrations
npm run db:seed     # référentiels : sites, comptes, saisons, fournisseurs,
                    # catégories, tailles, couleurs
npm run db:load     # catalogue et stock d'ouverture, depuis le fichier client
```

`db:seed` et `db:load` sont rejouables : le premier écrit en `upsert`, le second
reconnaît un fichier déjà chargé.
