import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  applyStorePrice,
  getProducts,
  getSeedTcbRange,
  getSnapshot,
  getSyncMeta,
  persist,
  publishPublicSnapshot,
  rescaleHistoryTcbRate,
  upsertHistoryPoint,
} from './db';
import { closeBrowser, createSession } from './scrapers/browser';
import { buildPriceBand, ProductMatch } from './scrapers/extract';
import { scrapeChaldal } from './scrapers/chaldal';
import { scrapeMeenaBazar } from './scrapers/meenabazar';
import { scrapeShwapno } from './scrapers/shwapno';
import { scrapeTcb, toPackRange, refreshLabelRate } from './scrapers/tcb';
import { mergeCrowdReportsInto } from './supabase-reports';
import { Product, StoreId, SyncSummary, UrlMap } from './types';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const URL_MAP_PATH = path.resolve(__dirname, 'url-map.json');

export function loadUrlMap(): UrlMap {
  if (!fs.existsSync(URL_MAP_PATH)) {
    console.warn(`[sync] url-map.json missing at ${URL_MAP_PATH}`);
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(URL_MAP_PATH, 'utf-8')) as UrlMap;
  } catch (err) {
    console.warn(`[sync] url-map.json unreadable: ${(err as Error).message}`);
    return {};
  }
}

/** Today's date key in the Asia/Dhaka timezone, e.g. "2026-12-05". */
export function dhakaDateKey(date = new Date()): string {
  // en-CA renders as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function dhakaDateLabel(date = new Date()): { date: string; dateBn: string } {
  const datePart = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
  const [month, day, year] = datePart.replace(',', '').split(' ');

  const monthBn: Record<string, string> = {
    Jan: 'জানু', Feb: 'ফেব', Mar: 'মার্চ', Apr: 'এপ্রি', May: 'মে', Jun: 'জুন',
    Jul: 'জুলা', Aug: 'আগ', Sep: 'সেপ্ট', Oct: 'অক্টো', Nov: 'নভে', Dec: 'ডিসে',
  };

  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  const toBn = (value: string) =>
    value.replace(/\d/g, (d) => bnDigits[Number(d)] ?? d);

  return {
    date: `${day} ${month}`,
    dateBn: `${toBn(day)} ${monthBn[month] ?? month}`,
  };
}

/** Maps a scraper store id onto the frontend platform id it feeds. */
const STORE_TO_PLATFORM: Record<StoreId, string> = {
  chaldal: 'chaldal',
  shwapno: 'shwapno',
  meenabazar: 'meenaclick',
};

/**
 * A scraped price that differs from the previously stored price by more than
 * this share triggers a warning — such a jump is far more likely to be a
 * parsing artefact than a genuine market move.
 */
export const DEVIATION_WARNING_THRESHOLD = 0.7;

/**
 * Split a brand label into individual brand terms.
 *
 * "Rashid / Pran Premium" yields ["rashid", "pran"], so a storefront card
 * whose own slug mentions one of them can be recognised as the same product.
 * Generic qualifiers ("premium", "standard") are dropped: they would match
 * half the catalogue and tell us nothing.
 */
export function splitBrandTerms(...brandLabels: string[]): string[] {
  const generic = new Set([
    'premium',
    'standard',
    'boiled',
    'fresh',
    'brand',
    'limited',
    'original',
    'classic',
    'gold',
    'packaged',
    'packed',
    'packet',
    'bag',
    'bottle',
    'pet',
    'loose',
  ]);

  const terms = new Set<string>();
  for (const label of brandLabels) {
    for (const part of String(label ?? '').split(/[/,|&]/)) {
      for (const word of part.trim().toLowerCase().split(/\s+/)) {
        if (word.length < 3) continue;
        if (generic.has(word)) continue;
        terms.add(word);
      }
    }
  }
  return [...terms];
}

/**
 * Drop the brand terms that are really part of the product's own name.
 *
 * A brand label such as "Teer / Fresh Packaged Atta" describes the *product*
 * ("atta") as much as the brand, and a term that names the product must not
 * be down-weighted to a mere brand hint — otherwise "corn flour" would beat
 * "atta" simply because "flour" is a rarer word.
 */
export function brandTermsOnly(
  brandTerms: string[],
  productName: string,
): string[] {
  const name = productName.toLowerCase();
  return brandTerms.filter((term) => !name.includes(term));
}

/**
 * Render the daily social card from the freshly published snapshot.
 *
 * The card is a nice-to-have, not a core output: a font CDN hiccup or a
 * layout overflow must not fail the whole price sync, because the prices are
 * what actually matter. A failure here is logged and swallowed.
 */
async function publishDailyCard(): Promise<void> {
  try {
    const { generateDailyCard } = await import('./generate-daily-card');
    const result = await generateDailyCard();
    console.log(
      `[sync] Wrote ${result.outputPath} (${result.itemCount} items)`,
    );
  } catch (err) {
    console.warn(`[sync] Daily card not generated: ${(err as Error).message}`);
  }
}

export interface SyncOptions {
  limit?: number;
  productId?: string;
  dryRun?: boolean;
  /** Skip the TCB PDF fetch (useful for fast smoke runs). */
  skipTcb?: boolean;
}

export async function runSync(options: SyncOptions = {}): Promise<SyncSummary> {
  const startedAt = new Date();
  const summary: SyncSummary = {
    startedAt: startedAt.toISOString(),
    finishedAt: startedAt.toISOString(),
    durationMs: 0,
    productsAttempted: 0,
    productsUpdated: 0,
    storesScraped: 0,
    storesFailed: 0,
    tcbUpdated: false,
    errors: [],
    skipped: [],
  };

  const urlMap = loadUrlMap();
  const allProducts = getProducts();

  let targets: Product[] = allProducts.filter((p) => urlMap[p.id]);
  if (options.productId) {
    targets = allProducts.filter((p) => p.id === options.productId);
    if (targets.length === 0) {
      throw new Error(`Unknown product: ${options.productId}`);
    }
  }
  if (options.limit !== undefined && options.limit > 0) {
    targets = targets.slice(0, options.limit);
  }

  summary.productsAttempted = targets.length;

  if (targets.length === 0) {
    summary.finishedAt = new Date().toISOString();
    summary.durationMs = Date.now() - startedAt.getTime();
    return summary;
  }

  const { context, close } = await createSession();
  const session = { context };

  try {
    // ---- TCB (deterministic, no browser needed) ----
    if (!options.skipTcb && !options.productId) {
      const tcb = await scrapeTcb(urlMap);
      const tcbEntries = Object.entries(tcb.ranges);
      if (tcbEntries.length > 0) {
        summary.tcbUpdated = true;
        let applied = 0;
        let kept = 0;
        let restored = 0;
        let rescaledPoints = 0;

        for (const product of allProducts) {
          const range = tcb.ranges[product.id];
          if (!range) {
            // The bulletin does not price this product (tea, detergent,
            // tissue). The catalogue's own range is the reference then —
            // and it is also the right value to fall back to, because the
            // number the last sync happened to write was never a rate the
            // bulletin published.
            if (options.dryRun) continue;
            const seed = getSeedTcbRange(product.id);
            if (
              seed &&
              (product.tcbRange.min !== seed.min ||
                product.tcbRange.max !== seed.max)
            ) {
              product.tcbRange.min = seed.min;
              product.tcbRange.max = seed.max;
              product.tcbRange.unitLabelBn = seed.unitLabelBn;
              product.tcbRange.unitLabelEn = seed.unitLabelEn;
              restored += 1;
            }
            continue;
          }

          if (options.dryRun) continue;

          // The bulletin quotes a rate per unit of its own; the product's
          // tcbRange holds the price of the whole pack, so the rate is scaled
          // to the pack size before it is stored. A product whose unit
          // cannot be reconciled with the bulletin's yields no rate, and the
          // previous one is kept.
          const rate = toPackRange(
            range,
            product.unitBaseEn,
            product.unitQuantity,
            product.perUnitDivisor,
          );
          if (!rate) {
            kept += 1;
            continue;
          }

          product.tcbRange.min = rate.pack.min;
          product.tcbRange.max = rate.pack.max;
          applied += 1;

          // The seeded history carries TCB rates from the catalogue's own
          // (sometimes wrong) scale. Rescale them onto the bulletin's so the
          // chart's TCB line stays continuous instead of cliffing to today's
          // real rate.
          rescaledPoints += rescaleHistoryTcbRate(product, rate.pack.min);

          // The label shows the per-unit rate, which the bulletin changes on
          // every update, so it is refreshed alongside the numbers.
          product.tcbRange.unitLabelBn = refreshLabelRate(
            product.tcbRange.unitLabelBn,
            rate.perUnit,
          );
          product.tcbRange.unitLabelEn = refreshLabelRate(
            product.tcbRange.unitLabelEn,
            rate.perUnit,
          );
        }

        console.log(
          `[sync] TCB: updated ${applied} ranges` +
            (kept > 0 ? `, kept ${kept} (unit not comparable)` : '') +
            (restored > 0 ? `, restored ${restored} to catalogue rates` : '') +
            (rescaledPoints > 0
              ? `, rescaled ${rescaledPoints} history points`
              : '') +
            ` (${tcb.pdfUrl})`,
        );
      } else {
        console.warn(`[sync] TCB: no ranges extracted (${tcb.error ?? 'unknown'}) — keeping previous rates.`);
      }
    }

    // ---- Store scrapes ----
    for (const product of targets) {
      const entry = urlMap[product.id];
      if (!entry) {
        summary.skipped.push(product.id);
        continue;
      }

      const meta = getSyncMeta(product.id);
      const stores: Record<string, unknown> = { ...(meta.stores ?? {}) };
      let productChanged = false;

      // Accept only prices in a plausible band around what we already know
      // this product costs. Search pages are full of numbers that look like
      // prices (result counts, page numbers) that must never overwrite a
      // valid price.
      const band = buildPriceBand([
        ...product.platformPrices.map((p) => p.price),
        product.tcbRange.min,
        product.tcbRange.max,
        ...product.localPricesByArea.map((a) => a.min),
        ...product.localPricesByArea.map((a) => a.max),
      ]);

      // Identity hints so a search-results page can be narrowed to this
      // specific product: its keywords, its brand names and its pack size.
      // The extractor scores brand terms at a reduced weight, so a brand
      // name that also appears in the keyword list cannot outrank a real
      // product-name match.
      const match: ProductMatch = {
        keywords: product.searchKeywords,
        brands: brandTermsOnly(
          splitBrandTerms(product.brandEn, product.brandBn),
          `${product.nameEn} ${product.nameBn}`,
        ),
        packSize: `${product.unitQuantity} ${product.unitBaseEn}`,
      };

      for (const storeId of ['chaldal', 'shwapno', 'meenabazar'] as StoreId[]) {
        const url = entry.stores?.[storeId] ?? '';
        const platformId = STORE_TO_PLATFORM[storeId];

        if (!url) {
          // No URL pasted yet — record it cleanly and keep the previous price.
          stores[storeId] = {
            storeId,
            state: 'cached',
            price: null,
            inStock: true,
            url: '',
            scrapedAt: new Date().toISOString(),
            error: 'unmapped',
            stale: true,
          };
          summary.skipped.push(`${product.id}:${storeId}`);
          continue;
        }

        let result;
        try {
          if (storeId === 'chaldal') {
            result = await scrapeChaldal(session.context, url, band, match);
          } else if (storeId === 'shwapno') {
            result = await scrapeShwapno(session.context, url, band, match);
          } else {
            result = await scrapeMeenaBazar(session.context, url, band, match);
          }
        } catch (err) {
          result = {
            price: null,
            inStock: false,
            url,
            scrapedAt: new Date().toISOString(),
            error: (err as Error).message,
          };
        }

        if (result.price === null || !Number.isFinite(result.price) || result.price <= 0) {
          // Safety guard: never overwrite a valid price with 0/NaN/null.
          summary.storesFailed += 1;
          summary.errors.push({
            productId: product.id,
            store: storeId,
            error: result.error ?? 'price_not_found',
          });
          stores[storeId] = {
            storeId,
            state: 'cached',
            price: null,
            inStock: result.inStock,
            url: result.url || url,
            scrapedAt: result.scrapedAt,
            error: result.error ?? 'price_not_found',
            stale: true,
          };
          continue;
        }

        summary.storesScraped += 1;

        // Sudden-deviation guard: a price that moved more than 70% against the
        // price we already believe is almost always a parsing artefact rather
        // than a real market move, so we warn loudly before trusting it.
        const previousOffer = product.platformPrices.find(
          (p) => p.platformId === platformId,
        );
        const previousPrice = previousOffer?.price ?? 0;
        if (previousPrice > 0 && Number.isFinite(result.price)) {
          const deviation = Math.abs(result.price - previousPrice) / previousPrice;
          if (deviation > DEVIATION_WARNING_THRESHOLD) {
            const direction = result.price > previousPrice ? 'up' : 'down';
            console.warn(
              `[sync] ${product.id}/${storeId}: price ${direction} ${Math.round(
                deviation * 100,
              )}% (৳${previousPrice} → ৳${result.price}) — verify before trusting.`,
            );
            summary.errors.push({
              productId: product.id,
              store: storeId,
              error: `price_deviation_${Math.round(deviation * 100)}pct_${direction}`,
            });
          }
        }

        if (!options.dryRun) {
          const applied = applyStorePrice(product, platformId as never, {
            price: result.price,
            inStock: result.inStock,
            url: result.url || url,
          });
          if (applied.applied) {
            productChanged = true;
          }
        }

        stores[storeId] = {
          storeId,
          state: 'live',
          price: result.price,
          claimedMrp: result.claimedMrp ?? null,
          inStock: result.inStock,
          url: result.url || url,
          scrapedAt: result.scrapedAt,
          stale: false,
        };
      }

      if (!options.dryRun) {
        const { date, dateBn } = dhakaDateLabel();
        upsertHistoryPoint(product, dhakaDateKey(), date, dateBn);

        const snapshot = getSnapshot();
        snapshot.syncMeta[product.id] = {
          lastSyncedAt: new Date().toISOString(),
          stores: stores as never,
        };
      }

      if (productChanged) {
        summary.productsUpdated += 1;
      }
    }
  } finally {
    await close();
    await closeBrowser();
  }

  if (!options.dryRun) {
    const snapshot = getSnapshot();

    // Fold in the crowd-sourced kacha bazar prices, if a database is
    // configured. This is what makes a report submitted by a shopper reach
    // everyone else: it lands in the shared table, and the next sync brings
    // it into the static snapshot the site is served from.
    //
    // It runs before the snapshot is published so the merged prices are in
    // the file that gets committed. Without the env vars it does nothing.
    await mergeCrowdReportsInto(snapshot.products);

    snapshot.lastSyncAt = new Date().toISOString();
    persist();
    publishPublicSnapshot();
    console.log(`[sync] Wrote store.json and public/data/prices.json`);

    // The social card is derived from the snapshot that was just published,
    // so it is regenerated here — otherwise tomorrow's card would still show
    // yesterday's prices.
    await publishDailyCard();
  }

  summary.finishedAt = new Date().toISOString();
  summary.durationMs = Date.now() - startedAt.getTime();
  return summary;
}

/** Parse CLI flags: --limit=N, --product=<id>, --dry-run, --skip-tcb */
export function parseArgs(argv: string[]): SyncOptions {
  const options: SyncOptions = {};
  for (const arg of argv) {
    if (arg.startsWith('--limit=')) {
      const value = Number(arg.slice('--limit='.length));
      if (Number.isFinite(value) && value > 0) options.limit = value;
    } else if (arg.startsWith('--product=')) {
      options.productId = arg.slice('--product='.length).trim();
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--skip-tcb') {
      options.skipTcb = true;
    }
  }
  return options;
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const options = parseArgs(process.argv.slice(2));
  const { initStore } = await import('./db');
  await initStore();

  console.log('[sync] Starting…', options);
  const summary = await runSync(options);
  console.log('[sync] Done:', JSON.stringify(summary, null, 2));
}
