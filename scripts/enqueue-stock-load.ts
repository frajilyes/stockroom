import { stockLoadEvents, stockLoadQueue } from '../server/jobs/queue.js';
import { DEFAULT_STOCK_FILE, type LoadResult } from '../server/services/stock-load.js';

const file = process.argv[2] ?? DEFAULT_STOCK_FILE;
const queue = stockLoadQueue();
const events = stockLoadEvents();
await events.waitUntilReady();

const job = await queue.add('load-stock-dump', { file, requestedBy: 'cli' });
console.log(`Job ${job.id} queued for ${file}. Waiting for the worker (npm run worker)...`);

try {
  const r = (await job.waitUntilFinished(events)) as LoadResult;
  console.log('\n--- Load report ---');
  console.log(`file rows                 : ${r.rowCount}`);
  console.log(`  loaded as is            : ${r.counts.LOADED}`);
  console.log(`  loaded with a fix       : ${r.counts.FIXED}`);
  console.log(`  skipped                 : ${r.counts.SKIPPED}`);
  console.log(`catalog                   : ${r.styles} styles, ${r.styleColors} style-colors, ${r.skus} SKUs`);
  console.log(`ledger (${r.documentRef})    : ${r.movementsUnderRef} entries, ${r.piecesUnderRef} pieces`);
  console.log(`written by this run       : ${r.movementsWrittenThisRun}`);
  console.log(`row-by-row report         : ${r.reportPath}`);
} finally {
  await events.close();
  await queue.close();
}
