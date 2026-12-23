import { io, type Socket } from 'socket.io-client';

const ORIGIN = (process.env.API_BASE ?? `http://localhost:${process.env.API_PORT ?? 3001}`)
  .replace(/\/api\/v1\/?$/, '')
  .replace(/\/$/, '');
const BASE = `${ORIGIN}/api/v1`;
const PASSWORD = process.env.SEED_PASSWORD ?? 'Kashvi@2026';
const STAMP = Date.now().toString().slice(-6);

type Reply<T> = { status: number; data: T };

interface Failure {
  error?: string;
}

interface LoginBody extends Failure {
  token: string;
}

interface ProductList extends Failure {
  products: { id: string; styleCode: string; name: string }[];
}

interface ProductDetail extends Failure {
  colors: {
    styleColorId: string;
    color: { code: string };
    skus: { id: string; code: string; size: string }[];
    sets: { id: string; code: string }[];
  }[];
}

interface StockGrid extends Failure {
  style: { id: string; code: string };
  sites: { id: string; code: string }[];
  rows: {
    skuId: string;
    skuCode: string;
    colorCode: string;
    sizeCode: string;
    bySite: Record<string, { onHand: number; held: number; available: number }>;
  }[];
  inTransit: { skuId: string; from: string; to: string; quantity: number }[];
}

interface Created extends Failure {
  id: string;
  status?: string;
  stockOnHand?: number;
}

interface OrderList extends Failure {
  orders: { id: string; reference: string; lines: { skuId: string; quantityOpen: number }[] }[];
}

interface StockChange {
  skuCode: string;
  siteCode: string;
  onHand: number;
}

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
): Promise<Reply<T>> {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, data: (text ? JSON.parse(text) : null) as T };
}

function openSocket(token: string) {
  return io(ORIGIN, { path: '/realtime', auth: { token }, transports: ['websocket'] });
}

function waitFor<T>(socket: Socket, event: string, timeoutMs = 8000): Promise<T | null> {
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

type Outcome = 'done' | 'blocked';

const steps: { situation: number; step: string; outcome: Outcome; detail: string }[] = [];
let current = 0;

class Blocked extends Error {}

function done(step: string, detail: string) {
  steps.push({ situation: current, step, outcome: 'done', detail });
  console.log(`    done     ${step}${detail ? ` -- ${detail}` : ''}`);
}

function blocked(step: string, detail: string): never {
  steps.push({ situation: current, step, outcome: 'blocked', detail });
  console.log(`    BLOCKED  ${step} -- ${detail}`);
  throw new Blocked(step);
}

async function situation(number: number, title: string, run: () => Promise<void>) {
  current = number;
  console.log(`\n  ${number}. ${title}`);
  try {
    await run();
  } catch (error) {
    if (error instanceof Blocked) return;
    const message = error instanceof Error ? error.message : String(error);
    steps.push({ situation: number, step: 'unexpected failure', outcome: 'blocked', detail: message });
    console.log(`    BLOCKED  unexpected failure -- ${message}`);
  }
}

async function signIn(email: string) {
  const { status, data } = await call<LoginBody>('POST', '/auth/login', { email, password: PASSWORD });
  if (status !== 200 || !data?.token) {
    blocked(
      `sign in as ${email}`,
      `${status} ${JSON.stringify(data).slice(0, 160)} -- no user of the client can sign in here`,
    );
  }
  return data.token;
}

async function gridFor(styleCode: string, token: string) {
  const { status, data } = await call<StockGrid>(
    'GET',
    `/stock?styleCode=${encodeURIComponent(styleCode)}`,
    undefined,
    token,
  );
  if (status !== 200) blocked(`read the stock of ${styleCode}`, `${status} ${data?.error ?? ''}`);
  return data;
}

async function main() {
  console.log(`Kashvi walkthrough rehearsal against ${BASE}`);
  console.log('Five ordinary situations from the working week described in BRD section 3.');
  console.log('The five the client will bring are not shared beforehand (acceptance 10).');

  current = 0;
  const health = await call<{ status?: string; database?: string }>('GET', '/health').catch(
    (error: unknown) => ({ status: 0, data: { status: error instanceof Error ? error.message : 'unreachable' } }),
  );
  if (health.status !== 200) {
    console.log(`\n  the API does not answer at ${BASE}: ${health.status} ${JSON.stringify(health.data)}`);
    process.exit(1);
  }
  console.log(`\n  health: ${JSON.stringify(health.data)}`);

  let godown = '';
  let manager = '';
  let staff = '';
  let admin = '';
  try {
    godown = await signIn('farukh.sheikh@kashvi.example');
    manager = await signIn('manager.s1@kashvi.example');
    staff = await signIn('vente.s1@kashvi.example');
    admin = await signIn('nikhil.jain@kashvi.example');
    done('sign in as godown in-charge, store manager, store staff and administrator', '4 roles');
  } catch (error) {
    if (!(error instanceof Blocked)) throw error;
    report();
    return;
  }

  const list = await call<ProductList>('GET', '/products?limit=100', undefined, staff);
  if (list.status !== 200 || !list.data.products?.length) {
    current = 0;
    steps.push({
      situation: 0,
      step: 'find a client style to walk through',
      outcome: 'blocked',
      detail: `GET /products returned ${list.status} with ${list.data?.products?.length ?? 0} styles`,
    });
    console.log('    BLOCKED  find a client style to walk through -- no item is loaded here');
    report();
    return;
  }

  const clientStyles = list.data.products.filter((p) => !p.styleCode.startsWith('CHK-'));
  let picked: { styleCode: string; grid: StockGrid; skuId: string; skuCode: string } | null = null;
  let withSets: { styleColorId: string; styleCode: string } | null = null;

  for (const style of clientStyles.slice(0, 25)) {
    const grid = await gridFor(style.styleCode, staff);
    if (!withSets) {
      const detail = await call<ProductDetail>('GET', `/products/${style.id}`, undefined, staff);
      const colorWithSet = detail.data?.colors?.find((c) => c.sets?.length);
      if (colorWithSet) {
        withSets = { styleColorId: colorWithSet.styleColorId, styleCode: style.styleCode };
      }
    }
    const row = grid.rows?.find((r) => (r.bySite.GDN?.available ?? 0) >= 12);
    if (row && grid.sites?.some((s) => s.code === 'GDN') && grid.sites.some((s) => s.code === 'S1')) {
      picked = { styleCode: style.styleCode, grid, skuId: row.skuId, skuCode: row.skuCode };
      break;
    }
  }

  if (!picked) {
    current = 0;
    steps.push({
      situation: 0,
      step: 'find a client style with stock at the godown',
      outcome: 'blocked',
      detail: 'no style among the first 25 holds 12 free pieces at GDN',
    });
    console.log('    BLOCKED  find a client style with stock at the godown');
    report();
    return;
  }

  const chosen = picked;
  const { styleCode, skuId, skuCode } = chosen;
  const siteId = (code: string) => chosen.grid.sites.find((s) => s.code === code)!.id;
  const gdnId = siteId('GDN');
  const s1Id = siteId('S1');
  console.log(`\n  walking ${skuCode} (style ${styleCode}) between GDN and S1`);

  await situation(1, 'Tuesday delivery: cartons arrive at the Palda godown (BRD 3.1, 3.2)', async () => {
    const before = await gridFor(styleCode, godown);
    const beforeOnHand = before.rows.find((r) => r.skuId === skuId)!.bySite.GDN.onHand;

    const receipt = await call<Created>(
      'POST',
      '/receipts',
      {
        reference: `GRN-WT-${STAMP}`,
        siteId: gdnId,
        challanNo: `CHAL-${STAMP}`,
        lines: [{ skuId, quantity: 6 }],
      },
      godown,
    );
    if (receipt.status !== 201) {
      blocked('receive 6 loose pieces against the supplier challan', `${receipt.status} ${receipt.data?.error ?? ''}`);
    }

    const after = await gridFor(styleCode, godown);
    const afterOnHand = after.rows.find((r) => r.skuId === skuId)!.bySite.GDN.onHand;
    if (afterOnHand !== beforeOnHand + 6) {
      blocked('the godown figure rises by exactly 6', `${beforeOnHand} -> ${afterOnHand}`);
    }
    done('receive 6 loose pieces against the supplier challan', `GDN ${beforeOnHand} -> ${afterOnHand}`);

    const orders = await call<OrderList>('GET', '/purchase-orders', undefined, godown);
    const open = orders.data?.orders?.find((o) => o.lines?.some((l) => l.quantityOpen > 0));
    if (!open) {
      blocked(
        'a receipt beyond the quantity ordered is refused (acceptance 5)',
        'no purchase order exists here, and no read route returns the supplier id that POST /purchase-orders needs',
      );
    }
    const line = open.lines.find((l) => l.quantityOpen > 0)!;
    const over = await call<Created>(
      'POST',
      '/receipts',
      {
        reference: `GRN-OVER-${STAMP}`,
        siteId: gdnId,
        purchaseOrderId: open.id,
        lines: [{ skuId: line.skuId, quantity: line.quantityOpen + 5 }],
      },
      godown,
    );
    if (over.status < 400) blocked('a receipt beyond the quantity ordered is refused', `accepted with ${over.status}`);
    done('a receipt beyond the quantity ordered is refused', `${over.status} on order ${open.reference}`);

    if (!withSets) {
      blocked(
        'receive one carton as a set of ratio 1-2-2-2-1 (R28, acceptance 4)',
        'no style of the client carries a set definition: only api:check creates one',
      );
    }
    const asSet = await call<Created>(
      'POST',
      '/receipts',
      {
        reference: `GRN-SET-${STAMP}`,
        siteId: gdnId,
        lines: [{ styleColorId: withSets.styleColorId, sets: 1 }],
      },
      godown,
    );
    if (asSet.status !== 201) {
      blocked('receive one carton as a set of ratio 1-2-2-2-1', `${asSet.status} ${asSet.data?.error ?? ''}`);
    }
    done('receive one carton as a set of ratio 1-2-2-2-1', `style ${withSets.styleCode}`);

  });

  let transferId = '';

  await situation(2, 'The Tuesday split: the tempo takes pieces to the stores (BRD 3.3, 3.4)', async () => {
    const dispatch = await call<Created>(
      'POST',
      '/transfers',
      {
        reference: `TRF-WT-${STAMP}`,
        fromSiteId: gdnId,
        toSiteId: s1Id,
        vehicleNo: 'MP09-TEMPO',
        lines: [{ skuId, quantitySent: 10 }],
      },
      godown,
    );
    if (dispatch.status !== 201) {
      blocked('the godown dispatches 10 pieces to store S1', `${dispatch.status} ${dispatch.data?.error ?? ''}`);
    }
    transferId = dispatch.data.id;
    done('the godown dispatches 10 pieces to store S1', `transfer ${dispatch.data.status ?? ''}`);

    const transit = await gridFor(styleCode, manager);
    const seen = transit.inTransit?.find((t) => t.skuId === skuId && t.to === 'S1');
    if (!seen) blocked('the store sees the pieces in transit before they arrive', 'nothing in transit to S1');
    done('the store sees the pieces in transit before they arrive', `${seen.quantity} pieces GDN -> S1`);

    const receive = await call<Created>(
      'POST',
      `/transfers/${transferId}/receive`,
      { lines: [{ skuId, quantityReceived: 10 }] },
      manager,
    );
    if (receive.status !== 200) {
      blocked('the store manager receives all 10 pieces', `${receive.status} ${receive.data?.error ?? ''}`);
    }
    done('the store manager receives all 10 pieces', `status ${receive.data.status ?? ''}`);

    const again = await call<Created>(
      'POST',
      `/transfers/${transferId}/receive`,
      { lines: [{ skuId, quantityReceived: 10 }] },
      manager,
    );
    if (again.status !== 409) blocked('the same transfer cannot be received twice (acceptance 6)', `${again.status}`);
    done('the same transfer cannot be received twice (acceptance 6)', '409');
  });

  await situation(3, 'A customer asks for a size at the counter (BRD 6, 10.1, 10.2)', async () => {
    const started = Date.now();
    const grid = await gridFor(styleCode, staff);
    const elapsed = Date.now() - started;
    const row = grid.rows.find((r) => r.skuId === skuId)!;
    const line = Object.entries(row.bySite)
      .map(([site, cell]) => `${site} ${cell.available}`)
      .join(', ');
    if (elapsed > 1000) {
      blocked('the counter sees the size at every store in under a second (10.1)', `${elapsed} ms`);
    }
    done('the counter sees the size at every store in under a second (10.1)', `${elapsed} ms: ${line}`);

    const counter = openSocket(staff);
    const office = openSocket(manager);
    const ready = await Promise.all([
      waitFor<unknown>(counter, 'realtime:hello'),
      waitFor<unknown>(office, 'realtime:hello'),
    ]);
    if (ready.some((r) => r === null)) {
      counter.close();
      office.close();
      blocked('two screens are watching the same item (10.2)', `no handshake on ${ORIGIN}/realtime`);
    }
    done('two screens are watching the same item (10.2)', 'counter and back office connected');

    const changes = Promise.all([
      waitFor<StockChange>(counter, 'stock:changed'),
      waitFor<StockChange>(office, 'stock:changed'),
    ]);
    const sale = await call<Created>(
      'POST',
      '/movements',
      { skuId, siteId: s1Id, kind: 'SOLD', quantity: -1, documentRef: `BILL-${STAMP}` },
      staff,
    );
    const [onCounter, onOffice] = await changes;
    counter.close();
    office.close();

    if (sale.status !== 201) blocked('one piece is sold at the counter', `${sale.status} ${sale.data?.error ?? ''}`);
    if (!onCounter || !onOffice) {
      blocked('both screens show the new figure without a refresh', `counter ${!!onCounter}, back office ${!!onOffice}`);
    }
    if (onCounter.onHand !== sale.data.stockOnHand || onOffice.onHand !== sale.data.stockOnHand) {
      blocked(
        'both screens show the figure the sale returned',
        `sale ${sale.data.stockOnHand}, counter ${onCounter.onHand}, back office ${onOffice.onHand}`,
      );
    }
    done('both screens show the new figure without a refresh', `${onCounter.skuCode} at ${onCounter.siteCode} -> ${onCounter.onHand}`);
  });

  await situation(4, 'A piece is kept aside for a customer (BRD 3.6, R31, acceptance 2)', async () => {
    blocked(
      'the counter puts a piece on hold for three days',
      'no route places, extends or releases a hold: the model exists, R31 and R33 are not built',
    );
  });

  await situation(5, 'Month-end rack count at the store (BRD 3, rule 6, acceptance 9)', async () => {
    const grid = await gridFor(styleCode, manager);
    const onHand = grid.rows.find((r) => r.skuId === skuId)!.bySite.S1.onHand;
    if (onHand < 7) blocked('count a rack holding the item', `S1 holds ${onHand} pieces, too few to count a difference`);

    const small = await call<Created>(
      'POST',
      '/counts',
      {
        reference: `CNT-WT-${STAMP}`,
        siteId: s1Id,
        lines: [{ skuId, countedQuantity: onHand - 2 }],
      },
      staff,
    );
    if (small.status !== 201) blocked('the floor staff count a rack', `${small.status} ${small.data?.error ?? ''}`);
    done('the floor staff count a rack and find 2 pieces short', `status ${small.data.status ?? ''}`);

    const approved = await call<Created>(
      'POST',
      `/counts/${small.data.id}/approve`,
      { lines: [{ skuId, reason: 'MISCOUNT' }] },
      manager,
    );
    if (approved.status !== 200) {
      blocked('the store manager approves a difference of 2 (rule 6)', `${approved.status} ${approved.data?.error ?? ''}`);
    }
    done('the store manager approves a difference of 2 (rule 6)', 'adjustment posted to the ledger');

    const after = await gridFor(styleCode, manager);
    const left = after.rows.find((r) => r.skuId === skuId)!.bySite.S1.onHand;
    if (left !== onHand - 2) blocked('the stock figure follows the approved count', `${onHand} -> ${left}`);
    done('the stock figure follows the approved count', `S1 ${onHand} -> ${left}`);

    const large = await call<Created>(
      'POST',
      '/counts',
      {
        reference: `CNT-BIG-${STAMP}`,
        siteId: s1Id,
        lines: [{ skuId, countedQuantity: left - 5 }],
      },
      staff,
    );
    if (large.status !== 201) blocked('a second count finds 5 pieces short', `${large.status} ${large.data?.error ?? ''}`);

    const refused = await call<Created>(
      'POST',
      `/counts/${large.data.id}/approve`,
      { lines: [{ skuId, reason: 'THEFT_SUSPECTED' }] },
      manager,
    );
    if (refused.status < 400) {
      blocked('a difference of 5 is refused to the store manager (acceptance 9)', `accepted with ${refused.status}`);
    }
    done('a difference of 5 is refused to the store manager (acceptance 9)', `${refused.status}`);

    const escalated = await call<Created>(
      'POST',
      `/counts/${large.data.id}/approve`,
      { lines: [{ skuId, reason: 'THEFT_SUSPECTED', note: 'Escalated at the rack count' }] },
      admin,
    );
    if (escalated.status !== 200) {
      blocked('the administrator approves the large difference (rule 6)', `${escalated.status} ${escalated.data?.error ?? ''}`);
    }
    done('the administrator approves the large difference (rule 6)', 'adjustment posted to the ledger');
  });

  report();
}

function report() {
  const numbers = [...new Set(steps.map((s) => s.situation))].filter((n) => n > 0);
  const walked = numbers.filter((n) => !steps.some((s) => s.situation === n && s.outcome === 'blocked'));
  const stuck = steps.filter((s) => s.outcome === 'blocked');

  console.log(`\nSituations walked from start to finish: ${walked.length} of ${numbers.length}`);
  console.log(`Steps done: ${steps.filter((s) => s.outcome === 'done').length}, blocked: ${stuck.length}`);

  if (stuck.length) {
    console.log('\nBlocked:');
    for (const s of stuck) console.log(`  ${s.situation}. ${s.step} -- ${s.detail}`);
    console.log('\nThe walkthrough does not run from start to finish.');
  } else {
    console.log('\nEvery situation ran from start to finish.');
  }

  process.exit(stuck.length ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
