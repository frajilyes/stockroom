# Grand livre de stock

> BRD LV/DEL/BRD/2026-115, section 7.3.
> M. Jain, cité dans le BRD : *« No more pencil corrections. »*

Quatre exigences commandent tout ce qui suit :

| Réf | Exigence |
| --- | -------- |
| R9 | Le stock ne change que par une transaction enregistrée. Aucun écran ne peut écraser une quantité. |
| R10 | Chaque transaction porte l'article, le site, la quantité, le type, le motif, l'utilisateur et l'heure, et ne peut plus être modifiée. Les corrections passent par une écriture inverse. |
| R11 | Le stock ne peut jamais passer sous zéro. |
| R13 | Deux personnes travaillant sur le même article en même temps ne doivent pas perdre leurs écritures. |

Donc : **chaque modification ajoute une ligne** portant le SKU, le site, la
quantité signée et l'horodatage. Le stock n'est stocké nulle part, il est
**calculé en additionnant les mouvements**.

| Fichier | Rôle |
| ------- | ---- |
| [`prisma/schema.prisma`](../prisma/schema.prisma) | Modèle `StockMovement` |
| `prisma/migrations/*_grand_livre_ajout_seul/` | Triggers, contraintes, vues, fonctions |
| [`prisma/checks/grand-livre.sql`](../prisma/checks/grand-livre.sql) | 14 vérifications (`npm run db:check`) |

## Le journal

```
stock_movement
  id              ordre d'enregistrement (bigint, jamais réutilisé)
  company_id      l'entreprise (annexe A.2)
  occurred_at     horodatage du fait réel
  recorded_at     horodatage de l'écriture
  sku_id          style + couleur + taille concernés
  site_id         le site concerné
  kind            OPENING | RECEIPT | TRANSFER_OUT | TRANSFER_IN | SOLD
                  | COUNT_ADJUSTMENT | CORRECTION
  quantity        delta signé : > 0 entre, < 0 sort — jamais un état
  reason          liste fermée (règle 9) ; « OTHER » exige une note
  document_ref    GRN-…, TR-…, CNT-…, LOAD-…
  reverses_id     le mouvement annulé, pour les corrections
  recorded_by_id  l'utilisateur ; recorded_by_db garde l'utilisateur PostgreSQL
```

Deux horodatages, parce qu'ils diffèrent : au chargement du fichier client, le
fait est daté de la première réception (parfois 2024) alors que l'écriture a eu
lieu aujourd'hui. Les calculs de stock s'appuient sur `occurred_at`.

`SOLD` existe parce que la facturation reste sur l'ancien programme jusqu'au
nouvel exercice : le stock est réduit par une entrée quotidienne des ventes
(BRD 5.2). Comment ces ventes arrivent est le point ouvert 3.

## Écrire

Un seul chemin, la fonction SQL — jamais un `INSERT` direct :

```sql
SELECT record_stock_movement(
  p_sku_id       => '…',
  p_site_id      => '…',
  p_kind         => 'RECEIPT',
  p_quantity     => 8,
  p_document_ref => 'GRN-2026-001'
);
```

Elle déduit l'entreprise du SKU, refuse un site d'une autre entreprise, prend un
verrou consultatif sur le couple (SKU, site) — c'est la réponse à R13 —, écrit,
puis vérifie que le stock n'est pas devenu négatif (R11).

Un transfert écrit **deux lignes** sous la même référence : sortie négative à
l'origine, entrée positive à la destination.

```sql
SELECT record_stock_transfer(:sku, :origine, :destination, 5, 'TR-2026-001');
```

## Corriger

Pas de correction sur place. On ajoute l'inverse :

```sql
SELECT reverse_stock_movement(42, 'Quantité saisie en double');
```

Une ligne `CORRECTION` de quantité opposée pointe vers la 42. Les deux restent
visibles. Un mouvement ne s'annule qu'une fois, et une annulation qui rendrait
le stock négatif est refusée — les pièces sont déjà parties, c'est un écart de
comptage, pas une erreur de saisie.

## Lire le stock

```sql
-- stock physique par SKU et par site
SELECT * FROM stock_on_hand;

-- la grille que le personnel de vente regarde toute la journée (R7)
SELECT color_name, size_code, site_code, quantity
FROM stock_on_hand_detail
WHERE style_code = 'DRS-3860'
ORDER BY color_name, size_sort_order, site_code;

-- tous sites confondus
SELECT * FROM stock_on_hand_by_sku;

-- valeur unique, et stock à une date passée (R35, acceptation 8)
SELECT stock_now(:sku, :site);
SELECT stock_at(:sku, :site, '2026-09-30 18:00+05:30');
```

**`on_hand`, pas `available`.** Une pièce réservée pour un client ou partie chez
le tailleur est physiquement là mais n'est pas disponible (R32). Le disponible
retirera les réserves quand le module sera livré ; ces vues ne le font pas
encore.

Ces vues ne sont pas déclarées dans `schema.prisma` : elles se lisent avec
`prisma.$queryRaw`. Prisma Migrate les laisse en place.

## Ce que la base refuse

| Tentative | Résultat |
| --------- | -------- |
| `UPDATE` ou `DELETE` sur `stock_movement` | Trigger `stock_movement_ajout_seul` |
| `TRUNCATE stock_movement` | Trigger de troncature |
| Une sortie plus grande que le stock | Contrôle R11 dans `record_stock_movement` |
| Réception, entrée ou ouverture négative | Contrainte `stock_movement_signe_coherent` |
| Vente ou sortie positive | La même contrainte |
| Quantité 0 | Contrainte `stock_movement_quantity_non_nulle` |
| Motif « OTHER » sans note | Contrainte `stock_movement_motif_autre_note` |
| `CORRECTION` écrite à la main | Refus de `record_stock_movement` |
| Annuler deux fois le même mouvement | Index unique sur `reverses_id` |
| SKU d'une entreprise sur le site d'une autre | Contrôle dans `record_stock_movement` |

Tout cela vit dans la base : une requête lancée à la main depuis
`npm run db:psql` est refusée aussi.

## Ce qui reste à faire

**Les vues recalculent la somme à chaque lecture.** Aujourd'hui 25 615 écritures
et 4 798 SKU : c'est instantané. Le BRD demande « pas plus d'une seconde » sur
des postes de cinq à huit ans (section 10) ; quand le journal grossira, il
faudra une table de soldes ou une vue matérialisée. L'index
`(sku_id, site_id, occurred_at)` est déjà là. Le journal restera la source de
vérité, le solde ne sera qu'un cache reconstructible.

**Le stock en transit n'est pas encore calculé.** R19 veut que les pièces sur le
camion ne comptent à aucun site, et l'adresse `GET /api/v1/stock` doit les
exposer. Les écritures existent (`TRANSFER_OUT` sans `TRANSFER_IN`), la vue
reste à écrire avec le module transferts.

**Les sets ne sont pas encore dépliés.** R28 veut qu'une réception de set ajoute
le bon nombre de pièces par taille en une entrée. Le ratio est modélisé
(`set_definition`), la fonction qui le déplie appartient au module réception.

## Attention en cas de migration

Les trois vues lisent `occurred_at` et les colonnes du catalogue. PostgreSQL
refuse d'altérer une colonne dont une vue dépend : une migration qui touche à
ces types doit supprimer les vues puis les recréer dans le même fichier.
