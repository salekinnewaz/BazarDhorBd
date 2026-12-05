/**
 * The sync audit.
 *
 * A fast diagnostic that reads the two files the pipeline depends on — the
 * URL map and the published snapshot — and says, in one screen, what is
 * actually working and what is not.
 *
 * It is deliberately browser-free and network-free: it runs in a second,
 * so it can be the first thing the CI job does. A catalogue that is going
 * to fail the scrape should be visible in the log *before* the slow part
 * runs, not after.
 *
 * Run with `npm run sync:audit`.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const URL_MAP_PATH = path.resolve(__dirname, 'url-map.json');
const PRICES_PATH = path.resolve(
  __dirname,
  '../public/data/prices.json',
);

/** The stores the scrapers know how to read. */
const STORES = ['chaldal', 'shwapno', 'meenabazar'] as const;

/**
 * How far a price may sit from its product's median before it is called
 * suspicious. The same tolerance the sync uses for its own outlier check.
 */
const OUTLIER_TOLERANCE = 0.6;

interface UrlMapEntry {
  tcbKeywords?: string[];
  stores?: Record<string, string>;
}

interface SnapshotProduct {
  id: string;
  nameBn: string;
  nameEn: string;
  tcbRange: { min: number; max: number };
  platformPrices: { platformId: string; price: number }[];
}

interface SnapshotStore {
  storeId: string;
  state: string;
  price: number | null;
  error?: string;
  stale?: boolean;
}

interface Snapshot {
  lastSyncAt?: string | null;
  products: SnapshotProduct[];
  syncMeta: Record<
    string,
    { lastSyncedAt: string; stores: Record<string, SnapshotStore> }
  >;
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as T;
  } catch {
    return null;
  }
}

/** Pad a string to a column width. */
function pad(value: string, width: number): string {
  const text = value.length > width ? `${value.slice(0, width - 1)}…` : value;
  return text.padEnd(width);
}

/** A section heading. */
function heading(title: string): void {
  console.log('');
  console.log(title);
  console.log('─'.repeat(title.length));
}

/**
 * The median of a list of numbers.
 */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function main(): void {
  const urlMap = readJson<Record<string, UrlMapEntry>>(URL_MAP_PATH);
  const snapshot = readJson<Snapshot>(PRICES_PATH);

  if (!urlMap) {
    console.error(`[audit] url-map.json unreadable at ${URL_MAP_PATH}`);
    process.exitCode = 1;
    return;
  }
  if (!snapshot) {
    console.error(`[audit] prices.json unreadable at ${PRICES_PATH}`);
    process.exitCode = 1;
    return;
  }

  const productIds = Object.keys(urlMap);
  const productCount = snapshot.products.length;

  console.log('');
  console.log('  Sync audit — BazarDor BD');
  console.log('  ' + '─'.repeat(58));
  console.log(`  Products in the URL map : ${productIds.length}`);
  console.log(`  Products in the snapshot : ${productCount}`);
  console.log(
    `  Last sync                : ${snapshot.lastSyncAt ?? 'never'}`,
  );

  /* --- 1. Mapped vs unmapped URLs per store --- */
  heading('Store URL coverage');
  console.log(
    `  ${pad('store', 14)}${pad('mapped', 9)}${pad('unmapped', 10)}coverage`,
  );

  const unmappedProducts: Record<string, string[]> = {};
  for (const store of STORES) unmappedProducts[store] = [];

  for (const [productId, entry] of Object.entries(urlMap)) {
    for (const store of STORES) {
      const url = entry.stores?.[store] ?? '';
      if (!url.trim()) unmappedProducts[store].push(productId);
    }
  }

  let anyMapped = false;
  for (const store of STORES) {
    const mapped = productIds.length - unmappedProducts[store].length;
    if (mapped > 0) anyMapped = true;
    const coverage =
      productIds.length > 0
        ? `${Math.round((mapped / productIds.length) * 100)}%`
        : '0%';
    console.log(
      `  ${pad(store, 14)}${pad(String(mapped), 9)}${pad(
        String(unmappedProducts[store].length),
        10,
      )}${coverage}`,
    );
  }

  if (!anyMapped) {
    console.log('');
    console.log(
      '  ! No store URLs are mapped. The scrapers will record "unmapped" for',
    );
    console.log(
      '    every product and the previous price will be kept. Paste real URLs',
    );
    console.log('    into server/url-map.json to make the sync do anything.');
  } else {
    for (const store of STORES) {
      if (unmappedProducts[store].length === 0) continue;
      const shown = unmappedProducts[store].slice(0, 5).join(', ');
      const more = unmappedProducts[store].length > 5
        ? `, +${unmappedProducts[store].length - 5} more`
        : '';
      console.log('');
      console.log(`  ${store} still unmapped: ${shown}${more}`);
    }
  }

  /* --- 2. Stale stores --- */
  heading('Stale stores');
  const staleCounts: Record<string, number> = {};
  let staleTotal = 0;

  for (const [, meta] of Object.entries(snapshot.syncMeta ?? {})) {
    for (const [storeId, store] of Object.entries(meta.stores ?? {})) {
      if (store.stale || store.state !== 'live') {
        staleCounts[storeId] = (staleCounts[storeId] ?? 0) + 1;
        staleTotal += 1;
      }
    }
  }

  if (staleTotal === 0) {
    console.log('  None — every store returned a live price.');
  } else {
    for (const store of STORES) {
      const count = staleCounts[store] ?? 0;
      if (count === 0) continue;
      console.log(`  ${pad(store, 14)}${count} stale`);
    }
    console.log(`  ${'total'.padEnd(14)}${staleTotal}`);
  }

  /* --- 3. Missing TCB rates --- */
  heading('TCB reference rates');
  const missingTcb: string[] = [];
  let withoutTcbKeywords = 0;

  for (const product of snapshot.products) {
    const range = product.tcbRange;
    if (!range || !Number.isFinite(range.min) || range.min <= 0) {
      missingTcb.push(product.id);
    }
    const entry = urlMap[product.id];
    if (!entry?.tcbKeywords?.length) withoutTcbKeywords += 1;
  }

  console.log(`  Products missing a rate : ${missingTcb.length}`);
  console.log(`  Products missing keywords: ${withoutTcbKeywords}`);
  if (missingTcb.length > 0) {
    const shown = missingTcb.slice(0, 8).join(', ');
    const more = missingTcb.length > 8 ? `, +${missingTcb.length - 8} more` : '';
    console.log(`  ${shown}${more}`);
  }

  /* --- 4. Suspicious price outliers --- */
  heading('Price outliers');
  const outliers: { product: string; source: string; price: number; median: number }[] = [];

  for (const product of snapshot.products) {
    const reference = median([
      ...product.platformPrices.map((p) => p.price),
      product.tcbRange?.min ?? 0,
      product.tcbRange?.max ?? 0,
    ]);
    if (reference <= 0) continue;

    for (const offer of product.platformPrices) {
      if (!Number.isFinite(offer.price) || offer.price <= 0) continue;
      const deviation = Math.abs(offer.price - reference) / reference;
      if (deviation > OUTLIER_TOLERANCE) {
        outliers.push({
          product: product.id,
          source: offer.platformId,
          price: offer.price,
          median: Math.round(reference),
        });
      }
    }
  }

  if (outliers.length === 0) {
    console.log('  None — every price is within ±60% of its reference.');
  } else {
    console.log(`  ${pad('product', 26)}${pad('store', 14)}${pad('price', 9)}reference`);
    for (const o of outliers.slice(0, 15)) {
      console.log(
        `  ${pad(o.product, 26)}${pad(o.source, 14)}${pad(
          `৳${o.price}`,
          9,
        )}৳${o.median}`,
      );
    }
    if (outliers.length > 15) {
      console.log(`  … and ${outliers.length - 15} more.`);
    }
  }

  /* --- 5. Verdict --- */
  console.log('');
  console.log('  ' + '─'.repeat(58));
  const warnings: string[] = [];
  if (!anyMapped) warnings.push('no store URLs are mapped');
  if (staleTotal > 0) warnings.push(`${staleTotal} stale store entries`);
  if (missingTcb.length > 0) warnings.push(`${missingTcb.length} products lack a TCB rate`);
  if (outliers.length > 0) warnings.push(`${outliers.length} price outliers`);

  if (warnings.length === 0) {
    console.log('  All clear — the catalogue and the snapshot agree.');
  } else {
    console.log(`  ${warnings.length} thing(s) to look at: ${warnings.join('; ')}.`);
  }
  console.log('');
}

main();
