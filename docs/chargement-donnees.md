# Chargement du fichier client

> BRD LV/DEL/BRD/2026-115, exigences R38 à R40 et section 8.

Le client a fourni un seul fichier, `KASHVI_STOCK_DUMP_18NOV.xlsx`, feuille
`STOCK`, **4 806 lignes**. C'est l'état du stock au 18 novembre 2026, sorti de
l'ancien programme, auquel l'équipe de Mme Solanki a ajouté les colonnes
couleur et taille à la main. Le client a prévenu que personne ne le retravaillerait.

```bash
npm run db:seed          # référentiels (obligatoire avant)
npm run db:load          # charge docs/KASHVI_STOCK_DUMP_18NOV.xlsx
npm run db:load -- autre-fichier.xlsx
```

Le script est [`scripts/load-stock-dump.ts`](../scripts/load-stock-dump.ts).
La logique vit dans [`server/services/stock-load.ts`](../server/services/stock-load.ts).

## En tâche de fond (BullMQ)

Le chargement tourne aussi comme une tâche BullMQ sur la file `stock-load`,
dans Redis (`REDIS_URL`).

```bash
npm run worker        # lance le worker (un chargement a la fois)
npm run load:queue    # ajoute une tache et attend son rapport
```

Depuis l'API (compte `ADMINISTRATOR`) :

| Adresse | Rôle |
| ------- | ---- |
| `POST /api/v1/imports/stock-dump` | Met le chargement en file, renvoie `jobId` (202) |
| `GET /api/v1/imports/jobs/:jobId` | État, progression, journal et résultat de la tâche |
| `GET /api/v1/imports` | Les lots de chargement de l'entreprise |
| `GET /api/v1/imports/:id/rows` | Toutes les lignes du fichier, filtrables par `?outcome=FIXED` |
| `GET /api/v1/imports/:id/rows?format=csv` | Le même rapport en CSV |

Chaque passage écrit `reports/rapport-<fichier>-<empreinte>.csv`, une ligne par
ligne du fichier : `LIGNE`, `STATUT` (`CHARGEE`, `CORRIGEE`, `IGNOREE`), les 15
colonnes telles qu'elles sont dans le fichier, le `SKU` obtenu et les
`CORRECTIONS`.

Vérifié sur une base vide : le premier passage écrit 25 615 mouvements, le
second 0. Les deux donnent le même rapport, octet pour octet, et la même base :
un seul lot par fichier, ses 4 806 lignes remplacées à l'identique.

## Ce que le fichier contient

| Colonne | Contenu | Ce que le profilage a trouvé |
| ------- | ------- | ---------------------------- |
| `STYLE_CD` | Code style | 4 formes : `KRT-1042`, `KRT1042`, `krt 1042`, et `KRT-1042-M` avec la taille collée à la fin |
| `DESC` | Libellé | Texte libre ; 455 styles ont deux variantes, l'une avec la couleur ajoutée |
| `CLR` | Couleur | 33 graphies pour 13 teintes ; **309 lignes vides** |
| `SZ` | Taille | `S`..`XXL`, `2XL`, `38`..`44`, `Free`, `F/S`, `Free Size` ; **379 lignes vides** |
| `SEASON` | Saison | 13 graphies pour 6 saisons ; 363 vides |
| `MRP` | Prix | 215 valeurs texte (`1299/-`), 118 vides, 90 à zéro |
| `S1`..`S5`, `OUT`, `GDN` | Pièces par site | **56 cellules négatives** ; aucun indicateur ne dit si `GDN` est en pièces ou en sets |
| `SUPP` | Fournisseur | 16 graphies pour 5 maisons |
| `RCPT_DT` | Première réception | `jj-mm-aa` (2 458), `jj/mm/aaaa` (1 544), vide (804) |

Résultat du chargement : **1 144 styles**, 2 386 style-couleurs, **4 798 SKU**,
**132 005 pièces** réparties sur les 7 sites, en 25 615 écritures au grand livre.

## Les règles appliquées

**Code style.** Majuscules, espaces et tirets retirés, puis `AAA` + 4 chiffres.
`KRT1042`, `krt 1042` et `KRT-1042` deviennent `KRT-1042`. Aucune ligne n'a
résisté : 0 code illisible.

**Taille.** Colonne `SZ` d'abord ; si elle est vide, la taille est prise du
suffixe du code style (`KRT-1042-XL` → `XL`). Les 379 lignes sans `SZ` en
avaient toutes une dans le code, et aucune ne contredisait l'autre.
`2XL` → `XXL`. `Free`, `F/S`, `Free Size` → `FREE`.

**Couleur.** 33 graphies ramenées à 13 teintes. Le BRD dit lui-même que
*Maroon*, *Mehroon*, *MRN* et *Wine* désignent la même teinte : elles sont
regroupées sous `MAROON`. Les **309 lignes sans couleur** sont rattachées à une
couleur `UNSPEC` — « Couleur non précisée ». Un SKU a besoin d'une couleur, et
écarter ces lignes aurait fait disparaître du stock réel.

**Saison.** `FEST26` / `Fest-26` / `Festive 26` → `FEST26` ; `AW26` / `AW 26` /
`Autumn 26` → `AW26` ; `SS26` / `Summer26` → `SS26` ; `FEST25` / `Festive 25` →
`FEST25` ; `2024` → `S2024` ; `OLD` conservé.

**Fournisseur.** 16 graphies → 5 maisons (Malwa, Kolkata, Surat, Balaji, Jaipur).

**MRP.** `1299/-` → `1299`. Zéro et vide deviennent **absents** (`null`), pas
zéro : un prix nul fausserait la valeur MRP de la liste d'ancienneté. La règle 4
du BRD — le MRP dépend du style et de la couleur, pas de la taille — a été
vérifiée sur le fichier : **aucun conflit**, il est donc porté par le
style-couleur.

**Date de première réception.** Les deux formats sont lus, en heure de l'Inde.
Par style-couleur, c'est la **plus ancienne** date qui est retenue, conformément
à la règle 2 : l'âge court depuis la première réception de ce style et de cette
couleur n'importe où dans le groupe.

**Quantités négatives.** Les 56 cellules négatives sont ramenées à 0, parce que
la règle R11 interdit un stock négatif. Chaque ligne concernée le dit dans le
rapport.

**Lignes en doublon.** 8 lignes tombaient sur un SKU déjà vu (toutes sans
couleur). Leurs quantités sont **additionnées** et les deux lignes sont signalées.

**Libellé du style.** Quand deux libellés existent, c'est le plus fréquent et le
plus court qui est retenu — celui sans la couleur collée au bout. Le tissu est
déduit du libellé (Cotton, Rayon, Chanderi, Georgette, Linen...).

## Le rapport ligne par ligne (R39)

Chaque chargement crée un `import_batch` et **une ligne `import_row` par ligne
du fichier**, avec son numéro, son issue et les corrections appliquées.

| Issue | Nombre | Sens |
| ----- | ------ | ---- |
| `LOADED` | 3 026 | Chargée telle quelle (une normalisation de graphie n'est pas une correction) |
| `FIXED` | 1 780 | Chargée avec une correction annoncée |
| `SKIPPED` | 0 | Écartée avec un motif |
| **Total** | **4 806** | Critère d'acceptation n° 7 |

```sql
-- le rapport du dernier chargement
SELECT row_number, outcome, messages
FROM import_row
WHERE import_batch_id = (SELECT id FROM import_batch ORDER BY started_at DESC LIMIT 1)
ORDER BY row_number;

-- les corrections les plus fréquentes
SELECT unnest(messages) AS correction, count(*)
FROM import_row GROUP BY 1 ORDER BY 2 DESC;
```

## Deux chargements ne font pas deux stocks (R40)

Le script calcule l'empreinte SHA-256 du fichier et écrit les mouvements sous la
référence `LOAD-<8 premiers caractères>`. Si des écritures portant cette
référence existent déjà, **il ne réécrit rien** : le catalogue n'ajoute que ce
qui manque, et le stock reste ce qu'il était. Un verrou PostgreSQL empêche deux
chargements simultanés d'écrire deux fois.

Le rapport suit la même règle : **un seul lot par fichier** (même empreinte). Un
nouveau passage remplace ses lignes par les mêmes, au lieu d'en ajouter un second.

Vérifié : deux chargements de suite laissent 132 005 pièces et 25 615 écritures,
un lot et 4 806 lignes de rapport.

C'est aussi la raison pour laquelle un chargement **ne se défait pas** : le
grand livre est en ajout seul. Pour repartir de zéro en développement :
`npm run db:reset`.

## Ce qui n'est pas tranché

Deux points ouverts du BRD touchent directement ce chargement. Le script ne les
décide pas : il prend le fichier au pied de la lettre et le signale dans le
`summary` du lot.

**Point 5 — les quantités de l'entrepôt.** `GDN` totalise 41 598 pièces, avec
des valeurs comme 2, 8, 12 ou 24 qui ressemblent à des sets. Le fichier ne dit
pas lesquelles. Tout est chargé **comme des pièces**. Si le client confirme que
certaines lignes sont en sets, la correction se fera par ajustement de comptage,
sans toucher aux écritures existantes.

**Point 6 — les tailles.** `38` à `44` et `S` à `XXL` restent **distinctes**, et
le champ `size.kind` garde la famille (`LETTER`, `NUMERIC`, `FREE`). Si le
client décide de les fusionner, l'information nécessaire est encore là ; l'avoir
fusionnée tout de suite aurait été irréversible.
