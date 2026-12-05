import { INITIAL_CROWD_REPORTS, INITIAL_PRODUCTS } from '../data/products';
import { CrowdPriceReport, DhakaAreaId, Product } from '../types';
import {
  getSupabaseClient,
  REPORTS_TABLE,
  SupabaseReportRow,
} from './supabase';

/** The area a report can belong to — matches `CrowdPriceReport['areaId']`. */
type ReportAreaId = CrowdPriceReport['areaId'];

/** Per-store freshness metadata returned by the local backend. */
export interface StoreSyncStatus {
  storeId: string;
  state: 'live' | 'cached';
  price: number | null;
  claimedMrp?: number | null;
  inStock: boolean;
  url: string;
  scrapedAt: string;
  error?: string;
  /** True when the last scrape failed and the shown price is the previous one. */
  stale?: boolean;
}

export interface ProductSyncMeta {
  lastSyncedAt: string | null;
  stores: Record<string, StoreSyncStatus>;
}

export interface PricesPayload {
  lastSyncAt: string | null;
  products: Product[];
  reports: CrowdPriceReport[];
  syncMeta: Record<string, ProductSyncMeta>;
}

export type DataSource = 'backend' | 'static-snapshot' | 'seed';

export interface LoadResult {
  products: Product[];
  reports: CrowdPriceReport[];
  syncMeta: Record<string, ProductSyncMeta>;
  lastSyncAt: string | null;
  source: DataSource;
}

export interface SyncSummary {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  productsAttempted: number;
  productsUpdated: number;
  storesScraped: number;
  storesFailed: number;
  tcbUpdated: boolean;
  errors: { productId: string; store: string; error: string }[];
  skipped: string[];
}

const REPORTS_STORAGE_KEY = 'bazardor_reports_v1';

function isValidPayload(value: unknown): value is PricesPayload {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<PricesPayload>;
  return Array.isArray(candidate.products) && candidate.products.length > 0;
}

/**
 * Load market data, preferring the live local backend.
 *
 * Order of preference:
 *   1. `/api/prices`  — the running local Node backend (authoritative)
 *   2. `/data/prices.json` — static snapshot written by the last sync
 *   3. bundled seed data — always available, works fully offline
 */
export async function loadMarketData(): Promise<LoadResult> {
  // 1. Local backend
  try {
    const response = await fetch('/api/prices', {
      headers: { Accept: 'application/json' },
    });
    if (response.ok) {
      const data = await response.json();
      if (isValidPayload(data)) {
        return {
          products: data.products,
          reports: Array.isArray(data.reports) ? data.reports : [],
          syncMeta: data.syncMeta ?? {},
          lastSyncAt: data.lastSyncAt ?? null,
          source: 'backend',
        };
      }
    }
  } catch {
    // Backend offline — fall through to the static snapshot.
  }

  // 2. Static snapshot written by the last successful sync
  try {
    const response = await fetch('/data/prices.json', {
      headers: { Accept: 'application/json' },
    });
    if (response.ok) {
      const data = await response.json();
      if (isValidPayload(data)) {
        return {
          products: data.products,
          reports: Array.isArray(data.reports) ? data.reports : [],
          syncMeta: data.syncMeta ?? {},
          lastSyncAt: data.lastSyncAt ?? null,
          source: 'static-snapshot',
        };
      }
    }
  } catch {
    // No snapshot yet — fall through to the seed catalog.
  }

  // 3. Bundled seed data
  return {
    products: INITIAL_PRODUCTS,
    reports: INITIAL_CROWD_REPORTS,
    syncMeta: {},
    lastSyncAt: null,
    source: 'seed',
  };
}

export interface SubmitReportInput {
  productId: string;
  areaId: ReportAreaId;
  bazarNameEn: string;
  bazarNameBn: string;
  price: number;
  unitLabelBn: string;
  unitLabelEn: string;
  note?: string;
  reporterName: string;
}

export interface SubmitReportResult {
  report: CrowdPriceReport;
  flagged: boolean;
  flagReason?: string;
  /** True when the report was persisted locally because the backend was offline. */
  storedLocally: boolean;
  /** Where the report actually landed. */
  destination: 'backend' | 'supabase' | 'local';
}

/**
 * Submit a kacha bazar report.
 *
 * The report travels down a chain, and each step is a strictly better
 * place for it to be than the next:
 *
 *   1. The local backend (`POST /api/reports`) — in local development, where
 *      the Express server is running and can validate and persist it.
 *   2. Supabase — on the deployed site, where there is no backend but there
 *      is a shared table. This is what makes a report from one visitor
 *      visible to the next sync.
 *   3. `localStorage` — the last resort, so a report is never lost when the
 *      shopper is offline or the network is down.
 *
 * A validation error from a server is surfaced rather than silently
 * downgraded — a rejected price should tell the shopper it was rejected.
 */
export async function submitReport(
  input: SubmitReportInput,
): Promise<SubmitReportResult> {
  try {
    const response = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });

    if (response.ok) {
      const data = await response.json();
      return {
        report: data.report,
        flagged: Boolean(data.flagged),
        flagReason: data.flagReason,
        storedLocally: false,
        destination: 'backend',
      };
    }

    // A validation error from the server should surface, not be silently
    // downgraded to a local write.
    const data = await response.json().catch(() => ({}));
    throw new Error(data?.error ?? `Report failed with status ${response.status}`);
  } catch (err) {
    if (err instanceof Error && /status \d+/.test(err.message)) {
      throw err;
    }

    // No local backend — try the shared table.
    const supabaseResult = await submitToSupabase(input);
    if (supabaseResult) return supabaseResult;

    // Neither reachable — persist to localStorage instead.
    const localReport: CrowdPriceReport = {
      id: `rep-${Date.now()}-local`,
      productId: input.productId,
      areaId: input.areaId,
      bazarNameEn: input.bazarNameEn,
      bazarNameBn: input.bazarNameBn,
      price: Math.round(input.price),
      unitLabelBn: input.unitLabelBn,
      unitLabelEn: input.unitLabelEn,
      note: input.note,
      reporterName: input.reporterName,
      createdAt: new Date().toISOString(),
      verified: false,
    };

    const existing = readLocalReports();
    writeLocalReports([localReport, ...existing]);

    return {
      report: localReport,
      flagged: true,
      flagReason:
        'Saved on this device only — no server was reachable, so it is not yet synced to the shared store.',
      storedLocally: true,
      destination: 'local',
    };
  }
}

/**
 * Write a report to the shared Supabase table.
 *
 * Returns `null` when Supabase is not configured or the insert fails, so
 * the caller can fall through to `localStorage` rather than losing the
 * report.
 */
async function submitToSupabase(
  input: SubmitReportInput,
): Promise<SubmitReportResult | null> {
  const client = await getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from(REPORTS_TABLE)
      .insert({
        product_id: input.productId,
        area: input.areaId,
        bazar_name: input.bazarNameEn || input.bazarNameBn,
        price: Math.round(input.price),
        note: input.note ?? null,
      })
      .select('id, product_id, area, bazar_name, price, note, created_at')
      .single();

    if (error) {
      console.warn('[reports] Supabase insert failed:', error.message);
      return null;
    }

    const row = data as SupabaseReportRow;
    const report: CrowdPriceReport = {
      id: row.id,
      productId: row.product_id,
      areaId: row.area as ReportAreaId,
      bazarNameEn: row.bazar_name ?? input.bazarNameEn,
      bazarNameBn: input.bazarNameBn,
      price: Number(row.price),
      unitLabelBn: input.unitLabelBn,
      unitLabelEn: input.unitLabelEn,
      note: row.note ?? undefined,
      reporterName: input.reporterName,
      createdAt: row.created_at,
      verified: false,
    };

    return {
      report,
      flagged: false,
      storedLocally: false,
      destination: 'supabase',
    };
  } catch (err) {
    console.warn(
      '[reports] Supabase insert threw:',
      (err as Error).message,
    );
    return null;
  }
}

function readLocalReports(): CrowdPriceReport[] {
  try {
    const raw = window.localStorage.getItem(REPORTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CrowdPriceReport[]) : [];
  } catch {
    return [];
  }
}function writeLocalReports(reports: CrowdPriceReport[]): void {
  try {
    window.localStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(reports));
  } catch {
    // ignore storage errors (private mode / quota)
  }
}

/**
 * The outcome of a passively-captured shopping price.
 *
 * Passive capture is best-effort by design: the shopper is standing in a
 * bazar with one hand on a bag, so a failure to reach the backend must never
 * interrupt the trip.
 */
export interface PassiveCaptureResult {
  submitted: boolean;
  flagged: boolean;
  flagReason?: string;
  storedLocally: boolean;
}

/**
 * Submit a price the shopper recorded while shopping, for the area they are
 * standing in.
 *
 * This is the same endpoint the explicit "report price" flow uses — the
 * difference is that here the shopper already paid, so the number is an
 * observation rather than a claim.
 */
export async function submitPassiveCapture(
  input: SubmitReportInput,
): Promise<PassiveCaptureResult> {
  try {
    const result = await submitReport(input);
    return {
      submitted: true,
      flagged: result.flagged,
      flagReason: result.flagReason,
      storedLocally: result.storedLocally,
    };
  } catch {
    // A failed share must not interrupt shopping. The price stays in the
    // shopper's own session either way.
    return { submitted: false, flagged: false, storedLocally: false };
  }
}

/** Trigger a full scrape-and-update cycle across every mapped product. */
export async function syncAllPrices(): Promise<SyncSummary> {
  const response = await fetch('/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data?.error ?? `Sync failed with status ${response.status}`);
  }

  return (await response.json()) as SyncSummary;
}

export interface SingleSyncResult {
  summary: SyncSummary;
  product: Product;
  syncMeta: ProductSyncMeta | null;
}

/** Scrape a single product's mapped store URLs in real time. */
export async function syncProduct(
  productId: string,
): Promise<SingleSyncResult> {
  const response = await fetch(`/api/sync/${encodeURIComponent(productId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data?.error ?? `Sync failed with status ${response.status}`);
  }

  return (await response.json()) as SingleSyncResult;
}

export interface HealthStatus {
  status: string;
  lastSyncAt: string | null;
  mappedProductCount: number;
  productCount: number;
  reportCount: number;
  syncInProgress: boolean;
}

/** Check whether the local backend is reachable. */
export async function checkBackendHealth(): Promise<HealthStatus | null> {
  try {
    const response = await fetch('/api/health', {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    return (await response.json()) as HealthStatus;
  } catch {
    return null;
  }
}
