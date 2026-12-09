import { stockLoadEvents, stockLoadQueue } from '../server/jobs/queue.js';
import { DEFAULT_STOCK_FILE, type LoadResult } from '../server/services/stock-load.js';

const file = process.argv[2] ?? DEFAULT_STOCK_FILE;
const queue = stockLoadQueue();
const events = stockLoadEvents();
await events.waitUntilReady();

const job = await queue.add('load-stock-dump', { file, requestedBy: 'cli' });
console.log(`Tache ${job.id} ajoutee a la file pour ${file}. En attente du worker (npm run worker)...`);

try {
  const r = (await job.waitUntilFinished(events)) as LoadResult;
  console.log('\n--- Rapport de chargement ---');
  console.log(`lignes du fichier          : ${r.rowCount}`);
  console.log(`  chargees telles quelles  : ${r.counts.LOADED}`);
  console.log(`  chargees avec correction : ${r.counts.FIXED}`);
  console.log(`  ignorees                 : ${r.counts.SKIPPED}`);
  console.log(`catalogue                  : ${r.styles} styles, ${r.styleColors} style-couleurs, ${r.skus} SKU`);
  console.log(`grand livre (${r.documentRef}) : ${r.movementsUnderRef} ecritures, ${r.piecesUnderRef} pieces`);
  console.log(`ecrites par ce passage     : ${r.movementsWrittenThisRun}`);
  console.log(`rapport ligne par ligne    : ${r.reportPath}`);
} finally {
  await events.close();
  await queue.close();
}
