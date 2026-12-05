export type Language = 'bn' | 'en';

export type ThemeMode = 'light' | 'dark';

export type MainTab = 'compare' | 'list' | 'tcb';

export type CategoryId =
  | 'all'
  | 'rice-lentils'
  | 'oil'
  | 'veggies-spices'
  | 'protein'
  | 'dairy-essentials'
  | 'household';

export type PlatformId =
  | 'chaldal'
  | 'shwapno'
  | 'meenaclick'
  | 'daraz'
  | 'pandamart';

export type DhakaAreaId =
  | 'all-dhaka'
  | 'mirpur'
  | 'dhanmondi'
  | 'uttara'
  | 'mohakhali'
  | 'gulshan-banani'
  | 'mohammadpur'
  | 'karwan-bazar'
  | 'rampura-badda';

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface PlatformConfig {
  id: PlatformId;
  nameEn: string;
  nameBn: string;
  shortName: string;
  deliveryFee: number;
  freeDeliveryThreshold: number;
  estimatedDeliveryEn: string;
  estimatedDeliveryBn: string;
  accentHex: string;
  baseUrl: string;
}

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
  areaId: Exclude<DhakaAreaId, 'all-dhaka'>;
  min: number;
  max: number;
  bazarNameEn: string;
  bazarNameBn: string;
  updatedAtLabelBn: string;
  updatedAtLabelEn: string;
}

export interface PriceHistoryPoint {
  date: string; // e.g., "Nov 05"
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
  category: Exclude<CategoryId, 'all'>;
  packLabelBn: string;
  packLabelEn: string;
  unitQuantity: number; // e.g. 5 for 5kg, 1 for 1kg, 0.25 for 250g, 12 for 12pcs
  unitBaseBn: string; // e.g. "কেজি", "লিটার", "হালি", "ডজন", "পিস"
  unitBaseEn: string; // e.g. "kg", "L", "hali", "doz", "pc"
  perUnitDivisor: number; // converts pack price to standard per-unit display
  perUnitLabelBn: string; // e.g. "কেজি", "লিটার", "পিস", "হালি"
  perUnitLabelEn: string; // e.g. "kg", "L", "pc", "4 pcs"
  isFreshProduce: boolean; // used by Split-Cart Optimizer (Local Kacha Bazar vs Online Packaged)
  searchKeywords: string[]; // Bangla + English + Banglish aliases
  tcbRange: {
    min: number;
    max: number;
    unitLabelBn: string;
    unitLabelEn: string;
  };
  weeklyChangePercent: number; // negative means price dropped, positive means hiked
  platformPrices: PlatformPrice[];
  localPricesByArea: AreaLocalPrice[];
  history30d: PriceHistoryPoint[];
}

export interface CartItem {
  productId: string;
  quantity: number;
}

export interface CrowdPriceReport {
  id: string;
  productId: string;
  areaId: Exclude<DhakaAreaId, 'all-dhaka'>;
  bazarNameEn: string;
  bazarNameBn: string;
  price: number;
  unitLabelBn: string;
  unitLabelEn: string;
  note?: string;
  reporterName: string;
  createdAt: string; // ISO string
  verified: boolean;
}

export interface PlatformBasketBreakdown {
  platform: PlatformConfig;
  subtotal: number;
  deliveryFee: number;
  total: number;
  freeDeliveryUnlocked: boolean;
  amountToFreeDelivery: number;
  outOfStockCount: number;
  itemBreakdown: {
    productId: string;
    nameBn: string;
    nameEn: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }[];
}

export interface SplitCartSavings {
  freshItemsCount: number;
  packagedItemsCount: number;
  localBazarSubtotal: number;
  onlinePackagedPlatform: PlatformConfig;
  onlinePackagedSubtotal: number;
  onlinePackagedDeliveryFee: number;
  combinedTotal: number;
  extraSavingsVsBestSingleOnline: number;
  savingsVsMostExpensiveOnline: number;
}

export interface CartOptimizationResult {
  platformsSorted: PlatformBasketBreakdown[];
  bestSinglePlatform: PlatformBasketBreakdown | null;
  mostExpensivePlatform: PlatformBasketBreakdown | null;
  savingsVsMostExpensive: number;
  splitCart: SplitCartSavings | null;
}

/* ------------------------------------------------------------------ */
/* Shopping Mode                                                       */
/* ------------------------------------------------------------------ */

/**
 * What the shopper actually paid for one line of the basket.
 *
 * Recorded in Shopping Mode while the shopper stands in the bazar, which is
 * the only moment the real transaction price is observable.
 */
export interface ShoppingEntry {
  /** The price the shopper was asked for, in Taka, for the whole line. */
  paidPrice: number;
  /** When the entry was recorded (ISO string). */
  recordedAt: string;
  /**
   * The line quantity the price was recorded for.
   *
   * A price is only a fact about a specific quantity — three kilos of onion
   * at ৳112 is not the price of one kilo. Keeping the quantity alongside
   * the price lets the app drop the observation when the shopper changes
   * the line it was meant for.
   */
  quantity: number;
}

/** A line of the basket, annotated with what the shopper actually paid. */
export interface ShoppingLine {
  productId: string;
  quantity: number;
  /** The price the estimator predicted for this line. */
  estimatedPrice: number;
  /** The price the shopper actually paid, once known. */
  entry: ShoppingEntry | null;
}

/** The running tally of the shopping trip. */
export interface ShoppingSession {
  lines: ShoppingLine[];
  /** The lines the shopper has ticked off as bought. */
  checkedProductIds: string[];
  /**
   * The prices the shopper typed in the bazar, keyed by product id.
   *
   * These live here rather than on `lines` because `lines` is derived from
   * the cart on every render — an observation recorded against a line would
   * be wiped by the next cart change. The map is the session's own record of
   * what was actually paid.
   */
  recordedPrices: Record<string, ShoppingEntry>;
  /**
   * Whether the shopper opted into sharing their paid prices with the
   * community. Defaults to on — sharing is the point of the mode — but the
   * toggle is visible and stays off if the user turns it off.
   */
  shareWithCommunity: boolean;
}

/* ------------------------------------------------------------------ */
/* Personal inflation tracker                                           */
/* ------------------------------------------------------------------ */

/** How the household's basket cost compares with a month ago. */
export interface InflationSummary {
  /** What the basket costs at today's prices. */
  currentTotal: number;
  /** What the same basket cost 30 days ago. */
  previousTotal: number;
  /** currentTotal - previousTotal. Negative means the basket got cheaper. */
  difference: number;
  /** The difference as a percentage of previousTotal. */
  percent: number;
  /** True when the basket costs less than it did a month ago. */
  isCheaper: boolean;
  /** How many lines could be compared against history. */
  comparedItems: number;
  /** Lines with no usable history — excluded from the comparison. */
  missingHistoryItems: number;
}

/* ------------------------------------------------------------------ */
/* Preset packs & the member scaler                                    */
/* ------------------------------------------------------------------ */

export type PresetPackId = 'bachelor' | 'family' | 'emergency';

export interface PresetPack {
  id: PresetPackId;
  nameBn: string;
  nameEn: string;
  descriptionBn: string;
  descriptionEn: string;
  /**
   * The pack's quantities are written for a household of `baseMembers`.
   * The member slider scales them proportionally.
   */
  baseMembers: number;
  items: { productId: string; quantity: number }[];
}

/* ------------------------------------------------------------------ */
/* Smart unit swap                                                     */
/* ------------------------------------------------------------------ */

/** A cheaper-per-unit alternative pack of the same product. */
export interface UnitSwapTip {
  /** The product the shopper is looking at. */
  sourceProductId: string;
  /** The alternative pack with the better rate. */
  targetProductId: string;
  /** Per-unit price of the pack they are looking at. */
  sourcePerUnit: number;
  /** Per-unit price of the alternative. */
  targetPerUnit: number;
  /** How much cheaper per unit the alternative is, in Taka. */
  savingPerUnit: number;
  /** The unit the rates are expressed in ("kg", "L", "pc"...). */
  unitBaseEn: string;
  unitBaseBn: string;
}

/* ------------------------------------------------------------------ */
/* Bargaining checker                                                  */
/* ------------------------------------------------------------------ */

export type BargainVerdictLevel = 'good' | 'fair' | 'overpriced';

export interface BargainVerdict {
  level: BargainVerdictLevel;
  /** The band the shopper should aim for. */
  targetMin: number;
  targetMax: number;
  /** How far the vendor's price sits above the target band. */
  overTargetBy: number;
  /** Short headline verdict. */
  headlineBn: string;
  headlineEn: string;
  /** The full explanation, including the band to bargain towards. */
  detailBn: string;
  detailEn: string;
}

/* ------------------------------------------------------------------ */
/* Fake discount detector                                              */
/* ------------------------------------------------------------------ */

export type DiscountBadgeLevel = 'real' | 'fake';

export interface DiscountBadge {
  level: DiscountBadgeLevel;
  /** The shop's claimed "was" price, when the store publishes one. */
  claimedMrp: number | null;
  /** The average online price over the last 30 days. */
  referenceAverage: number;
  /** How far the current price sits below the reference average. */
  percentBelowReference: number;
  /** How far the claimed MRP sits above the reference average. */
  mrpInflationPercent: number;
  labelBn: string;
  labelEn: string;
  tooltipBn: string;
  tooltipEn: string;
}
