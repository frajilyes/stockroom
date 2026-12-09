import { prisma } from './client.js';
import { hashPassword } from '../server/auth/password.js';

const SEED_PASSWORD = process.env.SEED_PASSWORD ?? 'Kashvi@2026';

export const COMPANY_CODE = 'KASHVI';

const SITES = [
  { code: 'S1', name: 'Store S1', kind: 'STORE', address: null },
  { code: 'S2', name: 'Store S2', kind: 'STORE', address: null },
  { code: 'S3', name: 'Store S3', kind: 'STORE', address: null },
  { code: 'S4', name: 'Store S4', kind: 'STORE', address: null },
  { code: 'S5', name: 'Store S5', kind: 'STORE', address: null },
  { code: 'OUT', name: 'Dewas Naka Outlet', kind: 'OUTLET', address: 'Dewas Naka, Indore' },
  {
    code: 'GDN', name: 'Palda Godown', kind: 'GODOWN',
    address: '27, Palda Industrial Area, Indore 452020',
  },
] as const;

const USERS = [
  { email: 'nikhil.jain@kashvi.example', fullName: 'Nikhil Jain', role: 'ADMINISTRATOR', sites: 'ALL' },
  { email: 'admin.nominee@kashvi.example', fullName: 'Administrateur (nomine)', role: 'ADMINISTRATOR', sites: 'ALL' },
  { email: 'farukh.sheikh@kashvi.example', fullName: 'Farukh Sheikh', role: 'GODOWN_INCHARGE', sites: ['GDN'] },
  { email: 'godown.assistant@kashvi.example', fullName: 'Assistant entrepot', role: 'GODOWN_INCHARGE', sites: ['GDN'] },
  { email: 'pooja.solanki@kashvi.example', fullName: 'Pooja Solanki', role: 'MERCHANDISER', sites: 'ALL' },
  { email: 'merch.junior@kashvi.example', fullName: 'Merchandiser (junior)', role: 'MERCHANDISER', sites: 'ALL' },
  { email: 'manager.s1@kashvi.example', fullName: 'Responsable Store S1', role: 'STORE_MANAGER', sites: ['S1'] },
  { email: 'manager.s2@kashvi.example', fullName: 'Responsable Store S2', role: 'STORE_MANAGER', sites: ['S2'] },
  { email: 'manager.s3@kashvi.example', fullName: 'Responsable Store S3', role: 'STORE_MANAGER', sites: ['S3'] },
  { email: 'manager.s4@kashvi.example', fullName: 'Responsable Store S4', role: 'STORE_MANAGER', sites: ['S4'] },
  { email: 'manager.s5@kashvi.example', fullName: 'Responsable Store S5', role: 'STORE_MANAGER', sites: ['S5'] },
  { email: 'manager.out@kashvi.example', fullName: 'Responsable Dewas Naka Outlet', role: 'STORE_MANAGER', sites: ['OUT'] },
  { email: 'vente.s1@kashvi.example', fullName: 'Personnel de vente S1', role: 'STORE_STAFF', sites: ['S1'] },
  { email: 'dinesh.agrawal@kashvi.example', fullName: 'Dinesh Agrawal', role: 'VIEWER', sites: 'ALL' },
] as const;

const SEASONS = [
  { code: 'FEST26', name: 'Festive 2026', isCurrent: true },
  { code: 'AW26', name: 'Autumn / Winter 2026', isCurrent: true },
  { code: 'SS26', name: 'Spring / Summer 2026', isCurrent: false },
  { code: 'FEST25', name: 'Festive 2025', isCurrent: false },
  { code: 'S2024', name: 'Saison 2024', isCurrent: false },
  { code: 'OLD', name: 'Ancienne saison, non precisee', isCurrent: false },
] as const;

const SUPPLIERS = [
  { code: 'MALWA', name: 'Malwa Ethnic Wear' },
  { code: 'KOLKATA', name: 'Kolkata Saree Depot' },
  { code: 'SURAT', name: 'Surat Textile Hub' },
  { code: 'BALAJI', name: 'Shree Balaji Garments' },
  { code: 'JAIPUR', name: 'Jaipur Print House' },
] as const;

const CATEGORIES = [
  { code: 'KRT', name: 'Kurta', segment: 'ETHNIC' },
  { code: 'KST', name: 'Kurta Dupatta Set', segment: 'ETHNIC' },
  { code: 'DUP', name: 'Dupatta', segment: 'ETHNIC' },
  { code: 'SAR', name: 'Saree', segment: 'ETHNIC' },
  { code: 'PLZ', name: 'Palazzo', segment: 'ETHNIC' },
  { code: 'DRS', name: 'Dress', segment: 'CASUAL' },
  { code: 'TOP', name: 'Top, Tunic & Shirt', segment: 'CASUAL' },
  { code: 'LEG', name: 'Legging', segment: 'CASUAL' },
] as const;

const SIZES = [
  { code: 'S', label: 'Small', kind: 'LETTER', sortOrder: 10 },
  { code: 'M', label: 'Medium', kind: 'LETTER', sortOrder: 20 },
  { code: 'L', label: 'Large', kind: 'LETTER', sortOrder: 30 },
  { code: 'XL', label: 'Extra Large', kind: 'LETTER', sortOrder: 40 },
  { code: 'XXL', label: 'Double Extra Large', kind: 'LETTER', sortOrder: 50 },
  { code: '38', label: '38', kind: 'NUMERIC', sortOrder: 60 },
  { code: '40', label: '40', kind: 'NUMERIC', sortOrder: 70 },
  { code: '42', label: '42', kind: 'NUMERIC', sortOrder: 80 },
  { code: '44', label: '44', kind: 'NUMERIC', sortOrder: 90 },
  { code: 'FREE', label: 'Free Size', kind: 'FREE', sortOrder: 100 },
] as const;

const COLORS = [
  { code: 'MAROON', name: 'Maroon', hex: '#800000' },
  { code: 'PEACH', name: 'Peach', hex: '#FFCBA4' },
  { code: 'GREY', name: 'Grey', hex: '#808080' },
  { code: 'PINK', name: 'Pink', hex: '#FFC0CB' },
  { code: 'BABY_PINK', name: 'Baby Pink', hex: '#F4C2C2' },
  { code: 'TEAL', name: 'Teal', hex: '#008080' },
  { code: 'MUSTARD', name: 'Mustard', hex: '#E1AD01' },
  { code: 'GREEN', name: 'Green', hex: '#008000' },
  { code: 'BOTTLE_GREEN', name: 'Bottle Green', hex: '#006A4E' },
  { code: 'BLACK', name: 'Black', hex: '#000000' },
  { code: 'OFF_WHITE', name: 'Off White', hex: '#FAF9F6' },
  { code: 'CREAM', name: 'Cream', hex: '#FFFDD0' },
  { code: 'NAVY', name: 'Navy Blue', hex: '#000080' },
  { code: 'UNSPEC', name: 'Couleur non precisee', hex: null },
] as const;

async function main() {
  const company = await prisma.company.upsert({
    where: { code: COMPANY_CODE },
    update: { name: 'Kashvi Apparel Retail', city: 'Indore' },
    create: { code: COMPANY_CODE, name: 'Kashvi Apparel Retail', city: 'Indore' },
  });
  const companyId = company.id;

  const siteIds = new Map<string, string>();
  for (const s of SITES) {
    const row = await prisma.site.upsert({
      where: { companyId_code: { companyId, code: s.code } },
      update: { name: s.name, kind: s.kind, address: s.address },
      create: { companyId, code: s.code, name: s.name, kind: s.kind, address: s.address },
    });
    siteIds.set(s.code, row.id);
  }

  for (const u of USERS) {
    const sites = u.sites === 'ALL' ? [...siteIds.values()] : u.sites.map((c) => siteIds.get(c)!);
    const passwordHash = await hashPassword(SEED_PASSWORD);
    const user = await prisma.user.upsert({
      where: { companyId_email: { companyId, email: u.email } },
      update: { fullName: u.fullName, role: u.role, passwordHash },
      create: { companyId, email: u.email, fullName: u.fullName, role: u.role, passwordHash },
    });
    await prisma.userSite.deleteMany({ where: { userId: user.id } });
    await prisma.userSite.createMany({
      data: sites.map((siteId) => ({ userId: user.id, siteId })),
    });
  }

  for (const s of SEASONS) {
    await prisma.season.upsert({
      where: { companyId_code: { companyId, code: s.code } },
      update: { name: s.name, isCurrent: s.isCurrent },
      create: { companyId, ...s },
    });
  }

  for (const s of SUPPLIERS) {
    await prisma.supplier.upsert({
      where: { companyId_code: { companyId, code: s.code } },
      update: { name: s.name },
      create: { companyId, ...s },
    });
  }

  for (const c of CATEGORIES) {
    await prisma.category.upsert({
      where: { companyId_code: { companyId, code: c.code } },
      update: { name: c.name, segment: c.segment },
      create: { companyId, ...c },
    });
  }

  for (const s of SIZES) {
    await prisma.size.upsert({
      where: { companyId_code: { companyId, code: s.code } },
      update: { label: s.label, kind: s.kind, sortOrder: s.sortOrder },
      create: { companyId, ...s },
    });
  }

  for (const c of COLORS) {
    await prisma.color.upsert({
      where: { companyId_code: { companyId, code: c.code } },
      update: { name: c.name, hex: c.hex },
      create: { companyId, ...c },
    });
  }

  const [sites, users, seasons, suppliers, categories, sizes, colors] = await Promise.all([
    prisma.site.count({ where: { companyId } }),
    prisma.user.count({ where: { companyId } }),
    prisma.season.count({ where: { companyId } }),
    prisma.supplier.count({ where: { companyId } }),
    prisma.category.count({ where: { companyId } }),
    prisma.size.count({ where: { companyId } }),
    prisma.color.count({ where: { companyId } }),
  ]);

  console.log(
    `Kashvi Apparel Retail : ${sites} sites, ${users} comptes, ${seasons} saisons, ` +
      `${suppliers} fournisseurs, ${categories} categories, ${sizes} tailles, ${colors} couleurs.`,
  );
  console.log('Catalogue et stock : npm run db:load');
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
