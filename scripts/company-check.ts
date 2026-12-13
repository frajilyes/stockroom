/* eslint-disable @typescript-eslint/no-explicit-any -- check script:
   API responses are read as they are, without retyping them. */
import { prisma } from '../prisma/client.js';
import { hashPassword } from '../server/auth/password.js';
import { recordMovement, stockNow } from '../server/services/ledger.js';

const BASE = `http://localhost:${process.env.API_PORT ?? 3001}/api/v1`;
const PASSWORD = process.env.SEED_PASSWORD ?? 'Kashvi@2026';

const STYLE_CODE = 'CHK-0001';
const SKU_CODE = 'CHK-0001-MAROON-M';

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

async function login(email: string) {
  const { status, data } = await call('POST', '/auth/login', { email, password: PASSWORD });
  if (status !== 200) throw new Error(`login ${email}: ${status} ${JSON.stringify(data)}`);
  return data.token as string;
}

interface Company {
  label: string;
  companyId: string;
  siteId: string;
  siteCode: string;
  styleId: string;
  skuId: string;
  email: string;
  pieces: number;
}

async function buildCompany(
  code: string, name: string, letter: string, pieces: number,
): Promise<Company> {
  const company = await prisma.company.upsert({
    where: { code }, update: { name }, create: { code, name, city: 'Indore' },
  });
  const companyId = company.id;

  const site = await prisma.site.upsert({
    where: { companyId_code: { companyId, code: 'MAIN' } },
    update: {},
    create: { companyId, code: 'MAIN', name: `${name} store`, kind: 'STORE' },
  });
  const category = await prisma.category.upsert({
    where: { companyId_code: { companyId, code: 'KRT' } },
    update: {},
    create: { companyId, code: 'KRT', name: 'Kurta', segment: 'ETHNIC' },
  });
  const size = await prisma.size.upsert({
    where: { companyId_code: { companyId, code: 'M' } },
    update: {},
    create: { companyId, code: 'M', label: 'Medium', kind: 'LETTER', sortOrder: 2 },
  });
  const color = await prisma.color.upsert({
    where: { companyId_code: { companyId, code: 'MAROON' } },
    update: {},
    create: { companyId, code: 'MAROON', name: 'Maroon' },
  });
  const style = await prisma.style.upsert({
    where: { companyId_code: { companyId, code: STYLE_CODE } },
    update: {},
    create: { companyId, code: STYLE_CODE, name: 'Cotton Kurta Straight', categoryId: category.id },
  });
  const styleColor = await prisma.styleColor.upsert({
    where: { styleId_colorId: { styleId: style.id, colorId: color.id } },
    update: {},
    create: { styleId: style.id, colorId: color.id, mrp: 1299 },
  });
  const sku = await prisma.sku.upsert({
    where: { styleColorId_sizeId: { styleColorId: styleColor.id, sizeId: size.id } },
    update: {},
    create: { companyId, styleColorId: styleColor.id, sizeId: size.id, code: SKU_CODE },
  });

  const email = `admin.${letter}@stockcheck.example`;
  const user = await prisma.user.upsert({
    where: { companyId_email: { companyId, email } },
    update: { isActive: true },
    create: {
      companyId, email, fullName: `${name} administrator`,
      role: 'ADMINISTRATOR', passwordHash: await hashPassword(PASSWORD), isActive: true,
    },
  });
  await prisma.userSite.upsert({
    where: { userId_siteId: { userId: user.id, siteId: site.id } },
    update: {},
    create: { userId: user.id, siteId: site.id },
  });

  const onHand = await stockNow(prisma, sku.id, site.id);
  if (onHand < pieces) {
    await recordMovement(prisma, {
      skuId: sku.id,
      siteId: site.id,
      kind: 'OPENING',
      quantity: pieces - onHand,
      documentRef: `OPEN-${code}`,
      userId: user.id,
    });
  }

  return {
    label: name,
    companyId,
    siteId: site.id,
    siteCode: site.code,
    styleId: style.id,
    skuId: sku.id,
    email,
    pieces: await stockNow(prisma, sku.id, site.id),
  };
}

async function main() {
  console.log('Fixtures: two companies, one item each, same codes, different stock');
  const a = await buildCompany('CHK-CO-A', 'Alpha Apparel', 'a', 12);
  const b = await buildCompany('CHK-CO-B', 'Bravo Apparel', 'b', 7);

  check('the two companies are distinct rows', a.companyId !== b.companyId);
  check('their item carries the same code under two ids',
    a.styleId !== b.styleId && a.skuId !== b.skuId);
  check('company A holds 12 pieces of it', a.pieces === 12, a);
  check('company B holds 7 pieces of it', b.pieces === 7, b);

  const tokenA = await login(a.email);
  const tokenB = await login(b.email);

  console.log('\nCompany A, signed in, reads its own stock');
  const own = await call('GET', `/stock?productId=${a.styleId}`, undefined, tokenA);
  check('its own item is readable', own.status === 200, own.data);
  check('with its own figure (12)', own.data?.totals?.onHand === 12, own.data?.totals);
  check('and only its own site in the grid',
    own.data?.sites?.length === 1 && own.data?.sites?.[0]?.code === a.siteCode, own.data?.sites);
  check('company A holds a token for its own company',
    (await call('GET', '/auth/me', undefined, tokenA)).data?.sites?.length === 1);

  console.log("\nCompany A asks for company B's stock (acceptance 1, annexure A.2)");
  const foreignStock = await call('GET', `/stock?productId=${b.styleId}`, undefined, tokenA);
  check("company B's item is not found (annexure A.2)", foreignStock.status === 404, foreignStock.data);
  const body = JSON.stringify(foreignStock.data);
  check('nothing of company B appears in the answer',
    !body.includes(b.styleId) && !body.includes(b.skuId), foreignStock.data);
  check('the answer carries no stock payload at all',
    foreignStock.data?.rows === undefined && foreignStock.data?.totals === undefined,
    foreignStock.data);

  const foreignCard = await call(
    'GET', `/stock/card?skuId=${b.skuId}&siteId=${b.siteId}`, undefined, tokenA);
  check("company B's stock card is not found", foreignCard.status === 404, foreignCard.data);

  const foreignProduct = await call('GET', `/products/${b.styleId}`, undefined, tokenA);
  check("company B's item record is not found", foreignProduct.status === 404, foreignProduct.data);

  const search = await call('GET', `/products?search=${STYLE_CODE}`, undefined, tokenA);
  check('the shared code finds exactly one item in the search',
    search.data?.count === 1, search.data);
  check('and it is company A\'s, not company B\'s',
    search.data?.products?.[0]?.id === a.styleId, search.data?.products);

  const byCode = await call('GET', `/stock?styleCode=${STYLE_CODE}`, undefined, tokenA);
  check('the shared code resolves to company A\'s own stock (12)',
    byCode.data?.style?.id === a.styleId && byCode.data?.totals?.onHand === 12, byCode.data?.totals);

  const foreignLedger = await call('GET', `/movements?skuId=${b.skuId}`, undefined, tokenA);
  check("company B's ledger entries are invisible",
    foreignLedger.data?.count === 0, foreignLedger.data);

  console.log("\nCompany A tries to act on company B's site");
  const foreignWrite = await call('POST', '/movements', {
    skuId: b.skuId, siteId: b.siteId, kind: 'SOLD', quantity: -1,
  }, tokenA);
  check('selling company B\'s piece is refused', foreignWrite.status === 403, foreignWrite.data);
  const foreignCount = await call('POST', '/counts', {
    reference: `CNT-CHK-CO-${Date.now().toString().slice(-6)}`,
    siteId: b.siteId,
    lines: [{ skuId: b.skuId, countedQuantity: 1 }],
  }, tokenA);
  check('counting at company B\'s site is refused', foreignCount.status === 403, foreignCount.data);
  check('company B\'s stock is unchanged (7)',
    (await stockNow(prisma, b.skuId, b.siteId)) === 7);

  console.log('\nThe same check in the other direction');
  const ownB = await call('GET', `/stock?productId=${b.styleId}`, undefined, tokenB);
  check('company B reads its own item', ownB.status === 200, ownB.data);
  check('with its own figure (7), not company A\'s',
    ownB.data?.totals?.onHand === 7, ownB.data?.totals);
  const foreignFromB = await call('GET', `/stock?productId=${a.styleId}`, undefined, tokenB);
  check("company A's item is not found for company B", foreignFromB.status === 404, foreignFromB.data);

  console.log('\nThe client\'s own records (acceptance 1)');
  const kashvi = await prisma.company.findUnique({ where: { code: 'KASHVI' } });
  const kashviStyle = kashvi
    ? await prisma.style.findFirst({ where: { companyId: kashvi.id } })
    : null;
  if (!kashviStyle) {
    console.log('  skip no Kashvi data in this database (run db:seed and db:load)');
  } else {
    const kashviStock = await call(
      'GET', `/stock?productId=${kashviStyle.id}`, undefined, tokenA);
    check('a Kashvi item is not found for another company (acceptance 1)',
      kashviStock.status === 404, kashviStock.data);
    const kashviSearch = await call(
      'GET', `/products?search=${kashviStyle.code}`, undefined, tokenA);
    check('and it does not appear in that company\'s search',
      kashviSearch.data?.count === 0, kashviSearch.data);
  }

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
