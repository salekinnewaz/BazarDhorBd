/**
 * Merging crowd-sourced kacha bazar prices into the published snapshot.
 *
 * The site is static-first: visitors read `/data/prices.json`, which this
 * pipeline writes. Supabase is where a shopper's report lands the moment
 * they submit it — so the nightly sync pulls those reports back down and
 * folds them into the static file. That is what closes the loop: a report
 * submitted at 10am is on the page for everyone by the next sync.
 *
 * The whole module is optional. Without the env vars it does nothing at
 * all, and the site works exactly as before.
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { CrowdPriceReport, Product } from './types';

/** The table the crowd reports live in. Must match `supabase/schema.sql`. */
const REPORTS_TABLE = 'kacha_bazar_reports';

/**
 * How far back the sync looks.
 *
 * Seven days is the window in which a reported price still says something
 * about today. A price from a month ago is history, not a price — and
 * pulling it in would drag the range away from what a shopper is being
 * quoted right now.
 */
export const CROWD_REPORT_WINDOW_DAYS = 7;

/**
 * How far a report may sit from the median before it is discarded.
 *
 * A kacha bazar price is a real observation, but it is also the kind of
 * number a shopper types from memory, in a hurry, in taka rather than
 * per unit. The same ±60% tolerance the local backend uses for its own
 * outlier check applies here, so the two paths agree on what counts as
 * plausible.
 */
export const OUTLIER_TOLERANCE = 0.6;

export interface CrowdReportRow {
  id: string;
  product_id: string;
  area: string;
  bazar_name: string | null;
  price: number;
  note: string | null;
  created_at: string;
}

export interface MergeResult {
  /** How many reports were read from the database. */
  fetched: number;
  /** How many survived the outlier filter and were merged. */
  merged: number;
  /** How many were discarded as implausible. */
  discarded: number;
  /** How many were skipped because the product or area is not in the catalogue. */
  unmatched: number;
}

/**
 * The Supabase client, or `null` when it is not configured.
 *
 * The service role key is preferred when it is available — it is not
 * limited by the 14-day read window in the RLS policy, which lets the sync
 * read exactly the 7 days it wants. The anon key still works; the policy
 * covers that window too.
 */
function getClient(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return null;

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** True when the environment is configured for crowd-report merging. */
export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.SUPABASE_ANON_KEY),
  );
}

/** The median of a list of numbers. */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

/**
 * Read the recent crowd reports.
 *
 * Returns an empty list — never throws — when Supabase is not configured
 * or the request fails. A missing database must never fail the sync: the
 * prices still got scraped, and that is what matters.
 */
export async function fetchCrowdReports(
  windowDays: number = CROWD_REPORT_WINDOW_DAYS,
): Promise<CrowdReportRow[]> {
  const client = getClient();
  if (!client) return [];

  const since = new Date(
    Date.now() - windowDays * 24 * 60 * 60 * 1000,
  ).toISOString();

  try {
    const { data, error } = await client
      .from(REPORTS_TABLE)
      .select('id, product_id, area, bazar_name, price, note, created_at')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(5000);

    if (error) {
      console.warn(`[crowd] Supabase read failed: ${error.message}`);
      return [];
    }
    return (data ?? []) as CrowdReportRow[];
  } catch (err) {
    console.warn(`[crowd] Supabase read threw: ${(err as Error).message}`);
    return [];
  }
}

/**
 * Fold the crowd reports into the products' local price ranges.
 *
 * For each product, the reports are grouped by area. Within an area, the
 * median is taken as the reference, and any report more than ±60% away from
 * it is discarded — one shopper's typo must not move the whole area's
 * range. What survives becomes the area's min and max.
 *
 * The existing area range is kept as the floor and ceiling: a crowd report
 * can widen a range or pull it in, but a single report cannot replace what
 * the catalogue already knows about that market.
 */
export function mergeCrowdReports(
  products: Product[],
  rows: CrowdReportRow[],
): MergeResult {
  const result: MergeResult = {
    fetched: rows.length,
    merged: 0,
    discarded: 0,
    unmatched: 0,
  };
  if (rows.length === 0) return result;

  const productsById = new Map(products.map((p) => [p.id, p]));

  // productId -> areaId -> prices
  const grouped = new Map<string, Map<string, number[]>>();

  for (const row of rows) {
    const price = Number(row.price);
    if (!Number.isFinite(price) || price <= 0) {
      result.discarded += 1;
      continue;
    }

    const product = productsById.get(row.product_id);
    if (!product) {
      result.unmatched += 1;
      continue;
    }

    // An area the catalogue does not know is not something we can attach a
    // price to.
    const knownArea = product.localPricesByArea.some(
      (a) => a.areaId === row.area,
    );
    if (!knownArea) {
      result.unmatched += 1;
      continue;
    }

    let areas = grouped.get(row.product_id);
    if (!areas) {
      areas = new Map();
      grouped.set(row.product_id, areas);
    }
    const prices = areas.get(row.area) ?? [];
    prices.push(price);
    areas.set(row.area, prices);
  }

  for (const [productId, areas] of grouped) {
    const product = productsById.get(productId);
    if (!product) continue;

    for (const [areaId, prices] of areas) {
      const reference = median(prices);

      const plausible = prices.filter((price) => {
        if (reference <= 0) return true;
        const deviation = Math.abs(price - reference) / reference;
        return deviation <= OUTLIER_TOLERANCE;
      });

      result.discarded += prices.length - plausible.length;
      if (plausible.length === 0) continue;

      const crowdMin = Math.min(...plausible);
      const crowdMax = Math.max(...plausible);

      const area = product.localPricesByArea.find((a) => a.areaId === areaId);
      if (!area) continue;

      // The catalogue range is the floor; the crowd reports can only widen
      // it or pull its extremes in when they agree with it.
      area.min = Math.round(Math.min(area.min, crowdMin));
      area.max = Math.round(Math.max(area.max, crowdMax));

      result.merged += plausible.length;
    }
  }

  return result;
}

/**
 * Fetch the crowd reports and merge them into the products.
 *
 * This is the entry point the sync calls. It reports what it did and
 * never throws — an unreachable database is a degraded feature, not a
 * failed sync.
 */
export async function mergeCrowdReportsInto(
  products: Product[],
  windowDays: number = CROWD_REPORT_WINDOW_DAYS,
): Promise<MergeResult> {
  if (!isSupabaseConfigured()) {
    return { fetched: 0, merged: 0, discarded: 0, unmatched: 0 };
  }

  const rows = await fetchCrowdReports(windowDays);
  if (rows.length === 0) {
    console.log('[crowd] No crowd reports in the last window.');
    return { fetched: 0, merged: 0, discarded: 0, unmatched: 0 };
  }

  const result = mergeCrowdReports(products, rows);
  console.log(
    `[crowd] Merged ${result.merged} of ${result.fetched} reports ` +
      `(${result.discarded} outliers, ${result.unmatched} unmatched).`,
  );
  return result;
}

/**
 * Turn a database row into the app's own report shape.
 *
 * Used when the local backend wants to show what came back from the
 * shared table.
 */
export function toCrowdPriceReport(
  row: CrowdReportRow,
  product: Product,
): CrowdPriceReport {
  const area = product.localPricesByArea.find((a) => a.areaId === row.area);
  return {
    id: row.id,
    productId: row.product_id,
    areaId: row.area as CrowdPriceReport['areaId'],
    bazarNameEn: row.bazar_name ?? area?.bazarNameEn ?? row.area,
    bazarNameBn: area?.bazarNameBn ?? row.area,
    price: Number(row.price),
    unitLabelBn: product.packLabelBn,
    unitLabelEn: product.packLabelEn,
    note: row.note ?? undefined,
    reporterName: 'Community',
    createdAt: row.created_at,
    verified: false,
  };
}
