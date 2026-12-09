# Journal de décisions

> Tenu dans le dépôt comme l'exige l'annexe A.4 du BRD.
> Source : BRD LV/DEL/BRD/2026-115 v1.0, `KASHVI_document_formats.pdf`,
> `KASHVI_STOCK_DUMP_18NOV.xlsx`.

Chaque décision dit ce qui a été choisi, pourquoi, et ce qu'elle coûterait à
défaire. Les questions au client sont en fin de page : le BRD demande de les
remonter à M. Jain plutôt que de supposer.

## Modèle de données

**D1 — Le « style » du client est l'article ; les axes de variante sont la
couleur et la taille.** Le BRD définit le SKU comme « one style in one colour
and one size » (abréviations, p. 2) et R6 dit « a style has colours, and each
colour has sizes ». Le modèle suit cette phrase : `Style` → `StyleColor` →
`Sku`. Une version précédente de ce dépôt traitait « style » comme un troisième
axe (Anarkali, A-Line) : c'était une mauvaise lecture, il n'existe aucune
colonne de ce genre dans le fichier client.

**D2 — Le MRP est porté par le style-couleur.** Règle 4 du BRD. Vérifié sur les
4 806 lignes : aucun style-couleur n'a deux MRP différents.

**D3 — `first_receipt_at` est porté par le style-couleur, et vaut la plus
ancienne date du fichier.** Règle 2 : l'âge court depuis la première réception
de ce style et de cette couleur n'importe où dans le groupe, pas depuis
l'arrivée au magasin.

**D4 — Les sept sites portent les codes du fichier** (`S1` à `S5`, `OUT`,
`GDN`), parce que ce sont les seules clés qui relient le fichier au modèle.
`OUT` est le magasin d'usine de Dewas Naka, `GDN` l'entrepôt de Palda dont
l'adresse vient de l'en-tête des documents du client.

**D5 — Le stock calculé est le stock physique, pas le disponible.** Les vues
s'appellent `stock_on_hand`. R32 exige qu'une pièce réservée ou chez le tailleur
ne compte pas comme disponible : le disponible se calculera en retirant les
réserves, quand le module sera livré. Nommer la vue « available » aujourd'hui
aurait menti.

**D6 — Les tailles lettres et chiffrées restent distinctes**, avec leur famille
dans `size.kind`. Point ouvert 6 : les fusionner est une décision du client, et
elle serait irréversible si on la prenait maintenant.

**D7 — Tout porte son entreprise.** R3 et annexe A.2 : plusieurs sociétés sur
une installation. `record_stock_movement` déduit l'entreprise du SKU et refuse
un site appartenant à une autre.

## Grand livre

**D8 — Le journal est en ajout seul, au niveau de la base.** R9 et R10 : aucun
écran ne peut écraser une quantité, et une écriture ne se modifie plus. Des
triggers refusent `UPDATE`, `DELETE` et `TRUNCATE`, y compris depuis `psql`. Une
erreur se corrige par une écriture inverse (`reverse_stock_movement`).

**D9 — Le stock ne peut pas passer sous zéro, et c'est la base qui le tient.**
R11. `record_stock_movement` prend un verrou consultatif sur le couple
(SKU, site), écrit, puis vérifie la somme et refuse si elle est négative.

**D10 — Le verrou consultatif répond aussi à R13.** Deux saisies simultanées sur
le même SKU sont sérialisées, donc aucune ne se perd et le contrôle du stock
négatif reste juste. C'est le critère d'acceptation n° 3 (cinquante saisies
simultanées).

**D11 — Les motifs d'ajustement sont une liste fermée** (règle 9), et le motif
« autre » exige une note — contrainte vérifiée par la base.

## Chargement du fichier client

Le détail est dans [`chargement-donnees.md`](chargement-donnees.md).

**D12 — Les 309 lignes sans couleur sont chargées sous une couleur
« non précisée »**, pas écartées : elles portent du stock réel. Elles sont
signalées ligne par ligne dans le rapport.

**D13 — Les 56 quantités négatives sont ramenées à 0**, par R11, chacune
signalée.

**D14 — Les 41 598 pièces de l'entrepôt sont prises pour des pièces.** Point
ouvert 5 : le fichier ne dit pas lesquelles sont des sets. C'est le plus gros
risque du chargement, et il est écrit dans le `summary` du lot d'import.

**D15 — Une normalisation de graphie n'est pas comptée comme une correction.**
Sinon 90 % des lignes seraient marquées « corrigées » et le rapport ne servirait
plus à rien. Les graphies ramenées à une valeur canonique (code style, couleur,
saison, fournisseur, taille) sont notées sur la ligne mais laissent l'issue à
`LOADED` ; `FIXED` est réservé aux lignes dont une valeur a été **changée,
déduite ou abandonnée**.

**D16 — Le tissu et le libellé du style sont déduits du texte libre `DESC`.**
Le tissu par une liste de matières, le libellé en retenant la variante la plus
fréquente et la plus courte. C'est une interprétation ; elle est facile à revoir
puisque `DESC` est conservé dans `import_row.raw`.

**D17 — Les comptes du personnel utilisent le domaine `kashvi.example`.** Le
client n'a fourni aucune adresse. Ce domaine n'existe pas, donc aucun message ne
peut partir vers une vraie boîte pendant les essais.

## Questions pour le client

À remonter à M. Jain par le Team Workspace. Les six premiers points ouverts du
BRD restent ouverts ; ceux-ci s'y ajoutent et viennent du fichier.

| N° | Question | Pourquoi ça bloque |
| -- | -------- | ------------------ |
| Q1 | Quel magasin est `S1`, `S2`, `S3`, `S4`, `S5` ? Le BRD ne nomme que Rajwada et Vijay Nagar. | Les sept sites sont en base sous les noms provisoires « Store S1 »... Un écran qui affiche « Store S3 » ne sert à personne |
| Q2 | Quelles quantités `GDN` sont en sets, et avec quel ratio ? (point ouvert 5) | 41 598 pièces en jeu ; une ligne en sets vaut 8 à 10 fois sa valeur chargée |
| Q3 | Les tailles 38 à 44 doivent-elles être fusionnées avec S à XXL ? (point ouvert 6) | 1 088 lignes ; décide si un client cherchant du « L » doit voir le 42 |
| Q4 | Palazzo et Legging comptent-ils comme ethnique ou décontracté ? | Le segment est renseigné par catégorie ; il sert aux totaux de la liste d'ancienneté |
| Q5 | Les 309 lignes sans couleur : la couleur est-elle récupérable dans les registres ? | Elles sont aujourd'hui sous « Couleur non précisée » ; invendables à chercher en magasin |
| Q6 | Les 208 lignes sans MRP (vide ou zéro) : où prendre le prix ? | R35 demande la valeur MRP dans la liste d'ancienneté ; sans prix, la ligne est sans valeur |
| Q7 | Les 804 lignes sans date de première réception : une autre source existe-t-elle ? | Sans date, l'ancienneté de ces lignes n'est pas calculable (R35) |
| Q8 | Les 56 cellules négatives : faut-il un comptage avant la mise en service ? | Ramenées à 0 au chargement ; l'écart réel reste inconnu |

## API des mouvements (ajouté le 8 décembre 2026)

**D18 — L'API n'écrit jamais dans `stock_movement` directement.** Tout passe par
les fonctions SQL du grand livre. Les règles R9 à R13 restent donc vraies pour
n'importe quel client de la base, pas seulement pour ce serveur Node.

**D19 — Les refus venant de la base sont traduits en codes HTTP.** PostgreSQL
lève un SQLSTATE, Prisma l'enveloppe dans une erreur `P2010` : sans traduction,
« stock négatif refusé » sortait en `500`. C'était le cas au premier essai, et
c'est corrigé.

**D20 — L'approbation d'un comptage échappe au périmètre de sites pour
l'entrepôt et les administrateurs.** R2 dit qu'on n'agit que sur ses sites, mais
la règle 6 confie les écarts de plus de 2 pièces à l'entrepôt ou à un
administrateur — qui ne sont pas rattachés au magasin compté. La règle 6 est
plus précise, elle gagne. Le responsable de magasin, lui, reste tenu par R2.

**D21 — Un transfert direct entre deux magasins est refusé** (`422`), avec un
message qui renvoie au point ouvert 2. Le processus actuel passe par l'entrepôt ;
ouvrir la porte avant la décision du client aurait été plus dur à refermer.

**D22 — La convention de signe du journal est exposée telle quelle.** Une vente
se saisit `quantity: -3`. L'API refuse une vente positive au lieu de corriger le
signe en silence : un signe deviné dans un sens ou dans l'autre fausse le stock.

**D23 — `SOLD` se saisit à l'unité.** Le BRD prévoit une entrée quotidienne des
ventes par magasin pendant que la caisse reste sur l'ancien programme (5.2), mais
le format de cette entrée dépend du point ouvert 3.

### Questions ajoutées

| N° | Question | Pourquoi ça bloque |
| -- | -------- | ------------------ |
| Q9 | Règle 6 : « jusqu'à 2 pièces d'écart par rack » — est-ce la somme des écarts du comptage, ou l'écart d'une ligne ? | Nous avons pris la somme des écarts absolus, ce qui est le plus prudent. Un comptage de 30 lignes à 1 pièce d'écart chacune part aujourd'hui à l'entrepôt |
| Q10 | Les ventes du jour arriveront-elles ligne par ligne ou en lot par magasin ? (point ouvert 3) | Décide s'il faut une adresse d'import de ventes avant la mise en service |
| Q11 | Qui définit les ratios de sets, et sur quel écran ? | Les recevoir fonctionne, mais les ratios sont aujourd'hui saisis en base |
