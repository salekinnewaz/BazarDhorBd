import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  CrowdPriceReport,
  PLATFORM_DELIVERY_TIME,
  PlatformId,
  Product,
  ProductSyncMeta,
  StoreSnapshot,
} from './types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DATA_DIR = path.resolve(__dirname, 'data');
export const STORE_PATH = path.join(DATA_DIR, 'store.json');
export const PUBLIC_SNAPSHOT_PATH = path.resolve(
  __dirname,
  '..',
  'public',
  'data',
  'prices.json',
);

export const HISTORY_LIMIT = 30;

/** Reports deviating more than this share from the reference price are flagged. */
export const OUTLIER_TOLERANCE = 0.6;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

/**
 * Write JSON atomically: write to a sibling temp file, then rename over the
 * target. A rename is atomic on POSIX, so a crash mid-write can never leave a
 * truncated store.json behind.
 */
function writeJsonAtomic(target: string, data: unknown): void {
  ensureDataDir();
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, target);
}

function emptySnapshot(): StoreSnapshot {
  return {
    products: [],
    reports: [],
    syncMeta: {},
    lastSyncAt: null,
  };
}

let cache: StoreSnapshot | null = null;

/**
 * The catalogue as it was shipped, kept separately from the live snapshot so
 * the two can be compared: the snapshot holds the prices the last sync
 * wrote, this holds the reference the catalogue ships with.
 */
let seedProducts: Product[] = [];

/**
 * Load the seed catalog from the frontend bundle. The seed modules are plain
 * TypeScript with no browser dependencies, so they can be imported directly by
 * the Node backend and stay the single source of truth for the catalog.
 */
async function loadSeedData(): Promise<{
  products: Product[];
  reports: CrowdPriceReport[];
}> {
  const productsModule = await import('../src/data/products');
  const products = productsModule.INITIAL_PRODUCTS as Product[];
  const reports = (productsModule.INITIAL_CROWD_REPORTS ??
    []) as CrowdPriceReport[];
  seedProducts = products;
  return { products, reports };
}

export async function initStore(): Promise<StoreSnapshot> {
  ensureDataDir();

  // The seed catalogue is loaded either way: it is the fallback reference for
  // products the government bulletin cannot price.
  const seed = await loadSeedData();

  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoreSnapshot>;
      cache = {
        products: parsed.products ?? [],
        reports: parsed.reports ?? [],
        syncMeta: parsed.syncMeta ?? {},
        lastSyncAt: parsed.lastSyncAt ?? null,
      };
      return cache;
    } catch (err) {
      console.warn(
        `[db] store.json is unreadable (${(err as Error).message}); reseeding from bundled catalog.`,
      );
    }
  }

  cache = {
    products: seed.products,
    reports: seed.reports,
    syncMeta: {},
    lastSyncAt: null,
  };
  persist();
  console.log(
    `[db] Seeded store.json with ${seed.products.length} products and ${seed.reports.length} reports.`,
  );
  return cache;
}

function requireCache(): StoreSnapshot {
  if (!cache) {
    throw new Error('Store not initialised — call initStore() first.');
  }
  return cache;
}

export function getSnapshot(): StoreSnapshot {
  return requireCache();
}

export function getProducts(): Product[] {
  return requireCache().products;
}

/**
 * The catalogue's own TCB range for a product.
 *
 * The bulletin does not price every product — tea, detergent and tissue are
 * not among the commodities it tracks — so those products keep the reference
 * range the catalogue ships with. A product the bulletin cannot price falls
 * back to this rather than to whatever the last sync happened to write: a
 * rate the bulletin never published is not a rate worth keeping.
 */
export function getSeedTcbRange(productId: string): Product['tcbRange'] | null {
  const seeded = seedProducts.find((p) => p.id === productId);
  return seeded ? seeded.tcbRange : null;
}

/** Matches the ISO date key the sync writes, e.g. "2026-12-05". */
const ISO_DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Bring the seeded history's TCB series onto the scale of the live bulletin.
 *
 * The seeded catalogue shipped TCB ranges that were wrong for a number of
 * commodities — a dozen of eggs was listed at ৳150 when the bulletin prices
 * one at ৳43 — and its 30-day history carries those same wrong numbers. The
 * chart plots `tcbRate` on the same axis as the pack-level retail averages,
 * so leaving the old points in place would draw a cliff from the last
 * known rate to today's real one.
 *
 * Each seeded point is rebuilt from the catalogue's own series for that date
 * and scaled by the factor that maps the seeded range onto the bulletin's
 * range. Their shape — how the rate moved over the month — is preserved;
 * only their level changes. Because the source is the catalogue rather than
 * the stored value, running this twice gives the same result.
 *
 * @returns the number of historical points that were rescaled.
 */
export function rescaleHistoryTcbRate(
  product: Product,
  newRate: number,
): number {
  const seeded = seedProducts.find((p) => p.id === product.id);
  const seedRate = seeded?.tcbRange.min ?? 0;
  if (!seeded || seedRate <= 0 || newRate <= 0) return 0;

  const factor = newRate / seedRate;
  if (Math.abs(factor - 1) < 0.02) return 0;

  // The catalogue's own series, keyed by the date each point carries.
  const seedSeries = new Map(
    seeded.history30d.map((point) => [point.date, point.tcbRate]),
  );

  let rescaled = 0;
  for (const point of product.history30d) {
    // Seeded points are dated "Nov 05"; points the sync wrote carry the ISO
    // date key and are already on the bulletin's scale.
    if (ISO_DATE_KEY.test(point.date)) continue;
    const seedValue = seedSeries.get(point.date);
    if (seedValue === undefined || seedValue <= 0) continue;
    point.tcbRate = Math.round(seedValue * factor);
    rescaled += 1;
  }
  return rescaled;
}

export function getReports(): CrowdPriceReport[] {
  return requireCache().reports;
}

export function getProduct(productId: string): Product | undefined {
  return requireCache().products.find((p) => p.id === productId);
}

export function getSyncMeta(productId: string): ProductSyncMeta {
  return (
    requireCache().syncMeta[productId] ?? {
      lastSyncedAt: null,
      stores: {},
    }
  );
}

/** Persist the in-memory snapshot to disk atomically. */
export function persist(): void {
  if (!cache) return;
  writeJsonAtomic(STORE_PATH, cache);
}

/**
 * Mirror the snapshot to `public/data/prices.json` so a static build (vite
 * preview, no backend running) can still serve the latest synced prices.
 */
export function publishPublicSnapshot(): void {
  if (!cache) return;
  const target = PUBLIC_SNAPSHOT_PATH;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  writeJsonAtomic(target, {
    lastSyncAt: cache.lastSyncAt,
    products: cache.products,
    reports: cache.reports,
    syncMeta: cache.syncMeta,
  });
}

/**
 * Append or update today's history point for a product. Capped at 30 entries;
 * the oldest is dropped when the cap is exceeded.
 */
export function upsertHistoryPoint(
  product: Product,
  dateKey: string,
  dateLabel: string,
  dateLabelBn: string,
): void {
  const onlinePrices = product.platformPrices
    .map((p) => p.price)
    .filter((p) => Number.isFinite(p) && p > 0);
  const onlineAvg =
    onlinePrices.length > 0
      ? Math.round(onlinePrices.reduce((a, b) => a + b, 0) / onlinePrices.length)
      : product.history30d[product.history30d.length - 1]?.onlineAvg ?? 0;

  const localPoints = product.localPricesByArea.map((a) => (a.min + a.max) / 2);
  const localBazar =
    localPoints.length > 0
      ? Math.round(localPoints.reduce((a, b) => a + b, 0) / localPoints.length)
      : product.history30d[product.history30d.length - 1]?.localBazar ?? 0;

  const tcbRate = product.tcbRange.min;

  const existing = product.history30d.find((pt) => pt.date === dateKey);
  if (existing) {
    existing.onlineAvg = onlineAvg;
    existing.localBazar = localBazar;
    existing.tcbRate = tcbRate;
    return;
  }

  product.history30d.push({
    date: dateKey,
    dateBn: dateLabelBn,
    onlineAvg,
    localBazar,
    tcbRate,
  });

  if (product.history30d.length > HISTORY_LIMIT) {
    product.history30d = product.history30d.slice(-HISTORY_LIMIT);
  }
}

/**
 * Apply a freshly scraped store price to a product's platformPrices.
 *
 * Safety guards: a price of 0, NaN or null is never written. When the scrape
 * fails we keep the previous price and mark the store stale so the UI can
 * show "cached" instead of pretending the value is fresh.
 *
 * An offer that is not there is created. The offers are retired when a store
 * is reached and says it does not stock the product, and a store that starts
 * stocking it again must be able to say so — otherwise the retirement would
 * be permanent, and the store's price would never come back even though it
 * is now being read correctly.
 */
export function applyStorePrice(
  product: Product,
  platformId: PlatformId,
  scraped: { price: number | null; inStock: boolean; url: string },
): { applied: boolean; reason?: string } {
  if (
    scraped.price === null ||
    !Number.isFinite(scraped.price) ||
    scraped.price <= 0
  ) {
    return { applied: false, reason: 'invalid_price' };
  }

  let offer = product.platformPrices.find((p) => p.platformId === platformId);
  if (!offer) {
    const delivery = PLATFORM_DELIVERY_TIME[platformId];
    offer = {
      platformId,
      price: 0,
      stock: 'in_stock',
      deliveryTimeEn: delivery.en,
      deliveryTimeBn: delivery.bn,
      productUrl: scraped.url,
      lastUpdatedMinsAgo: 0,
    };
    product.platformPrices.push(offer);
  }

  offer.price = Math.round(scraped.price);
  offer.stock = scraped.inStock ? 'in_stock' : 'out_of_stock';
  offer.lastUpdatedMinsAgo = 0;
  if (scraped.url) {
    offer.productUrl = scraped.url;
  }
  return { applied: true };
}

/**
 * Remove a store's offer from a product.
 *
 * An offer is retired when the store was reached and answered that it does
 * not sell this product. The stored price then belonged to something else —
 * the seed catalogue filed mustard oil under soybean oil and cumin rice
 * under BR-28 — and a price the shopper can act on but is wrong about is
 * worse than no price at all, because it also feeds the average and the
 * "lowest price" figure.
 */
export function retireStoreOffer(
  product: Product,
  platformId: PlatformId,
): { retired: boolean } {
  const index = product.platformPrices.findIndex(
    (p) => p.platformId === platformId,
  );
  if (index === -1) return { retired: false };
  product.platformPrices.splice(index, 1);
  return { retired: true };
}

export interface AddReportInput {
  productId: string;
  areaId: string;
  bazarNameEn: string;
  bazarNameBn: string;
  price: number;
  unitLabelBn: string;
  unitLabelEn: string;
  note?: string;
  reporterName: string;
}

export interface AddReportResult {
  report: CrowdPriceReport;
  flagged: boolean;
  flagReason?: string;
}

/**
 * Validate and persist a community kacha bazar report.
 *
 * Outlier sanity check: a price more than ±60% away from the product's
 * reference range is still stored (it is real user data) but flagged so the
 * UI can mark it as unverified rather than silently discarding it.
 *
 * The reference range (`tcbRange`) is stored per pack, while a report may be
 * submitted per unit (৳/kg). We compare against the local bazar range, which
 * the app already treats as the same basis as report prices, and only fall
 * back to the TCB range when no local range exists.
 */
export function addReport(input: AddReportInput): AddReportResult {
  const snapshot = requireCache();
  const product = snapshot.products.find((p) => p.id === input.productId);

  if (!product) {
    throw new Error(`Unknown product: ${input.productId}`);
  }
  if (!Number.isFinite(input.price) || input.price <= 0) {
    throw new Error('Price must be a positive number.');
  }
  if (!input.areaId) {
    throw new Error('Area is required.');
  }
  if (!input.reporterName?.trim()) {
    throw new Error('Reporter name is required.');
  }

  // The local bazar range is the same price basis the app uses when it merges
  // crowd reports into the displayed range, so it is the correct reference.
  const localMins = product.localPricesByArea.map((a) => a.min);
  const localMaxs = product.localPricesByArea.map((a) => a.max);
  const referenceMin = localMins.length > 0 ? Math.min(...localMins) : product.tcbRange.min;
  const referenceMax = localMaxs.length > 0 ? Math.max(...localMaxs) : product.tcbRange.max;

  let flagged = false;
  let flagReason: string | undefined;

  if (referenceMin > 0 && referenceMax > 0) {
    const reference = (referenceMin + referenceMax) / 2;
    const deviation = Math.abs(input.price - reference) / reference;
    if (deviation > OUTLIER_TOLERANCE) {
      flagged = true;
      const direction = input.price > reference ? 'above' : 'below';
      flagReason = `${Math.round(deviation * 100)}% ${direction} the reference range (৳${referenceMin}–${referenceMax})`;
    }
  }

  const report: CrowdPriceReport = {
    id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    productId: input.productId,
    areaId: input.areaId,
    bazarNameEn: input.bazarNameEn,
    bazarNameBn: input.bazarNameBn,
    price: Math.round(input.price),
    unitLabelBn: input.unitLabelBn,
    unitLabelEn: input.unitLabelEn,
    note: input.note,
    reporterName: input.reporterName.trim(),
    createdAt: new Date().toISOString(),
    verified: !flagged,
    flagged,
    flagReason,
  };

  snapshot.reports.unshift(report);
  persist();
  publishPublicSnapshot();

  return { report, flagged, flagReason };
}
