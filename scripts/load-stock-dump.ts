import { prisma } from '../prisma/client.js';
import { DEFAULT_STOCK_FILE, loadStockDump } from '../server/services/stock-load.js';

loadStockDump(process.argv[2] ?? DEFAULT_STOCK_FILE, { log: (m) => console.log(m) })
  .then(async (r) => {
    console.log(`\n${r.rowCount} rows: ${r.counts.LOADED} loaded, ${r.counts.FIXED} fixed, ${r.counts.SKIPPED} skipped`);
    console.log(`report: ${r.reportPath}`);
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
