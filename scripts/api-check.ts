/* eslint-disable @typescript-eslint/no-explicit-any -- check script:
   API responses are read as they are, without retyping them. */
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
    console.log(`  FAIL ${label}`);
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
  if (status !== 200) throw new Error(`login ${email}: ${status} ${JSON.stringify(data)}`);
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
    data: { companyId, code: styleCode, name: 'Cotton Kurta check', categoryId: category.id,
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

  console.log(`\nTest data: style ${styleCode}, set ${setDef.code}\n`);

  console.log('Health and authentication');
  const health = await call('GET', '/health');
  check('GET /health returns 200', health.status === 200, health.data);
  check('the database is seen as "up"', health.data?.database === 'up', health.data);

  const admin = await login('nikhil.jain@kashvi.example');
  const godown = await login('farukh.sheikh@kashvi.example');
  const manager = await login('manager.s1@kashvi.example');
  const seller = await login('vente.s1@kashvi.example');
  check('login per role (4 roles)', [admin, godown, manager, seller].every(Boolean));

  const badPassword = await call('POST', '/auth/login',
    { email: 'nikhil.jain@kashvi.example', password: 'wrong' });
  check('wrong password -> 401', badPassword.status === 401, badPassword.data);

  const noToken = await call('GET', '/products');
  check('no token -> 401', noToken.status === 401, noToken.data);

  console.log('\nSearch and stock reading (R7)');
  const search = await call('GET', `/products?search=${styleCode}`, undefined, seller);
  check('GET /products?search= finds the style', search.data?.count === 1, search.data);

  console.log('\nReceipt (R15, R16, R28)');
  const setReceipt = await call('POST', '/receipts', {
    reference: `GRN-SET-${STAMP}`, siteId: gdn.id, challanNo: 'CH-1',
    lines: [{ styleColorId: styleColor.id, sets: 1 }],
  }, godown);
  check('receiving one set -> 201', setReceipt.status === 201, setReceipt.data);
  check('a 1-2-2-2-1 set adds exactly 8 pieces (acceptance 4)',
    setReceipt.data?.pieces === 8, setReceipt.data);
  const bySize = new Map<string, number>(
    (setReceipt.data?.lines ?? []).map((l: any) => [l.sku.split('-').pop(), l.quantity]),
  );
  check('the 8 pieces are in the right sizes',
    bySize.get('S') === 1 && bySize.get('M') === 2 && bySize.get('L') === 2 &&
    bySize.get('XL') === 2 && bySize.get('XXL') === 1, [...bySize]);

  const po = await call('POST', '/purchase-orders', {
    reference: `PO-${STAMP}`, supplierId: supplier.id, siteId: gdn.id,
    lines: [{ skuId: skus.M, quantityOrdered: 10 }],
  }, godown);
  check('purchase order creation -> 201', po.status === 201, po.data);

  const over = await call('POST', '/receipts', {
    reference: `GRN-OVER-${STAMP}`, siteId: gdn.id, purchaseOrderId: po.data?.id,
    lines: [{ skuId: skus.M, quantity: 11 }],
  }, godown);
  check('receiving 11 for 10 ordered -> refused (R16, acceptance 5)',
    over.status === 422, over.data);

  const exact = await call('POST', '/receipts', {
    reference: `GRN-${STAMP}`, siteId: gdn.id, purchaseOrderId: po.data?.id,
    lines: [{ skuId: skus.M, quantity: 10 }],
  }, godown);
  check('receiving the 10 ordered -> 201', exact.status === 201, exact.data);

  const again = await call('POST', '/receipts', {
    reference: `GRN-AGAIN-${STAMP}`, siteId: gdn.id, purchaseOrderId: po.data?.id,
    lines: [{ skuId: skus.M, quantity: 1 }],
  }, godown);
  check('one more piece after the order is fulfilled -> refused', again.status === 422, again.data);

  const grid = await call('GET', `/stock?productId=${style.id}`, undefined, seller);
  const gdnM = grid.data?.rows?.find((r: any) => r.sizeCode === 'M')?.bySite?.GDN;
  check('the grid shows 12 M at the godown (2 from the set + 10 from the order)',
    gdnM?.onHand === 12, gdnM);
  check('available = onHand while nothing is reserved', gdnM?.available === 12, gdnM);

  console.log('\nTransfers (R18, R19, R20, rule 5, acceptance 6)');
  const dispatch = await call('POST', '/transfers', {
    reference: `TR-${STAMP}`, fromSiteId: gdn.id, toSiteId: s1.id, vehicleNo: 'MP09-AB-1234',
    lines: [{ skuId: skus.M, quantitySent: 5 }],
  }, godown);
  check('dispatch -> 201 and status IN_TRANSIT',
    dispatch.status === 201 && dispatch.data?.status === 'IN_TRANSIT', dispatch.data);

  const afterDispatch = await call('GET', `/stock?productId=${style.id}`, undefined, seller);
  const rowM = afterDispatch.data?.rows?.find((r: any) => r.sizeCode === 'M');
  check('the pieces left the godown (12 -> 7)', rowM?.bySite?.GDN?.onHand === 7, rowM?.bySite);
  check('they are not at the store yet', (rowM?.bySite?.S1?.onHand ?? 0) === 0, rowM?.bySite);
  check('they show as in transit (R19)', rowM?.inTransit === 5, rowM);

  const shortNoNote = await call('POST', `/transfers/${dispatch.data?.id}/receive`, {
    lines: [{ skuId: skus.M, quantityReceived: 3 }],
  }, manager);
  check('shortfall of 2 out of 5 without a note -> refused (rule 5)', shortNoNote.status === 422, shortNoNote.data);

  const received = await call('POST', `/transfers/${dispatch.data?.id}/receive`, {
    lines: [{ skuId: skus.M, quantityReceived: 3 }],
    shortfallNote: 'Two pieces missing on arrival, reported to the driver',
  }, manager);
  check('receipt with a note -> 200', received.status === 200, received.data);
  check('the shortfall is recorded', received.data?.shortfall === 2, received.data);

  const twice = await call('POST', `/transfers/${dispatch.data?.id}/receive`, {
    lines: [{ skuId: skus.M, quantityReceived: 3 }],
    shortfallNote: 'replay',
  }, manager);
  check('receiving twice -> refused (acceptance 6)', twice.status === 409, twice.data);

  const storeToStore = await call('POST', '/transfers', {
    reference: `TR-S2S-${STAMP}`, fromSiteId: s1.id, toSiteId: s2.id,
    lines: [{ skuId: skus.M, quantitySent: 1 }],
  }, manager);
  check('store to store -> refused until open point 2 is decided',
    storeToStore.status === 422, storeToStore.data);

  console.log('\nMovements, negative stock (R11) and correction (R10)');
  const sell = await call('POST', '/movements', {
    skuId: skus.M, siteId: s1.id, kind: 'SOLD', quantity: -3, documentRef: `SALE-${STAMP}`,
  }, seller);
  check('sale of 3 by sales staff -> 201', sell.status === 201, sell.data);
  check('the store stock drops to 0', sell.data?.stockOnHand === 0, sell.data);

  const oversell = await call('POST', '/movements', {
    skuId: skus.M, siteId: s1.id, kind: 'SOLD', quantity: -1,
  }, seller);
  check('selling below zero -> refused (R11)', oversell.status === 422, oversell.data);

  const sellPositive = await call('POST', '/movements', {
    skuId: skus.M, siteId: s1.id, kind: 'SOLD', quantity: 2,
  }, seller);
  check('sale with a positive quantity -> refused', sellPositive.status === 422, sellPositive.data);

  const sellerAdjust = await call('POST', '/movements', {
    skuId: skus.M, siteId: s1.id, kind: 'COUNT_ADJUSTMENT', quantity: 1, reason: 'FOUND',
  }, seller);
  check('adjustment by sales staff -> refused', sellerAdjust.status === 422, sellerAdjust.data);

  const reverse = await call('POST', `/movements/${sell.data?.id}/reverse`,
    { note: 'Sale entered twice' }, manager);
  check('reversal -> new entry (R10)', reverse.status === 201, reverse.data);
  check('the stock goes back to 3', reverse.data?.stockOnHand === 3, reverse.data);

  const card = await call('GET', `/stock/card?skuId=${skus.M}&siteId=${s1.id}`, undefined, manager);
  check('the stock card shows a running balance (R12)',
    card.data?.movements?.[0]?.balance === 3, card.data?.movements?.slice(0, 2));
  check('the original sale is still in the ledger',
    card.data?.movements?.some((m: any) => m.id === sell.data?.id), null);

  const bigByGodown = await call('POST', '/movements', {
    skuId: skus.L, siteId: gdn.id, kind: 'COUNT_ADJUSTMENT', quantity: 25, reason: 'FOUND',
  }, godown);
  check('adjustment of 25 pieces by the godown -> refused (rule 7)',
    bigByGodown.status === 403, bigByGodown.data);

  const bigByAdmin = await call('POST', '/movements', {
    skuId: skus.L, siteId: gdn.id, kind: 'COUNT_ADJUSTMENT', quantity: 25, reason: 'FOUND',
  }, admin);
  check('the same by an administrator -> 201', bigByAdmin.status === 201, bigByAdmin.data);

  const otherNoNote = await call('POST', '/movements', {
    skuId: skus.L, siteId: gdn.id, kind: 'COUNT_ADJUSTMENT', quantity: -1, reason: 'OTHER',
  }, godown);
  check('reason OTHER without a note -> refused (rule 9)', otherNoNote.status === 422, otherNoNote.data);

  console.log('\nStock count (R24, R25, rule 6, acceptance 9)');
  const count = await call('POST', '/counts', {
    reference: `CNT-${STAMP}`, siteId: s1.id,
    lines: [{ skuId: skus.M, countedQuantity: 8 }],
  }, seller);
  check('count submitted -> 201', count.status === 201, count.data);
  const leaked = JSON.stringify(count.data).includes('systemQuantity');
  check('the response does not show the system figure (R24)', !leaked, count.data);

  const approveSmallRole = await call('POST', `/counts/${count.data?.id}/approve`, {
    lines: [{ skuId: skus.M, reason: 'MISCOUNT' }],
  }, manager);
  check('difference of 5 approved by a manager -> refused (rule 6, acceptance 9)',
    approveSmallRole.status === 403, approveSmallRole.data);

  const approveNoReason = await call('POST', `/counts/${count.data?.id}/approve`, {},
    godown);
  check('approval without a reason -> refused (R25)', approveNoReason.status === 422, approveNoReason.data);

  const approved = await call('POST', `/counts/${count.data?.id}/approve`, {
    lines: [{ skuId: skus.M, reason: 'MISCOUNT' }],
  }, godown);
  check('approval by the godown -> 200', approved.status === 200, approved.data);
  check('the difference became a +5 adjustment',
    approved.data?.adjustments?.[0]?.difference === 5, approved.data);

  const approveTwice = await call('POST', `/counts/${count.data?.id}/approve`, {
    lines: [{ skuId: skus.M, reason: 'MISCOUNT' }],
  }, godown);
  check('approving twice -> refused', approveTwice.status === 409, approveTwice.data);

  const afterCount = await call('GET', `/stock?productId=${style.id}`, undefined, manager);
  const s1M = afterCount.data?.rows?.find((r: any) => r.sizeCode === 'M')?.bySite?.S1;
  check('the store stock follows the count (3 + 5 = 8)', s1M?.onHand === 8, s1M);

  console.log('\nConcurrency (R13, acceptance 3)');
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
        documentRef: `SALE-CONC-${STAMP}`,
      }, admin)),
  );
  const accepted = results.filter((r) => r.status === 201).length;
  const after = (await call('GET', `/stock/card?skuId=${concurrentSku}&siteId=${gdn.id}`,
    undefined, admin)).data?.movements?.[0]?.balance;
  check(`50 simultaneous entries: ${accepted} accepted`, accepted === 50);
  check('stock equals opening minus accepted entries (acceptance 3)',
    after === before - accepted, { before, accepted, after });

  console.log('\nMulti-company isolation (appendix A.2, acceptance 1)');
  const other = await prisma.company.upsert({
    where: { code: 'CHK-OTHER' }, update: {},
    create: { code: 'CHK-OTHER', name: 'Other Apparel' },
  });
  const otherCategory = await prisma.category.upsert({
    where: { companyId_code: { companyId: other.id, code: 'KRT' } }, update: {},
    create: { companyId: other.id, code: 'KRT', name: 'Kurta', segment: 'ETHNIC' },
  });
  const otherStyle = await prisma.style.upsert({
    where: { companyId_code: { companyId: other.id, code: 'OTH-0001' } }, update: {},
    create: { companyId: other.id, code: 'OTH-0001', name: 'Style from another company',
              categoryId: otherCategory.id },
  });

  const foreign = await call('GET', `/products/${otherStyle.id}`, undefined, admin);
  check('a style from another company returns "not found" (acceptance 1)',
    foreign.status === 404, foreign.data);
  const foreignStock = await call('GET', `/stock?productId=${otherStyle.id}`, undefined, admin);
  check('so does its stock', foreignStock.status === 404, foreignStock.data);

  const search2 = await call('GET', '/products?search=OTH-0001', undefined, admin);
  check('it does not appear in search', search2.data?.count === 0, search2.data);

  console.log('\nSite scope (R2)');
  const wrongSite = await call('POST', '/movements', {
    skuId: skus.M, siteId: s2.id, kind: 'SOLD', quantity: -1,
  }, seller);
  check('selling on a site you are not assigned to -> refused (R2)',
    wrongSite.status === 403, wrongSite.data);
  const readAnySite = await call('GET', `/stock?productId=${style.id}`, undefined, seller);
  check('but reading covers all sites (R2)', readAnySite.status === 200);

  console.log(`\n--- ${passed} checks passed, ${failures.length} failed ---`);
  if (failures.length) {
    for (const f of failures) console.log(`  FAIL: ${f}`);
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
