/* eslint-disable @typescript-eslint/no-explicit-any -- check script:
   API responses are read as they are, without retyping them. */
import { io, type Socket } from 'socket.io-client';
import { prisma } from '../prisma/client.js';
import { hashPassword } from '../server/auth/password.js';

const ORIGIN = (
  process.argv[2] ?? process.env.API_BASE ?? `http://localhost:${process.env.API_PORT ?? 3001}`
)
  .replace(/\/api\/v1\/?$/, '')
  .replace(/\/$/, '');
const BASE = `${ORIGIN}/api/v1`;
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

function openSocket(token: string) {
  return io(ORIGIN, { path: '/realtime', auth: { token }, transports: ['websocket'] });
}

function waitFor<T>(socket: Socket, event: string, timeoutMs = 5000): Promise<T | null> {
  return new Promise((resolve) => {
    const handler = (payload: T) => {
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve(null);
    }, timeoutMs);
    socket.on(event, handler);
  });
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

  console.log(`\nChecking ${BASE} and the live feed on ${ORIGIN}/realtime`);
  console.log(`Test data: style ${styleCode}, set ${setDef.code}\n`);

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

  console.log('\nPurchase orders: part receipt and over-receipt (R14, R15, R16)');
  const xlAtGodown = async () => {
    const g = await call('GET', `/stock?productId=${style.id}`, undefined, seller);
    return g.data?.rows?.find((r: any) => r.sizeCode === 'XL')?.bySite?.GDN?.onHand ?? 0;
  };
  const xlBefore = await xlAtGodown();

  const partPo = await call('POST', '/purchase-orders', {
    reference: `PO-PART-${STAMP}`, supplierId: supplier.id, siteId: gdn.id,
    lines: [{ skuId: skus.XL, quantityOrdered: 5 }],
  }, godown);
  check('an order for 5 pieces -> 201, nothing received, 5 open',
    partPo.status === 201 && partPo.data?.totals?.ordered === 5 &&
    partPo.data?.totals?.received === 0 && partPo.data?.totals?.open === 5,
    partPo.data);

  // R15: "Receive against a PO in one or more deliveries. Part delivery is
  // normal." 3 of the 5 arrive; the order keeps the 2 that have not.
  const part = await call('POST', '/receipts', {
    reference: `GRN-PART-${STAMP}`, siteId: gdn.id, purchaseOrderId: partPo.data?.id,
    challanNo: 'CH-PART-1',
    lines: [{ skuId: skus.XL, quantity: 3 }],
  }, godown);
  check('receiving 3 of the 5 ordered -> 201 (R15)', part.status === 201, part.data);
  check('the receipt itself says 3 pieces', part.data?.pieces === 3, part.data);
  check('the receipt answers with 2 still open on the order',
    part.data?.purchaseOrder?.lines?.[0]?.quantityReceived === 3 &&
    part.data?.purchaseOrder?.lines?.[0]?.quantityOpen === 2,
    part.data?.purchaseOrder);
  check('and leaves the order part received (R15)',
    part.data?.purchaseOrder?.status === 'PART_RECEIVED', part.data?.purchaseOrder);

  const afterPart = await call('GET', `/purchase-orders/${partPo.data?.id}`, undefined, godown);
  check('reading the order back shows 3 received of 5, 2 open',
    afterPart.data?.totals?.ordered === 5 && afterPart.data?.totals?.received === 3 &&
    afterPart.data?.totals?.open === 2,
    afterPart.data);
  check('the 3 pieces reached the stock of the godown',
    (await xlAtGodown()) === xlBefore + 3, { before: xlBefore });

  // R16: "Receiving more than was ordered is not allowed." 3 more pieces
  // against the 2 still open: refused, nothing written (acceptance 5).
  const overPart = await call('POST', '/receipts', {
    reference: `GRN-OVER2-${STAMP}`, siteId: gdn.id, purchaseOrderId: partPo.data?.id,
    challanNo: 'CH-PART-2',
    lines: [{ skuId: skus.XL, quantity: 3 }],
  }, godown);
  check('3 more pieces against the 2 still open -> refused (R16, acceptance 5)',
    overPart.status === 422, overPart.data);
  check('the refusal names the SKU and what is still open',
    typeof overPart.data?.error === 'string' &&
    overPart.data.error.includes('XL') && overPart.data.error.includes('R16'),
    overPart.data);

  const afterOver = await call('GET', `/purchase-orders/${partPo.data?.id}`, undefined, godown);
  check('the refused receipt changed nothing on the order',
    afterOver.data?.totals?.received === 3 && afterOver.data?.totals?.open === 2 &&
    afterOver.data?.status === 'PART_RECEIVED',
    afterOver.data);
  check('and nothing reached the stock either',
    (await xlAtGodown()) === xlBefore + 3, { before: xlBefore });

  const notOrdered = await call('POST', '/receipts', {
    reference: `GRN-NOTORD-${STAMP}`, siteId: gdn.id, purchaseOrderId: partPo.data?.id,
    lines: [{ skuId: skus.S, quantity: 1 }],
  }, godown);
  check('a SKU that is not on the order -> refused (R16)',
    notOrdered.status === 422 && /not on purchase order/.test(notOrdered.data?.error ?? ''),
    notOrdered.data);

  const rest = await call('POST', '/receipts', {
    reference: `GRN-REST-${STAMP}`, siteId: gdn.id, purchaseOrderId: partPo.data?.id,
    challanNo: 'CH-PART-3',
    lines: [{ skuId: skus.XL, quantity: 2 }],
  }, godown);
  check('the last 2 pieces -> 201 and the order closes (R15)',
    rest.status === 201 && rest.data?.purchaseOrder?.status === 'CLOSED' &&
    rest.data?.purchaseOrder?.totals?.open === 0,
    rest.data?.purchaseOrder);

  const closed = await call('POST', '/receipts', {
    reference: `GRN-CLOSED-${STAMP}`, siteId: gdn.id, purchaseOrderId: partPo.data?.id,
    lines: [{ skuId: skus.XL, quantity: 1 }],
  }, godown);
  check('a delivery against the closed order -> refused',
    closed.status === 422, closed.data);

  console.log('\nTransfers (R18, R19, R20, rule 5, acceptance 6)');
  const dispatch = await call('POST', '/transfers', {
    reference: `TR-${STAMP}`, fromSiteId: gdn.id, toSiteId: s1.id, vehicleNo: 'MP09-AB-1234',
    lines: [{ skuId: skus.M, quantitySent: 5 }],
  }, godown);
  check('dispatch -> 201 and status DISPATCHED',
    dispatch.status === 201 && dispatch.data?.status === 'DISPATCHED', dispatch.data);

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

  console.log('\nTransfer steps: draft, dispatched, received (R18, R19)');
  const stockXl = async () => {
    const g = await call('GET', `/stock?productId=${style.id}`, undefined, seller);
    const row = g.data?.rows?.find((r: any) => r.sizeCode === 'XL');
    return {
      gdn: row?.bySite?.GDN?.onHand ?? 0,
      s1: row?.bySite?.S1?.onHand ?? 0,
      inTransit: row?.inTransit ?? 0,
      totalInTransit: g.data?.totals?.inTransit ?? 0,
      lines: g.data?.inTransit ?? [],
    };
  };
  const start = await stockXl();

  const draft = await call('POST', '/transfers', {
    reference: `TR-DRAFT-${STAMP}`, fromSiteId: gdn.id, toSiteId: s1.id,
    draft: true, lines: [{ skuId: skus.XL, quantitySent: 4 }],
  }, godown);
  check('a draft transfer -> 201 and status DRAFT',
    draft.status === 201 && draft.data?.status === 'DRAFT', draft.data);
  check('a draft moves nothing and is not in transit',
    draft.data?.inTransit === 0 && draft.data?.dispatchedAt === null, draft.data);

  const afterDraft = await stockXl();
  check('the pieces are still at the godown while the transfer is a draft',
    afterDraft.gdn === start.gdn && afterDraft.inTransit === start.inTransit,
    afterDraft);

  const receiveDraft = await call('POST', `/transfers/${draft.data?.id}/receive`, {
    lines: [{ skuId: skus.XL, quantityReceived: 4 }],
  }, manager);
  check('receiving a transfer that was never dispatched -> refused (R18)',
    receiveDraft.status === 422, receiveDraft.data);
  check('the refusal says it has not been dispatched',
    /has not been dispatched/.test(receiveDraft.data?.error ?? ''), receiveDraft.data);

  const stillDraft = await call('GET', `/transfers/${draft.data?.id}`, undefined, godown);
  check('after the refusal the transfer is still a draft, nothing in transit',
    stillDraft.data?.status === 'DRAFT' && stillDraft.data?.inTransit === 0 &&
    stillDraft.data?.received === 0,
    stillDraft.data);

  const nowDispatched = await call('POST', `/transfers/${draft.data?.id}/dispatch`, {
    vehicleNo: 'MP09-CD-5678',
  }, godown);
  check('dispatching the draft -> 200 and status DISPATCHED',
    nowDispatched.status === 200 && nowDispatched.data?.status === 'DISPATCHED',
    nowDispatched.data);
  check('the answer shows the 4 pieces in transit (R19)',
    nowDispatched.data?.inTransit === 4, nowDispatched.data);

  const inTransit = await stockXl();
  check('the 4 pieces left the godown',
    inTransit.gdn === start.gdn - 4, { before: start.gdn, after: inTransit.gdn });
  check('they are at neither site while in transit (R19)',
    inTransit.s1 === start.s1, { before: start.s1, after: inTransit.s1 });
  check('the stock grid shows them in transit (R19, appendix A.3)',
    inTransit.inTransit === start.inTransit + 4 &&
    inTransit.totalInTransit === start.totalInTransit + 4,
    { row: inTransit.inTransit, total: inTransit.totalInTransit });
  check('and names the transfer carrying them',
    inTransit.lines.some((l: any) =>
      l.transfer === `TR-DRAFT-${STAMP}` && l.from === 'GDN' && l.to === 'S1' &&
      l.quantity === 4),
    inTransit.lines);

  const oneTransfer = await call('GET', `/transfers/${draft.data?.id}`, undefined, godown);
  check('GET /transfers/{id} shows the 4 in transit during the dispatched stage',
    oneTransfer.data?.status === 'DISPATCHED' && oneTransfer.data?.inTransit === 4 &&
    oneTransfer.data?.sent === 4 && oneTransfer.data?.received === 0,
    oneTransfer.data);

  const dispatchTwice = await call('POST', `/transfers/${draft.data?.id}/dispatch`, {}, godown);
  check('dispatching the same transfer twice -> refused',
    dispatchTwice.status === 409, dispatchTwice.data);

  const arrived = await call('POST', `/transfers/${draft.data?.id}/receive`, {
    lines: [{ skuId: skus.XL, quantityReceived: 4 }],
  }, manager);
  check('receiving the dispatched transfer -> 200 and status RECEIVED',
    arrived.status === 200 && arrived.data?.status === 'RECEIVED', arrived.data);
  check('all 4 arrived, no shortfall',
    arrived.data?.received === 4 && arrived.data?.shortfall === 0, arrived.data);

  const afterArrival = await stockXl();
  check('stock in transit went down by the 4 that arrived',
    afterArrival.inTransit === start.inTransit &&
    afterArrival.totalInTransit === start.totalInTransit,
    { before: inTransit.inTransit, after: afterArrival.inTransit });
  check('and the 4 pieces are now at the store',
    afterArrival.s1 === start.s1 + 4 && afterArrival.gdn === start.gdn - 4,
    afterArrival);

  const readBack = await call('GET', `/transfers/${draft.data?.id}`, undefined, manager);
  check('the transfer reads back as received, nothing in transit',
    readBack.data?.status === 'RECEIVED' && readBack.data?.inTransit === 0 &&
    readBack.data?.received === 4,
    readBack.data);

  const receiveTwice = await call('POST', `/transfers/${draft.data?.id}/receive`, {
    lines: [{ skuId: skus.XL, quantityReceived: 4 }],
  }, manager);
  check('receiving it again -> refused (acceptance 6)',
    receiveTwice.status === 409, receiveTwice.data);

  const dispatchReceived = await call('POST', `/transfers/${draft.data?.id}/dispatch`, {}, godown);
  check('dispatching a transfer that already arrived -> refused',
    dispatchReceived.status === 409, dispatchReceived.data);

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

  console.log('\nStock count (R23 to R25, rule 6, acceptance 9)');
  const countRef = `CNT-${STAMP}`;
  const count = await call('POST', '/counts', {
    reference: countRef, siteId: s1.id,
    lines: [{ skuId: skus.M, countedQuantity: 8 }],
  }, seller);
  check('count recorded -> 201', count.status === 201, count.data);
  const leaked = JSON.stringify(count.data).includes('systemQuantity');
  check('the response does not show the system figure (R24)', !leaked, count.data);
  check('a difference leaves the count pending approval',
    count.data?.status === 'PENDING' && count.data?.approvalRequired === true, count.data);

  const beforeApproval = await call('GET', `/stock?productId=${style.id}`, undefined, manager);
  const pendingM = beforeApproval.data?.rows?.find((r: any) => r.sizeCode === 'M')?.bySite?.S1;
  check('a pending count moves no stock (still 3)', pendingM?.onHand === 3, pendingM);

  const pendingLedger = await call('GET', `/movements?documentRef=${countRef}`, undefined, admin);
  check('a pending count writes nothing in the ledger',
    pendingLedger.data?.count === 0, pendingLedger.data);

  const earlyAdjustment = await call('POST', '/movements', {
    skuId: skus.M, siteId: s1.id, kind: 'COUNT_ADJUSTMENT', quantity: 5,
    reason: 'MISCOUNT', documentRef: countRef,
  }, admin);
  check('the ledger refuses an adjustment for a count not yet approved',
    earlyAdjustment.status === 422, earlyAdjustment.data);

  const pendingDetail = await call('GET', `/counts/${count.data?.id}`, undefined, godown);
  check('the approver sees the difference the counter did not (+5)',
    pendingDetail.data?.lines?.[0]?.difference === 5, pendingDetail.data);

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
  check('the count is approved', approved.data?.status === 'APPROVED', approved.data);
  check('the difference became a +5 adjustment',
    approved.data?.adjustments?.[0]?.difference === 5, approved.data);
  check('the adjustment is in the ledger under the count reference',
    (await call('GET', `/movements?documentRef=${countRef}`, undefined, admin))
      .data?.movements?.[0]?.kind === 'COUNT_ADJUSTMENT');

  const approveTwice = await call('POST', `/counts/${count.data?.id}/approve`, {
    lines: [{ skuId: skus.M, reason: 'MISCOUNT' }],
  }, godown);
  check('approving twice -> refused', approveTwice.status === 409, approveTwice.data);

  const afterCount = await call('GET', `/stock?productId=${style.id}`, undefined, manager);
  const s1M = afterCount.data?.rows?.find((r: any) => r.sizeCode === 'M')?.bySite?.S1;
  check('the store stock follows the approved count (3 + 5 = 8)', s1M?.onHand === 8, s1M);

  const matchedRef = `CNT-OK-${STAMP}`;
  const matched = await call('POST', '/counts', {
    reference: matchedRef, siteId: s1.id,
    lines: [{ skuId: skus.M, countedQuantity: 8 }],
  }, seller);
  check('a count that matches the system -> 201', matched.status === 201, matched.data);
  check('it needs no approval',
    matched.data?.status === 'MATCHED' && matched.data?.approvalRequired === false, matched.data);

  const approveMatched = await call('POST', `/counts/${matched.data?.id}/approve`, {}, godown);
  check('approving a count with no difference -> refused (422)',
    approveMatched.status === 422, approveMatched.data);

  const matchedLedger = await call('GET', `/movements?documentRef=${matchedRef}`, undefined, admin);
  check('a count with no difference creates no adjustment',
    matchedLedger.data?.count === 0, matchedLedger.data);

  const afterMatched = await call('GET', `/stock?productId=${style.id}`, undefined, manager);
  const matchedM = afterMatched.data?.rows?.find((r: any) => r.sizeCode === 'M')?.bySite?.S1;
  check('the stock is untouched by it (still 8)', matchedM?.onHand === 8, matchedM);

  const edgeRef = `CNT-EDGE-${STAMP}`;
  const edge = await call('POST', '/counts', {
    reference: edgeRef, siteId: s1.id,
    lines: [{ skuId: skus.M, countedQuantity: 10 }],
  }, seller);
  const edgeApproved = await call('POST', `/counts/${edge.data?.id}/approve`, {
    lines: [{ skuId: skus.M, reason: 'FOUND' }],
  }, manager);
  check('a difference of 2 is the manager\'s to approve -> 200 (rule 6)',
    edgeApproved.status === 200, edgeApproved.data);

  const overCountRef = `CNT-OVER-${STAMP}`;
  const overCount = await call('POST', '/counts', {
    reference: overCountRef, siteId: s1.id,
    lines: [{ skuId: skus.M, countedQuantity: 13 }],
  }, seller);
  const overByManager = await call('POST', `/counts/${overCount.data?.id}/approve`, {
    lines: [{ skuId: skus.M, reason: 'FOUND' }],
  }, manager);
  check('a difference of 3 is not -> refused (the limit is 2, not more)',
    overByManager.status === 403, overByManager.data);

  const overByGodown = await call('POST', `/counts/${overCount.data?.id}/approve`, {
    lines: [{ skuId: skus.M, reason: 'FOUND' }],
  }, godown);
  check('the godown takes the difference of 3 (rule 6)',
    overByGodown.status === 200, overByGodown.data);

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

  const ledger = await prisma.$queryRaw<{ total: string; entries: bigint }[]>`
    SELECT COALESCE(SUM(quantity), 0)::text AS total, COUNT(*) AS entries
      FROM stock_movement
     WHERE sku_id = ${concurrentSku}::uuid
       AND site_id = ${gdn.id}::uuid`;
  const summed = Number(ledger[0].total);
  const fromFunction = await prisma.$queryRaw<{ q: string }[]>`
    SELECT stock_now(${concurrentSku}::uuid, ${gdn.id}::uuid)::text AS q`;
  const gridAfter = await call('GET', `/stock?productId=${style.id}`, undefined, admin);
  const gridCell = gridAfter.data?.rows
    ?.find((r: any) => r.skuId === concurrentSku)?.bySite?.GDN?.onHand;

  check('stock on hand equals the sum of every movement of that item (step 3)',
    summed === after, { summed, after, entries: Number(ledger[0].entries) });
  check('stock_now() agrees with the sum of the rows it reads',
    Number(fromFunction[0].q) === summed, { stockNow: fromFunction[0].q, summed });
  check('the stock screen is served the same figure',
    gridCell === summed, { gridCell, summed });

  const scarceSku = skus.XL;
  const scarceSite = gdn.id;
  const available = 20;
  const held = await prisma.$queryRaw<{ q: string }[]>`
    SELECT stock_now(${scarceSku}::uuid, ${scarceSite}::uuid)::text AS q`;
  await call('POST', '/receipts', {
    reference: `GRN-ZERO-${STAMP}`, siteId: scarceSite,
    lines: [{ skuId: scarceSku, quantity: available - Number(held[0].q) }],
  }, godown);
  const scarceStart = await prisma.$queryRaw<{ q: string }[]>`
    SELECT stock_now(${scarceSku}::uuid, ${scarceSite}::uuid)::text AS q`;
  check(`the item is set to exactly ${available} pieces before the run`,
    Number(scarceStart[0].q) === available, { stockNow: scarceStart[0].q });
  const scarceResults = await Promise.all(
    Array.from({ length: 50 }, () =>
      call('POST', '/movements', {
        skuId: scarceSku, siteId: scarceSite, kind: 'SOLD', quantity: -1,
        documentRef: `SALE-ZERO-${STAMP}`,
      }, admin)),
  );
  const scarceAccepted = scarceResults.filter((r) => r.status === 201).length;
  const scarceRefused = scarceResults.filter((r) => r.status === 422).length;
  const scarceLedger = await prisma.$queryRaw<{ total: string }[]>`
    SELECT COALESCE(SUM(quantity), 0)::text AS total
      FROM stock_movement
     WHERE sku_id = ${scarceSku}::uuid
       AND site_id = ${scarceSite}::uuid`;
  const scarceEnd = await prisma.$queryRaw<{ q: string }[]>`
    SELECT stock_now(${scarceSku}::uuid, ${scarceSite}::uuid)::text AS q`;

  check(`50 entries against ${available} pieces: exactly ${available} accepted (R11)`,
    scarceAccepted === available, { available, scarceAccepted, scarceRefused });
  check('the other entries are refused, none oversells (R11)',
    scarceAccepted + scarceRefused === 50, { scarceAccepted, scarceRefused });
  check('the item lands exactly on zero, never below',
    Number(scarceEnd[0].q) === 0, { stockNow: scarceEnd[0].q });
  check('and zero is still the sum of every movement of that item (step 3)',
    Number(scarceLedger[0].total) === Number(scarceEnd[0].q),
    { summed: scarceLedger[0].total, stockNow: scarceEnd[0].q });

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

  console.log('\nLive stock over Socket.io (step 1)');
  const tabA = openSocket(manager);
  const tabB = openSocket(manager);
  const helloA = await waitFor<{ socketId: string }>(tabA, 'realtime:hello');
  const helloB = await waitFor<{ socketId: string }>(tabB, 'realtime:hello');
  check('two tabs of one user both connect', Boolean(helloA && helloB), { helloA, helloB });
  check('each tab holds its own socket',
    Boolean(helloA && helloB && helloA.socketId !== helloB.socketId), { helloA, helloB });

  const outsider = await prisma.user.upsert({
    where: { companyId_email: { companyId: other.id, email: 'realtime.other@stockcheck.example' } },
    update: { isActive: true, passwordHash: await hashPassword(PASSWORD) },
    create: {
      companyId: other.id,
      email: 'realtime.other@stockcheck.example',
      fullName: 'Other company administrator',
      role: 'ADMINISTRATOR',
      passwordHash: await hashPassword(PASSWORD),
      isActive: true,
    },
  });
  const tabC = openSocket(await login(outsider.email));
  check('a user of another company connects as well',
    Boolean(await waitFor(tabC, 'realtime:hello')), null);

  const onA = waitFor<any>(tabA, 'stock:changed');
  const onB = waitFor<any>(tabB, 'stock:changed');
  const onC = waitFor<any>(tabC, 'stock:changed', 2500);
  const liveSale = await call('POST', '/movements', {
    skuId: skus.M, siteId: s1.id, kind: 'SOLD', quantity: -1,
  }, seller);
  const [seenA, seenB, seenC] = await Promise.all([onA, onB, onC]);

  check('the sale posted in the first tab is accepted', liveSale.status === 201, liveSale.data);
  check('the tab that posted it is told, without asking',
    seenA?.skuId === skus.M && seenA?.siteCode === 'S1', seenA);
  check('the second tab is told too, without a refresh (step 1)',
    seenB?.skuId === skus.M && seenB?.siteCode === 'S1', seenB);
  check('both tabs are given the same figure',
    seenA?.onHand === seenB?.onHand && seenA?.onHand === liveSale.data?.stockOnHand,
    { a: seenA?.onHand, b: seenB?.onHand, api: liveSale.data?.stockOnHand });
  check('the event carries what the screen needs to find the cell',
    typeof seenA?.styleId === 'string' && typeof seenA?.skuCode === 'string', seenA);
  check('another company is told nothing (annexure A.2)', seenC === null, seenC);

  const anonymous = io(ORIGIN, { path: '/realtime', transports: ['websocket'] });
  const refusal = await new Promise<string | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), 4000);
    anonymous.on('connect_error', (error: Error) => {
      clearTimeout(timer);
      resolve(error.message);
    });
  });
  check('a socket without a token is refused', refusal === 'Invalid token', refusal);

  for (const socket of [tabA, tabB, tabC, anonymous]) socket.close();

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
