/**
 * Shared server-side types.
 *
 * These mirror the frontend schemas in `src/types.ts` exactly so the local
 * store can be seeded from the bundled seed data and served back to the UI
 * without any translation layer.
 */

export type PlatformId =
  | 'chaldal'
  | 'shwapno'
  | 'meenaclick'
  | 'daraz'
  | 'pandamart';

export type StoreId = 'chaldal' | 'shwapno' | 'meenabazar';

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface PlatformPrice {
  platformId: PlatformId;
  price: number;
  stock: StockStatus;
  deliveryTimeEn: string;
  deliveryTimeBn: string;
  productUrl: string;
  lastUpdatedMinsAgo: number;
}

export interface AreaLocalPrice {
  areaId: string;
  min: number;
  max: number;
  bazarNameEn: string;
  bazarNameBn: string;
  updatedAtLabelBn: string;
  updatedAtLabelEn: string;
}

export interface PriceHistoryPoint {
  date: string;
  dateBn: string;
  onlineAvg: number;
  localBazar: number;
  tcbRate: number;
}

export interface Product {
  id: string;
  nameBn: string;
  nameEn: string;
  brandBn: string;
  brandEn: string;
  category: string;
  packLabelBn: string;
  packLabelEn: string;
  unitQuantity: number;
  unitBaseBn: string;
  unitBaseEn: string;
  perUnitDivisor: number;
  perUnitLabelBn: string;
  perUnitLabelEn: string;
  isFreshProduce: boolean;
  searchKeywords: string[];
  tcbRange: {
    min: number;
    max: number;
    unitLabelBn: string;
    unitLabelEn: string;
  };
  weeklyChangePercent: number;
  platformPrices: PlatformPrice[];
  localPricesByArea: AreaLocalPrice[];
  history30d: PriceHistoryPoint[];
}

export interface CrowdPriceReport {
  id: string;
  productId: string;
  areaId: string;
  bazarNameEn: string;
  bazarNameBn: string;
  price: number;
  unitLabelBn: string;
  unitLabelEn: string;
  note?: string;
  reporterName: string;
  createdAt: string;
  verified: boolean;
  /** Set when the price looks like an outlier versus the seeded reference range. */
  flagged?: boolean;
  flagReason?: string;
}

/** Per-store freshness metadata surfaced in the product comparison modal. */
export interface StoreSyncStatus {
  storeId: StoreId;
  /** `live` = scraped successfully this run, `cached` = kept previous value. */
  state: 'live' | 'cached';
  price: number | null;
  claimedMrp?: number | null;
  inStock: boolean;
  url: string;
  scrapedAt: string;
  error?: string;
  /**
   * True when the store could not be scraped this run and the displayed price
   * is the previously stored one. Surfaced in the UI so a stale value is never
   * presented as fresh.
   */
  stale?: boolean;
}

export interface ProductSyncMeta {
  lastSyncedAt: string | null;
  stores: Record<string, StoreSyncStatus>;
}

export interface StoreSnapshot {
  products: Product[];
  reports: CrowdPriceReport[];
  syncMeta: Record<string, ProductSyncMeta>;
  lastSyncAt: string | null;
}

/** Strict scraper result contract. */
export interface ScrapeResult {
  price: number | null;
  claimedMrp?: number | null;
  inStock: boolean;
  url: string;
  scrapedAt: string;
  error?: string;
}

export interface UrlMapEntry {
  tcbKeywords: string[];
  stores: Record<StoreId, string>;
}

export type UrlMap = Record<string, UrlMapEntry>;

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
