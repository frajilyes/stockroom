import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import * as XLSX from 'xlsx';
import { prisma } from '../../prisma/client.js';

export const DEFAULT_STOCK_FILE = 'docs/KASHVI_STOCK_DUMP_18NOV.xlsx';
const COMPANY_CODE = 'KASHVI';

const DUMP_DATE = new Date('2026-11-18T00:00:00+05:30');

const SITE_COLUMNS = ['S1', 'S2', 'S3', 'S4', 'S5', 'OUT', 'GDN'] as const;

const SIZE_MAP: Record<string, string> = {
  S: 'S', M: 'M', L: 'L', XL: 'XL', XXL: 'XXL', '2XL': 'XXL',
  '38': '38', '40': '40', '42': '42', '44': '44',
  FREE: 'FREE', 'FREE SIZE': 'FREE', 'F/S': 'FREE', FREESIZE: 'FREE',
};

const COLOR_MAP: Record<string, string> = {
  MAROON: 'MAROON', MEHROON: 'MAROON', MRN: 'MAROON', WINE: 'MAROON',
  PEACH: 'PEACH', PCH: 'PEACH',
  GREY: 'GREY', GRAY: 'GREY', GRY: 'GREY',
  PINK: 'PINK', PNK: 'PINK',
  'BABY PINK': 'BABY_PINK',
  TEAL: 'TEAL', TEEL: 'TEAL', TL: 'TEAL',
  MUSTARD: 'MUSTARD', MUSTERED: 'MUSTARD', MUS: 'MUSTARD',
  GREEN: 'GREEN', GRN: 'GREEN',
  'BOTTLE GREEN': 'BOTTLE_GREEN',
  BLACK: 'BLACK', BLK: 'BLACK',
  'OFF WHITE': 'OFF_WHITE', OFFWHITE: 'OFF_WHITE', OW: 'OFF_WHITE',
  CREAM: 'CREAM',
  'NAVY BLUE': 'NAVY', NAVY: 'NAVY', NVY: 'NAVY', 'N.BLUE': 'NAVY',
};

const SEASON_MAP: Record<string, string> = {
  FEST26: 'FEST26', 'FEST-26': 'FEST26', 'FESTIVE 26': 'FEST26',
  AW26: 'AW26', 'AW 26': 'AW26', 'AUTUMN 26': 'AW26',
  SS26: 'SS26', SUMMER26: 'SS26',
  FEST25: 'FEST25', 'FESTIVE 25': 'FEST25',
  '2024': 'S2024',
  OLD: 'OLD',
};

const SUPPLIER_MAP: Record<string, string> = {
  'MALWA ETHNICS PVT': 'MALWA', 'MALWA ETHNIC': 'MALWA', 'MALWA ETHNIC WEAR': 'MALWA',
  'KOLKATA SAREE DEPO': 'KOLKATA', 'KOLKATA SAREE DEPOT': 'KOLKATA', 'K.S.DEPOT': 'KOLKATA',
  'SURAT TEXTILES': 'SURAT', 'SURAT TEX HUB': 'SURAT', 'SURAT TEXTILE HUB': 'SURAT',
  'SHREE BALAJI GARMENTS': 'BALAJI', 'SHRI BALAJI GARMENT': 'BALAJI', 'S.B.GARMENTS': 'BALAJI',
  'JAIPUR PRINT HOUSE': 'JAIPUR', JPH: 'JAIPUR', 'JAIPUR PRINTS': 'JAIPUR',
};

const FABRICS = [
  'Chanderi', 'Georgette', 'Rayon', 'Cotton', 'Linen', 'Silk', 'Crepe', 'Chiffon',
  'Velvet', 'Denim', 'Viscose', 'Lycra', 'Satin', 'Muslin', 'Khadi', 'Organza', 'Net',
];

const up = (v: unknown) => String(v ?? '').toUpperCase().replace(/\s+/g, ' ').trim();

function parseStyleCode(raw: unknown) {
  const squashed = String(raw ?? '').toUpperCase().replace(/\s+/g, '').replace(/-/g, '');
  const m = /^([A-Z]{3})(\d{4})(.*)$/.exec(squashed);
  if (!m) return { code: null as string | null, sizeSuffix: null as string | null };
  return { code: `${m[1]}-${m[2]}`, sizeSuffix: m[3] || null };
}

function parseMrp(raw: unknown) {
  if (raw === null || raw === undefined || raw === '') return { value: null, cleaned: false };
  if (typeof raw === 'number') return { value: raw > 0 ? raw : null, cleaned: false };
  const n = Number(String(raw).replace(/[^\d.]/g, ''));
  return { value: Number.isFinite(n) && n > 0 ? n : null, cleaned: true };
}

function parseReceiptDate(raw: unknown) {
  if (raw instanceof Date) return raw;
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2}|\d{4})$/.exec(s);
  if (!m) return null;
  const [, d, mo, y] = m;
  const year = y.length === 2 ? 2000 + Number(y) : Number(y);
  const iso = `${year}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}T00:00:00+05:30`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseQuantity(raw: unknown) {
  if (raw === null || raw === undefined || raw === '') return { value: 0, wasNegative: false };
  const n = Number(raw);
  if (!Number.isFinite(n)) return { value: 0, wasNegative: false };
  return n < 0 ? { value: 0, wasNegative: true } : { value: n, wasNegative: false };
}

const fabricOf = (desc: string) =>
  FABRICS.find((f) => new RegExp(`\\b${f}\\b`, 'i').test(desc)) ?? null;

export type Outcome = 'LOADED' | 'FIXED' | 'SKIPPED';

interface ParsedRow {
  rowNumber: number;
  raw: Record<string, unknown>;
  outcome: Outcome;
  messages: string[];
  styleCode: string | null;
  colorCode: string | null;
  sizeCode: string | null;
  skuCode: string | null;
  quantities: Record<string, number>;
}

export interface StockFile {
  filePath: string;
  fileName: string;
  fileHash: string;
  documentRef: string;
  bytes: Buffer;
  rows: Record<string, unknown>[];
  display: Record<string, string>[];
  columns: string[];
}

export function readStockFile(file = DEFAULT_STOCK_FILE): StockFile {
  const filePath = resolve(process.cwd(), file);
  const bytes = readFileSync(filePath);
  const fileHash = createHash('sha256').update(bytes).digest('hex');
  const wb = XLSX.read(bytes, { cellDates: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { raw: true, defval: null });
  const display = XLSX.utils.sheet_to_json<Record<string, string>>(sheet, { raw: false, defval: '' });
  const header = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, range: 0 })[0] ?? [];
  return {
    filePath,
    fileName: basename(filePath),
    fileHash,
    documentRef: `LOAD-${fileHash.slice(0, 8)}`,
    bytes,
    rows,
    display,
    columns: header.map(String),
  };
}

export const OUTCOME_LABEL: Record<Outcome, string> = {
  LOADED: 'CHARGEE',
  FIXED: 'CORRIGEE',
  SKIPPED: 'IGNOREE',
};

export interface ReportRow {
  rowNumber: number;
  outcome: Outcome;
  skuCode: string | null;
  messages: string[];
  raw: Record<string, unknown>;
}

const cell = (v: unknown) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function reportCsv(columns: string[], rows: ReportRow[]) {
  const head = ['LIGNE', 'STATUT', ...columns, 'SKU', 'CORRECTIONS'];
  const lines = rows.map((r) => [
    r.rowNumber,
    OUTCOME_LABEL[r.outcome],
    ...columns.map((c) => r.raw[c]),
    r.skuCode ?? '',
    r.messages.join(' | '),
  ].map(cell).join(';'));
  return '\uFEFF' + [head.join(';'), ...lines].join('\r\n') + '\r\n';
}

export const REPORT_DIR = 'reports';

export interface LoadResult {
  batchId: string;
  fileName: string;
  fileHash: string;
  documentRef: string;
  rowCount: number;
  counts: Record<Outcome, number>;
  styles: number;
  styleColors: number;
  skus: number;
  movementsWrittenThisRun: number;
  movementsUnderRef: number;
  piecesUnderRef: number;
  negativeCellsClamped: number;
  reportPath: string;
}

export interface LoadHooks {
  log?: (message: string) => void | Promise<void>;
  progress?: (percent: number) => void | Promise<void>;
}

export async function loadStockDump(file = DEFAULT_STOCK_FILE, hooks: LoadHooks = {}): Promise<LoadResult> {
  const log = async (m: string) => { await hooks.log?.(m); };
  const progress = async (p: number) => { await hooks.progress?.(p); };

  const src = readStockFile(file);
  const { filePath, fileHash, documentRef, rows } = src;
  await log(`Fichier ${src.fileName} : ${rows.length} lignes de donnees, empreinte ${fileHash.slice(0, 8)}`);
  await progress(5);

  const company = await prisma.company.findUnique({ where: { code: COMPANY_CODE } });
  if (!company) throw new Error(`Entreprise ${COMPANY_CODE} absente : lancer d'abord npm run db:seed`);
  const companyId = company.id;

  const byCode = <T extends { code: string; id: string }>(list: T[]) =>
    new Map(list.map((x) => [x.code, x.id]));

  const sites = byCode(await prisma.site.findMany({ where: { companyId } }));
  const sizes = byCode(await prisma.size.findMany({ where: { companyId } }));
  const colors = byCode(await prisma.color.findMany({ where: { companyId } }));
  const categories = byCode(await prisma.category.findMany({ where: { companyId } }));
  const seasons = byCode(await prisma.season.findMany({ where: { companyId } }));
  const suppliers = byCode(await prisma.supplier.findMany({ where: { companyId } }));
  const loader = await prisma.user.findFirst({
    where: { companyId, role: 'ADMINISTRATOR' }, orderBy: { email: 'asc' },
  });

  for (const code of SITE_COLUMNS) {
    if (!sites.has(code)) throw new Error(`Site ${code} absent : lancer npm run db:seed`);
  }
  const parsed: ParsedRow[] = [];
  const styleAgg = new Map<string, {
    names: Map<string, number>;
    categoryCode: string;
    fabrics: Map<string, number>;
    suppliers: Map<string, number>;
    seasons: Map<string, number>;
  }>();
  const styleColorAgg = new Map<string, { styleCode: string; colorCode: string; mrp: number | null; firstReceipt: Date | null }>();
  const skuAgg = new Map<string, {
    styleCode: string; colorCode: string; sizeCode: string;
    quantities: Record<string, number>; rowNumbers: number[];
  }>();

  let negativeCells = 0;
  let godownPieces = 0;

  for (const [index, raw] of rows.entries()) {
    const rowNumber = index + 2;
    const messages: string[] = [];
    let outcome: Outcome = 'LOADED';
    const fix = (m: string) => { messages.push(m); outcome = outcome === 'SKIPPED' ? outcome : 'FIXED'; };

    const { code: styleCode, sizeSuffix } = parseStyleCode(raw.STYLE_CD);
    if (!styleCode) {
      parsed.push({ rowNumber, raw, outcome: 'SKIPPED', messages: ['code style illisible'], styleCode: null, colorCode: null, sizeCode: null, skuCode: null, quantities: {} });
      continue;
    }
    if (String(raw.STYLE_CD ?? '').toUpperCase().trim() !== styleCode) {
      messages.push(`code style normalise : "${String(raw.STYLE_CD).trim()}" -> ${styleCode}`);
    }

    const rawSize = up(raw.SZ);
    let sizeCode = SIZE_MAP[rawSize] ?? null;
    if (!rawSize && sizeSuffix) {
      sizeCode = SIZE_MAP[up(sizeSuffix)] ?? null;
      if (sizeCode) fix(`taille absente de la colonne SZ, deduite du code style : ${sizeCode}`);
    }
    if (!sizeCode) {
      parsed.push({ rowNumber, raw, outcome: 'SKIPPED', messages: [...messages, `taille illisible : "${raw.SZ ?? ''}"`], styleCode, colorCode: null, sizeCode: null, skuCode: null, quantities: {} });
      continue;
    }
    if (rawSize && SIZE_MAP[rawSize] && rawSize !== sizeCode) {
      messages.push(`taille normalisee : ${rawSize} -> ${sizeCode}`);
    }

    const rawColor = up(raw.CLR);
    let colorCode: string;
    if (!rawColor) {
      colorCode = 'UNSPEC';
      fix('couleur absente du fichier : rattachee a "Couleur non precisee"');
    } else if (COLOR_MAP[rawColor]) {
      colorCode = COLOR_MAP[rawColor];
      if (rawColor !== colorCode.replace('_', ' ')) {
        messages.push(`couleur normalisee : "${raw.CLR}" -> ${colorCode}`);
      }
    } else {
      parsed.push({ rowNumber, raw, outcome: 'SKIPPED', messages: [...messages, `couleur inconnue : "${raw.CLR}"`], styleCode, colorCode: null, sizeCode, skuCode: null, quantities: {} });
      continue;
    }

    const rawSeason = up(raw.SEASON);
    let seasonCode: string | null = null;
    if (!rawSeason) fix('saison absente : anciennete non calculable pour ce style');
    else {
      seasonCode = SEASON_MAP[rawSeason] ?? null;
      if (!seasonCode) fix(`saison inconnue : "${raw.SEASON}" ignoree`);
      else if (rawSeason !== seasonCode) messages.push(`saison normalisee : "${raw.SEASON}" -> ${seasonCode}`);
    }

    const rawSupplier = up(raw.SUPP);
    let supplierCode: string | null = null;
    if (rawSupplier) {
      supplierCode = SUPPLIER_MAP[rawSupplier] ?? null;
      if (!supplierCode) fix(`fournisseur inconnu : "${raw.SUPP}" ignore`);
      else if (rawSupplier !== supplierCode) messages.push(`fournisseur normalise : "${raw.SUPP}" -> ${supplierCode}`);
    }

    const mrp = parseMrp(raw.MRP);
    if (mrp.cleaned && mrp.value !== null) messages.push(`MRP nettoye : "${raw.MRP}" -> ${mrp.value}`);
    if (mrp.value === null) fix(`MRP absent ou nul : valeur non chargee ("${raw.MRP ?? ''}")`);

    const receipt = parseReceiptDate(raw.RCPT_DT);
    if (!receipt) fix(`date de premiere reception absente ou illisible ("${raw.RCPT_DT ?? ''}")`);

    const quantities: Record<string, number> = {};
    for (const col of SITE_COLUMNS) {
      const q = parseQuantity(raw[col]);
      if (q.wasNegative) {
        negativeCells++;
        fix(`quantite negative en ${col} ("${raw[col]}") ramenee a 0 : le stock ne peut pas etre negatif`);
      }
      quantities[col] = q.value;
    }
    godownPieces += quantities.GDN;
    if (SITE_COLUMNS.every((c) => quantities[c] === 0)) {
      messages.push('aucun stock sur aucun site : le SKU est cree sans mouvement');
    }

    const skuCode = `${styleCode}-${colorCode}-${sizeCode}`;

    const st = styleAgg.get(styleCode) ?? {
      names: new Map(), categoryCode: styleCode.slice(0, 3),
      fabrics: new Map(), suppliers: new Map(), seasons: new Map(),
    };
    const desc = String(raw.DESC ?? '').trim();
    if (desc) st.names.set(desc, (st.names.get(desc) ?? 0) + 1);
    const fab = fabricOf(desc);
    if (fab) st.fabrics.set(fab, (st.fabrics.get(fab) ?? 0) + 1);
    if (supplierCode) st.suppliers.set(supplierCode, (st.suppliers.get(supplierCode) ?? 0) + 1);
    if (seasonCode) st.seasons.set(seasonCode, (st.seasons.get(seasonCode) ?? 0) + 1);
    styleAgg.set(styleCode, st);

    const scKey = `${styleCode}|${colorCode}`;
    const sc = styleColorAgg.get(scKey) ?? { styleCode, colorCode, mrp: null, firstReceipt: null };
    if (mrp.value !== null && sc.mrp === null) sc.mrp = mrp.value;
    if (receipt && (!sc.firstReceipt || receipt < sc.firstReceipt)) sc.firstReceipt = receipt;
    styleColorAgg.set(scKey, sc);

    const skuKey = `${scKey}|${sizeCode}`;
    const existing = skuAgg.get(skuKey);
    if (existing) {
      for (const col of SITE_COLUMNS) existing.quantities[col] += quantities[col];
      existing.rowNumbers.push(rowNumber);
      fix(`ligne fusionnee avec la ligne ${existing.rowNumbers[0]} : meme style, couleur et taille`);
    } else {
      skuAgg.set(skuKey, { styleCode, colorCode, sizeCode, quantities: { ...quantities }, rowNumbers: [rowNumber] });
    }

    parsed.push({ rowNumber, raw, outcome, messages, styleCode, colorCode, sizeCode, skuCode, quantities });
  }

  await progress(25);

  await prisma.style.createMany({
    skipDuplicates: true,
    data: [...styleAgg.entries()].map(([code, agg]) => {
      const best = (m: Map<string, number>) =>
        [...m.entries()].sort((a, b) =>
          b[1] - a[1] || a[0].length - b[0].length ||
          Number(a[0] === a[0].toUpperCase()) - Number(b[0] === b[0].toUpperCase()))[0]?.[0] ?? null;
      const name = best(agg.names) ?? code;
      return {
        companyId, code, name,
        categoryId: categories.get(agg.categoryCode)!,
        fabric: best(agg.fabrics),
        supplierId: best(agg.suppliers) ? suppliers.get(best(agg.suppliers)!)! : null,
        seasonId: best(agg.seasons) ? seasons.get(best(agg.seasons)!)! : null,
      };
    }),
  });

  const styleIds = new Map(
    (await prisma.style.findMany({ where: { companyId }, select: { id: true, code: true } }))
      .map((s) => [s.code, s.id]),
  );

  await prisma.styleColor.createMany({
    skipDuplicates: true,
    data: [...styleColorAgg.values()].map((sc) => ({
      styleId: styleIds.get(sc.styleCode)!,
      colorId: colors.get(sc.colorCode)!,
      mrp: sc.mrp,
      firstReceiptAt: sc.firstReceipt,
    })),
  });

  const styleColorIds = new Map(
    (await prisma.styleColor.findMany({
      where: { style: { companyId } },
      select: { id: true, style: { select: { code: true } }, color: { select: { code: true } } },
    })).map((sc) => [`${sc.style.code}|${sc.color.code}`, sc.id]),
  );

  await prisma.sku.createMany({
    skipDuplicates: true,
    data: [...skuAgg.values()].map((s) => ({
      companyId,
      styleColorId: styleColorIds.get(`${s.styleCode}|${s.colorCode}`)!,
      sizeId: sizes.get(s.sizeCode)!,
      code: `${s.styleCode}-${s.colorCode}-${s.sizeCode}`,
    })),
  });

  const skuIds = new Map(
    (await prisma.sku.findMany({ where: { companyId }, select: { id: true, code: true } }))
      .map((s) => [s.code, s.id]),
  );

  await log(`Catalogue : ${styleIds.size} styles, ${styleColorIds.size} style-couleurs, ${skuIds.size} SKU`);
  await progress(50);

  const toWrite: { skuId: string; siteId: string; quantity: number; occurredAt: Date }[] = [];
  for (const s of skuAgg.values()) {
    const sc = styleColorAgg.get(`${s.styleCode}|${s.colorCode}`)!;
    const occurredAt = sc.firstReceipt ?? DUMP_DATE;
    const skuId = skuIds.get(`${s.styleCode}-${s.colorCode}-${s.sizeCode}`)!;
    for (const col of SITE_COLUMNS) {
      if (s.quantities[col] > 0) {
        toWrite.push({ skuId, siteId: sites.get(col)!, quantity: s.quantities[col], occurredAt });
      }
    }
  }

  const note = `Stock d'ouverture charge depuis ${basename(filePath)}`;
  const written = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${documentRef}))`;
    const already = await tx.stockMovement.count({ where: { companyId, documentRef } });
    if (already > 0) return 0;
    for (let i = 0; i < toWrite.length; i += 500) {
      const chunk = toWrite.slice(i, i + 500);
      await tx.$executeRaw`
        INSERT INTO stock_movement
          (company_id, occurred_at, sku_id, site_id, kind, quantity, document_ref, note, recorded_by_id)
        SELECT ${companyId}::uuid, t.occurred_at, t.sku_id, t.site_id, 'OPENING'::movement_kind,
               t.quantity, ${documentRef}, ${note}, ${loader?.id ?? null}::uuid
        FROM unnest(
          ${chunk.map((c) => c.skuId)}::uuid[],
          ${chunk.map((c) => c.siteId)}::uuid[],
          ${chunk.map((c) => c.quantity)}::numeric[],
          ${chunk.map((c) => c.occurredAt)}::timestamptz[]
        ) AS t(sku_id, site_id, quantity, occurred_at)`;
    }
    return toWrite.length;
  }, { timeout: 300_000, maxWait: 60_000 });

  await log(written > 0
    ? `Stock d'ouverture : ${written} ecritures au grand livre sous ${documentRef}`
    : `Stock d'ouverture : deja present sous ${documentRef}, rien n'est reecrit`);
  await progress(75);

  const ledger = await prisma.stockMovement.aggregate({
    where: { companyId, documentRef },
    _count: true,
    _sum: { quantity: true },
  });

  const counts: Record<Outcome, number> = { LOADED: 0, FIXED: 0, SKIPPED: 0 };
  for (const p of parsed) counts[p.outcome]++;

  const summary = {
    columns: src.columns,
    documentRef,
    styles: styleIds.size,
    styleColors: styleColorIds.size,
    skus: skuIds.size,
    movements: ledger._count,
    pieces: Number(ledger._sum.quantity ?? 0),
    negativeCellsClamped: negativeCells,
    godownPiecesTakenAtFaceValue: godownPieces,
    openPoints: [
      'BRD point 5 : les quantites de l entrepot (colonne GDN) sont chargees comme des pieces. Si certaines sont des sets, elles devront etre corrigees par ajustement.',
      'BRD point 6 : les tailles lettres et les tailles chiffrees restent distinctes.',
    ],
  };

  const batchData = {
    fileName: src.fileName,
    status: 'SUCCEEDED' as const,
    rowCount: parsed.length,
    loadedCount: counts.LOADED,
    fixedCount: counts.FIXED,
    skippedCount: counts.SKIPPED,
    createdById: loader?.id ?? null,
    finishedAt: new Date(),
    summary,
  };

  const rowData = (batchId: string) => parsed.map((p) => ({
    importBatchId: batchId,
    rowNumber: p.rowNumber,
    outcome: p.outcome,
    skuId: p.skuCode ? (skuIds.get(p.skuCode) ?? null) : null,
    messages: p.messages,
    raw: src.display[p.rowNumber - 2],
  }));

  const batchId = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'import:' + fileHash}))`;
    const previous = await tx.importBatch.findMany({
      where: { companyId, fileHash },
      orderBy: { startedAt: 'asc' },
      select: { id: true },
    });
    let id: string;
    if (previous.length > 0) {
      id = previous[0].id;
      if (previous.length > 1) {
        await tx.importBatch.deleteMany({ where: { id: { in: previous.slice(1).map((b) => b.id) } } });
      }
      await tx.importRow.deleteMany({ where: { importBatchId: id } });
      await tx.importBatch.update({ where: { id }, data: { ...batchData, startedAt: new Date() } });
    } else {
      id = (await tx.importBatch.create({ data: { companyId, fileHash, ...batchData } })).id;
    }
    const data = rowData(id);
    for (let i = 0; i < data.length; i += 500) {
      await tx.importRow.createMany({ data: data.slice(i, i + 500) });
    }
    return id;
  }, { timeout: 300_000, maxWait: 60_000 });

  await progress(90);

  const reportRows: ReportRow[] = parsed.map((p) => ({
    rowNumber: p.rowNumber, outcome: p.outcome, skuCode: p.skuCode, messages: p.messages, raw: src.display[p.rowNumber - 2],
  }));
  mkdirSync(REPORT_DIR, { recursive: true });
  const reportPath = join(REPORT_DIR, `rapport-${src.fileName.replace(/\.[^.]+$/, '')}-${fileHash.slice(0, 8)}.csv`);
  writeFileSync(reportPath, reportCsv(src.columns, reportRows));

  await log(`Rapport : ${parsed.length} lignes (${counts.LOADED} chargees, ${counts.FIXED} corrigees, ${counts.SKIPPED} ignorees) -> ${reportPath}`);
  await progress(100);

  return {
    batchId,
    fileName: src.fileName,
    fileHash,
    documentRef,
    rowCount: parsed.length,
    counts,
    styles: styleIds.size,
    styleColors: styleColorIds.size,
    skus: skuIds.size,
    movementsWrittenThisRun: written,
    movementsUnderRef: ledger._count,
    piecesUnderRef: Number(ledger._sum.quantity ?? 0),
    negativeCellsClamped: negativeCells,
    reportPath,
  };
}
