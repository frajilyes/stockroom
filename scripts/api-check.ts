/* eslint-disable @typescript-eslint/no-explicit-any -- script de controle :
   les reponses de l API sont lues telles quelles, sans les retyper. */
import { prisma } from '../prisma/client.js';

const BASE = `http://localhost:${process.env.API_PORT ?? 3001}/api/v1`;
const PASSWORD = process.env.SEED_PASSWORD ?? 'Kashvi@2026';
const STAMP = Date.now().toString().slice(-6);

let passed = 0;
const failures: string[] = [];

function check(label: string, condition: boolean, detail?: unknown) {
  if (condition) {
    passed++;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(label);
    console.log(`  ECHEC ${label}`);
    if (detail !== undefined) console.log(`       ${JSON.stringify(detail).slice(0, 300)}`);
  }
}

async function call(
  method: string, path: string, body?: unknown, token?: string,
): Promise<{ status: number; data: any }> {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}

const login = async (email: string, password = PASSWORD) => {
  const { status, data } = await call('POST', '/auth/login', { email, password });
  if (status !== 200) throw new Error(`login ${email} : ${status} ${JSON.stringify(data)}`);
  return data.token as string;
};

async function main() {
  const company = await prisma.company.findUniqueOrThrow({ where: { code: 'KASHVI' } });
  const companyId = company.id;
  const site = async (code: string) =>
    prisma.site.findFirstOrThrow({ where: { companyId, code } });
  const gdn = await site('GDN');
  const s1 = await site('S1');
  const s2 = await site('S2');

  const category = await prisma.category.findFirstOrThrow({ where: { companyId, code: 'KRT' } });
  const color = await prisma.color.findFirstOrThrow({ where: { companyId, code: 'MAROON' } });
  const supplier = await prisma.supplier.findFirstOrThrow({ where: { companyId, code: 'MALWA' } });
  const sizes = await prisma.size.findMany({
    where: { companyId, code: { in: ['S', 'M', 'L', 'XL', 'XXL'] } },
  });
  const sizeId = (code: string) => sizes.find((s) => s.code === code)!.id;

  const styleCode = `CHK-${STAMP}`;
  const style = await prisma.style.create({
    data: { companyId, code: styleCode, name: 'Cotton Kurta de controle', categoryId: category.id,
            supplierId: supplier.id, fabric: 'Cotton' },
  });
  const styleColor = await prisma.styleColor.create({
    data: { styleId: style.id, colorId: color.id, mrp: 1299 },
  });
  const skus: Record<string, string> = {};
  for (const s of sizes) {
    const sku = await prisma.sku.create({
      data: { companyId, styleColorId: styleColor.id, sizeId: s.id,
              code: `${styleCode}-MAROON-${s.code}` },
    });
    skus[s.code] = sku.id;
  }
  const setDef = await prisma.setDefinition.create({
    data: {
      styleColorId: styleColor.id, code: '1-2-2-2-1',
      lines: { create: [
        { sizeId: sizeId('S'), quantity: 1 },
        { sizeId: sizeId('M'), quantity: 2 },
        { sizeId: sizeId('L'), quantity: 2 },
        { sizeId: sizeId('XL'), quantity: 2 },
        { sizeId: sizeId('XXL'), quantity: 1 },
      ] },
    },
  });

  console.log(`\nJeu d'essai : style ${styleCode}, set ${setDef.code}\n`);

  console.log('Sante et authentification');
  const health = await call('GET', '/health');
  check('GET /health repond 200', health.status === 200, health.data);
  check('la base est vue "up"', health.data?.database === 'up', health.data);

  const admin = await login('nikhil.jain@kashvi.example');
  const godown = await login('farukh.sheikh@kashvi.example');
  const manager = await login('manager.s1@kashvi.example');
  const seller = await login('vente.s1@kashvi.example');
  check('login par role (4 roles)', [admin, godown, manager, seller].every(Boolean));

  const badPassword = await call('POST', '/auth/login',
    { email: 'nikhil.jain@kashvi.example', password: 'mauvais' });
  check('mot de passe faux -> 401', badPassword.status === 401, badPassword.data);

  const noToken = await call('GET', '/products');
  check('sans jeton -> 401', noToken.status === 401, noToken.data);

  console.log('\nRecherche et lecture du stock (R7)');
  const search = await call('GET', `/products?search=${styleCode}`, undefined, seller);
  check('GET /products?search= trouve le style', search.data?.count === 1, search.data);

  console.log("\nReception (R15, R16, R28)");
  const setReceipt = await call('POST', '/receipts', {
    reference: `GRN-SET-${STAMP}`, siteId: gdn.id, challanNo: 'CH-1',
    lines: [{ styleColorId: styleColor.id, sets: 1 }],
  }, godown);
  check('reception d un set -> 201', setReceipt.status === 201, setReceipt.data);
  check('un set 1-2-2-2-1 ajoute exactement 8 pieces (acceptation 4)',
    setReceipt.data?.pieces === 8, setReceipt.data);
  const bySize = new Map<string, number>(
    (setReceipt.data?.lines ?? []).map((l: any) => [l.sku.split('-').pop(), l.quantity]),
  );
  check('les 8 pieces sont dans les bonnes tailles',
    bySize.get('S') === 1 && bySize.get('M') === 2 && bySize.get('L') === 2 &&
    bySize.get('XL') === 2 && bySize.get('XXL') === 1, [...bySize]);

  const po = await call('POST', '/purchase-orders', {
    reference: `PO-${STAMP}`, supplierId: supplier.id, siteId: gdn.id,
    lines: [{ skuId: skus.M, quantityOrdered: 10 }],
  }, godown);
  check('creation de commande -> 201', po.status === 201, po.data);

  const over = await call('POST', '/receipts', {
    reference: `GRN-OVER-${STAMP}`, siteId: gdn.id, purchaseOrderId: po.data?.id,
    lines: [{ skuId: skus.M, quantity: 11 }],
  }, godown);
  check('recevoir 11 pour 10 commandees -> refus (R16, acceptation 5)',
    over.status === 422, over.data);

  const exact = await call('POST', '/receipts', {
    reference: `GRN-${STAMP}`, siteId: gdn.id, purchaseOrderId: po.data?.id,
    lines: [{ skuId: skus.M, quantity: 10 }],
  }, godown);
  check('recevoir les 10 commandees -> 201', exact.status === 201, exact.data);

  const again = await call('POST', '/receipts', {
    reference: `GRN-AGAIN-${STAMP}`, siteId: gdn.id, purchaseOrderId: po.data?.id,
    lines: [{ skuId: skus.M, quantity: 1 }],
  }, godown);
  check('une piece de plus apres solde -> refus', again.status === 422, again.data);

  const grid = await call('GET', `/stock?productId=${style.id}`, undefined, seller);
  const gdnM = grid.data?.rows?.find((r: any) => r.sizeCode === 'M')?.bySite?.GDN;
  check('la grille montre 12 M a l entrepot (2 du set + 10 de la commande)',
    gdnM?.onHand === 12, gdnM);
  check('available = onHand tant qu aucune reserve', gdnM?.available === 12, gdnM);

  console.log('\nTransferts (R18, R19, R20, regle 5, acceptation 6)');
  const dispatch = await call('POST', '/transfers', {
    reference: `TR-${STAMP}`, fromSiteId: gdn.id, toSiteId: s1.id, vehicleNo: 'MP09-AB-1234',
    lines: [{ skuId: skus.M, quantitySent: 5 }],
  }, godown);
  check('expedition -> 201 et statut IN_TRANSIT',
    dispatch.status === 201 && dispatch.data?.status === 'IN_TRANSIT', dispatch.data);

  const afterDispatch = await call('GET', `/stock?productId=${style.id}`, undefined, seller);
  const rowM = afterDispatch.data?.rows?.find((r: any) => r.sizeCode === 'M');
  check('les pieces ont quitte l entrepot (12 -> 7)', rowM?.bySite?.GDN?.onHand === 7, rowM?.bySite);
  check('elles ne sont pas encore au magasin', (rowM?.bySite?.S1?.onHand ?? 0) === 0, rowM?.bySite);
  check('elles apparaissent en transit (R19)', rowM?.inTransit === 5, rowM);

  const shortNoNote = await call('POST', `/transfers/${dispatch.data?.id}/receive`, {
    lines: [{ skuId: skus.M, quantityReceived: 3 }],
  }, manager);
  check('manque de 2 sur 5 sans note -> refus (regle 5)', shortNoNote.status === 422, shortNoNote.data);

  const received = await call('POST', `/transfers/${dispatch.data?.id}/receive`, {
    lines: [{ skuId: skus.M, quantityReceived: 3 }],
    shortfallNote: 'Deux pieces manquantes a l arrivee, signale au chauffeur',
  }, manager);
  check('reception avec note -> 200', received.status === 200, received.data);
  check('le manque est enregistre', received.data?.shortfall === 2, received.data);

  const twice = await call('POST', `/transfers/${dispatch.data?.id}/receive`, {
    lines: [{ skuId: skus.M, quantityReceived: 3 }],
    shortfallNote: 'rejeu',
  }, manager);
  check('recevoir deux fois -> refus (acceptation 6)', twice.status === 409, twice.data);

  const storeToStore = await call('POST', '/transfers', {
    reference: `TR-S2S-${STAMP}`, fromSiteId: s1.id, toSiteId: s2.id,
    lines: [{ skuId: skus.M, quantitySent: 1 }],
  }, manager);
  check('magasin vers magasin -> refus tant que le point ouvert 2 n est pas tranche',
    storeToStore.status === 422, storeToStore.data);

  console.log('\nMouvements, stock negatif (R11) et correction (R10)');
  const sell = await call('POST', '/movements', {
    skuId: skus.M, siteId: s1.id, kind: 'SOLD', quantity: -3, documentRef: `VTE-${STAMP}`,
  }, seller);
  check('vente de 3 par le personnel de vente -> 201', sell.status === 201, sell.data);
  check('le stock du magasin tombe a 0', sell.data?.stockOnHand === 0, sell.data);

  const oversell = await call('POST', '/movements', {
    skuId: skus.M, siteId: s1.id, kind: 'SOLD', quantity: -1,
  }, seller);
  check('vendre sous zero -> refus (R11)', oversell.status === 422, oversell.data);

  const sellPositive = await call('POST', '/movements', {
    skuId: skus.M, siteId: s1.id, kind: 'SOLD', quantity: 2,
  }, seller);
  check('vente de quantite positive -> refus', sellPositive.status === 422, sellPositive.data);

  const sellerAdjust = await call('POST', '/movements', {
    skuId: skus.M, siteId: s1.id, kind: 'COUNT_ADJUSTMENT', quantity: 1, reason: 'FOUND',
  }, seller);
  check('ajustement par le personnel de vente -> refus', sellerAdjust.status === 422, sellerAdjust.data);

  const reverse = await call('POST', `/movements/${sell.data?.id}/reverse`,
    { note: 'Vente saisie en double' }, manager);
  check('annulation -> nouvelle ecriture (R10)', reverse.status === 201, reverse.data);
  check('le stock revient a 3', reverse.data?.stockOnHand === 3, reverse.data);

  const card = await call('GET', `/stock/card?skuId=${skus.M}&siteId=${s1.id}`, undefined, manager);
  check('la fiche de stock montre un solde courant (R12)',
    card.data?.movements?.[0]?.balance === 3, card.data?.movements?.slice(0, 2));
  check('la vente d origine est toujours au journal',
    card.data?.movements?.some((m: any) => m.id === sell.data?.id), null);

  const bigByGodown = await call('POST', '/movements', {
    skuId: skus.L, siteId: gdn.id, kind: 'COUNT_ADJUSTMENT', quantity: 25, reason: 'FOUND',
  }, godown);
  check('ajustement de 25 pieces par l entrepot -> refus (regle 7)',
    bigByGodown.status === 403, bigByGodown.data);

  const bigByAdmin = await call('POST', '/movements', {
    skuId: skus.L, siteId: gdn.id, kind: 'COUNT_ADJUSTMENT', quantity: 25, reason: 'FOUND',
  }, admin);
  check('le meme par un administrateur -> 201', bigByAdmin.status === 201, bigByAdmin.data);

  const otherNoNote = await call('POST', '/movements', {
    skuId: skus.L, siteId: gdn.id, kind: 'COUNT_ADJUSTMENT', quantity: -1, reason: 'OTHER',
  }, godown);
  check('motif OTHER sans note -> refus (regle 9)', otherNoNote.status === 422, otherNoNote.data);

  console.log('\nComptage (R24, R25, regle 6, acceptation 9)');
  const count = await call('POST', '/counts', {
    reference: `CNT-${STAMP}`, siteId: s1.id,
    lines: [{ skuId: skus.M, countedQuantity: 8 }],
  }, seller);
  check('comptage soumis -> 201', count.status === 201, count.data);
  const leaked = JSON.stringify(count.data).includes('systemQuantity');
  check('la reponse ne montre pas le chiffre du systeme (R24)', !leaked, count.data);

  const approveSmallRole = await call('POST', `/counts/${count.data?.id}/approve`, {
    lines: [{ skuId: skus.M, reason: 'MISCOUNT' }],
  }, manager);
  check('ecart de 5 approuve par un responsable -> refus (regle 6, acceptation 9)',
    approveSmallRole.status === 403, approveSmallRole.data);

  const approveNoReason = await call('POST', `/counts/${count.data?.id}/approve`, {},
    godown);
  check('approbation sans motif -> refus (R25)', approveNoReason.status === 422, approveNoReason.data);

  const approved = await call('POST', `/counts/${count.data?.id}/approve`, {
    lines: [{ skuId: skus.M, reason: 'MISCOUNT' }],
  }, godown);
  check('approbation par l entrepot -> 200', approved.status === 200, approved.data);
  check('l ecart est devenu un ajustement de +5',
    approved.data?.adjustments?.[0]?.difference === 5, approved.data);

  const approveTwice = await call('POST', `/counts/${count.data?.id}/approve`, {
    lines: [{ skuId: skus.M, reason: 'MISCOUNT' }],
  }, godown);
  check('approuver deux fois -> refus', approveTwice.status === 409, approveTwice.data);

  const afterCount = await call('GET', `/stock?productId=${style.id}`, undefined, manager);
  const s1M = afterCount.data?.rows?.find((r: any) => r.sizeCode === 'M')?.bySite?.S1;
  check('le stock du magasin suit le comptage (3 + 5 = 8)', s1M?.onHand === 8, s1M);

  console.log('\nConcurrence (R13, acceptation 3)');
  const concurrentSku = skus.XXL;
  await call('POST', '/receipts', {
    reference: `GRN-CONC-${STAMP}`, siteId: gdn.id,
    lines: [{ skuId: concurrentSku, quantity: 50 }],
  }, godown);
  const before = (await call('GET', `/stock/card?skuId=${concurrentSku}&siteId=${gdn.id}`,
    undefined, admin)).data?.movements?.[0]?.balance;

  const results = await Promise.all(
    Array.from({ length: 50 }, () =>
      call('POST', '/movements', {
        skuId: concurrentSku, siteId: gdn.id, kind: 'SOLD', quantity: -1,
        documentRef: `VTE-CONC-${STAMP}`,
      }, admin)),
  );
  const accepted = results.filter((r) => r.status === 201).length;
  const after = (await call('GET', `/stock/card?skuId=${concurrentSku}&siteId=${gdn.id}`,
    undefined, admin)).data?.movements?.[0]?.balance;
  check(`50 saisies simultanees : ${accepted} acceptees`, accepted === 50);
  check('le stock vaut l ouverture moins les saisies acceptees (acceptation 3)',
    after === before - accepted, { before, accepted, after });

  console.log('\nCloisonnement multi-entreprise (annexe A.2, acceptation 1)');
  const other = await prisma.company.upsert({
    where: { code: 'CHK-OTHER' }, update: {},
    create: { code: 'CHK-OTHER', name: 'Autre Apparel' },
  });
  const otherCategory = await prisma.category.upsert({
    where: { companyId_code: { companyId: other.id, code: 'KRT' } }, update: {},
    create: { companyId: other.id, code: 'KRT', name: 'Kurta', segment: 'ETHNIC' },
  });
  const otherStyle = await prisma.style.upsert({
    where: { companyId_code: { companyId: other.id, code: 'OTH-0001' } }, update: {},
    create: { companyId: other.id, code: 'OTH-0001', name: 'Style d une autre societe',
              categoryId: otherCategory.id },
  });

  const foreign = await call('GET', `/products/${otherStyle.id}`, undefined, admin);
  check('le style d une autre entreprise repond "introuvable" (acceptation 1)',
    foreign.status === 404, foreign.data);
  const foreignStock = await call('GET', `/stock?productId=${otherStyle.id}`, undefined, admin);
  check('son stock aussi', foreignStock.status === 404, foreignStock.data);

  const search2 = await call('GET', '/products?search=OTH-0001', undefined, admin);
  check('il n apparait pas dans la recherche', search2.data?.count === 0, search2.data);

  console.log('\nPerimetre des sites (R2)');
  const wrongSite = await call('POST', '/movements', {
    skuId: skus.M, siteId: s2.id, kind: 'SOLD', quantity: -1,
  }, seller);
  check('vendre sur un site auquel on n est pas rattache -> refus (R2)',
    wrongSite.status === 403, wrongSite.data);
  const readAnySite = await call('GET', `/stock?productId=${style.id}`, undefined, seller);
  check('mais la lecture couvre tous les sites (R2)', readAnySite.status === 200);

  console.log(`\n--- ${passed} controles passes, ${failures.length} echecs ---`);
  if (failures.length) {
    for (const f of failures) console.log(`  ECHEC : ${f}`);
    process.exitCode = 1;
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
