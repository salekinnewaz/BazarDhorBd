import {
  Clock,
  ExternalLink,
  HandCoins,
  ImageDown,
  Loader2,
  MapPin,
  Minus,
  Plus,
  PlusCircle,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatVerifiedAt,
  getAreaPriceIndex,
  STORE_BRANDS,
  TCB_BRAND,
} from '../config/storeMeta';
import { DHAKA_AREAS, PLATFORMS } from '../data/markets';
import { ProductSyncMeta, StoreSyncStatus, syncProduct } from '../services/marketService';
import {
  CrowdPriceReport,
  DhakaAreaId,
  Language,
  PlatformId,
  Product,
  ThemeMode,
} from '../types';
import {
  formatDecimal,
  formatNumber,
  formatRelativeTime,
  formatTaka,
} from '../utils/i18n';
import {
  getLocalBazarRange,
  getLowestOnlineOffer,
  getPerUnitPrice,
} from '../utils/optimizer';

interface ProductDetailModalProps {
  product: Product | null;
  lang: Language;
  theme: ThemeMode;
  areaId: DhakaAreaId;
  crowdReports: CrowdPriceReport[];
  cartQuantity: number;
  syncMeta: ProductSyncMeta | null;
  onClose: () => void;
  onAddToCart: (productId: string) => void;
  onUpdateQuantity: (productId: string, delta: number) => void;
  onReportForProduct: (productId: string) => void;
  /** Opens the fair-price checker for this product. */
  onOpenBargainChecker: (productId: string) => void;
  /** Opens the shareable price card for this product. */
  onOpenPriceCard: (productId: string) => void;
  onApplyLivePrice: (
    productId: string,
    platformId: PlatformId,
    price: number,
    productUrl?: string,
  ) => void;
  onProductSynced: (product: Product) => void;
}

/** Maps a scraper store id onto the frontend platform id it feeds. */
const STORE_PLATFORM: Record<string, PlatformId> = {
  chaldal: 'chaldal',
  shwapno: 'shwapno',
  meenabazar: 'meenaclick',
};

export function ProductDetailModal({
  product,
  lang,
  theme,
  areaId,
  crowdReports,
  cartQuantity,
  syncMeta,
  onClose,
  onAddToCart,
  onUpdateQuantity,
  onReportForProduct,
  onOpenBargainChecker,
  onOpenPriceCard,
  onApplyLivePrice,
  onProductSynced,
}: ProductDetailModalProps) {
  const [liveResult, setLiveResult] = useState<{
    darazLiveItems: { name: string; price: number; url: string; inStock: boolean }[];
    summary: string | null;
    sources: { title: string; uri: string }[];
    note: string | null;
    checkedAt: string;
  } | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  useEffect(() => {
    setLiveResult(null);
    setLiveError(null);
    setLiveLoading(false);
  }, [product?.id]);

  useEffect(() => {
    if (!product) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, onClose]);

  /**
   * The Area Price Index: how this area's kacha bazar price compares with
   * the Dhaka-wide average. It is only meaningful when a single area is
   * selected — "all Dhaka" *is* the average.
   *
   * Computed before the early return below so the hook order stays stable
   * across the null → product transition.
   */
  const areaPriceIndex = useMemo(() => {
    if (!product || areaId === 'all-dhaka') return null;
    const localRange = getLocalBazarRange(product, areaId, crowdReports);
    const dhakaRange = getLocalBazarRange(product, 'all-dhaka', crowdReports);
    const areaObj = DHAKA_AREAS.find((a) => a.id === areaId) ?? DHAKA_AREAS[0];
    return getAreaPriceIndex(localRange.avg, dhakaRange.avg, areaObj.nameBn, lang);
  }, [product, areaId, crowdReports, lang]);

  if (!product) return null;

  const activeAreaObj = DHAKA_AREAS.find((a) => a.id === areaId) ?? DHAKA_AREAS[0];

  /**
   * Scrape this product's mapped store URLs through the local backend and
   * refresh the comparison table with the fresh prices.
   */
  const handleRefreshLivePrice = async () => {
    setLiveLoading(true);
    setLiveError(null);
    try {
      const result = await syncProduct(product.id);
      if (result.product) {
        onProductSynced(result.product);
      }
      setLiveResult({
        darazLiveItems: [],
        summary: null,
        sources: [],
        note: null,
        checkedAt: new Date().toISOString(),
      });
    } catch (err) {
      setLiveError(
        lang === 'bn'
          ? `লাইভ দাম রিফ্রেশ করা যায়নি: ${(err as Error).message}`
          : `Could not refresh live prices: ${(err as Error).message}`,
      );
    } finally {
      setLiveLoading(false);
    }
  };

  const storeStatuses: StoreSyncStatus[] = syncMeta
    ? Object.values(syncMeta.stores ?? {})
    : [];
  const lastSyncedAt = syncMeta?.lastSyncedAt ?? null;

  const sortedOffers = [...product.platformPrices].sort((a, b) => {
    if (a.stock === 'out_of_stock' && b.stock !== 'out_of_stock') return 1;
    if (b.stock === 'out_of_stock' && a.stock !== 'out_of_stock') return -1;
    return a.price - b.price;
  });
  const lowest = getLowestOnlineOffer(product);
  const localRange = getLocalBazarRange(product, areaId, crowdReports);
  const productReports = crowdReports.filter((r) => r.productId === product.id);

  /** How many neighbours back up the local price — the crowd's confidence. */
  const crowdConfidence = productReports.filter(
    (r) => areaId === 'all-dhaka' || r.areaId === areaId,
  ).length;

  const areaList =
    areaId === 'all-dhaka'
      ? product.localPricesByArea
      : [
          ...product.localPricesByArea.filter((a) => a.areaId === areaId),
          ...product.localPricesByArea.filter((a) => a.areaId !== areaId).slice(0, 3),
        ];

  const isDark = theme === 'dark';
  const gridStroke = isDark ? '#263532' : '#E2E8F0';
  const axisColor = isDark ? '#94A3B8' : '#64748B';

  const chartData = product.history30d.map((pt) => ({
    label: lang === 'bn' ? pt.dateBn : pt.date,
    onlineAvg: pt.onlineAvg,
    localBazar: pt.localBazar,
    tcbRate: pt.tcbRate,
  }));

  const isDrop = product.weeklyChangePercent < 0;
  const isHike = product.weeklyChangePercent > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-3xl max-h-[92vh] bg-white dark:bg-[#111917] border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile drag handle */}
        <div className="sm:hidden w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mt-2.5 shrink-0" />

        {/* Sticky Modal Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{lang === 'bn' ? product.brandBn : product.brandEn}</span>
              <span aria-hidden="true">·</span>
              <span>{lang === 'bn' ? product.packLabelBn : product.packLabelEn}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatTaka(getPerUnitPrice(lowest.price, product), lang)}/
                {lang === 'bn' ? product.perUnitLabelBn : product.perUnitLabelEn}
              </span>
              {(isDrop || isHike) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      isDrop
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {isDrop ? '▼' : '▲'} {formatDecimal(product.weeklyChangePercent, lang)}%{' '}
                    {lang === 'bn'
                      ? isDrop
                        ? 'সাপ্তাহিক কম'
                        : 'সাপ্তাহিক বেশি'
                      : '7d'}
                  </span>
                </>
              )}
            </div>
            <h2
              id="detail-modal-title"
              className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1"
            >
              {lang === 'bn' ? product.nameBn : product.nameEn}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'bn' ? product.nameEn : product.nameBn}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Shareable price card — "আজকের দর কার্ড" */}
            <button
              type="button"
              onClick={() => onOpenPriceCard(product.id)}
              className="h-10 px-3 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap hover:bg-emerald-100 dark:hover:bg-emerald-950/60 transition-colors cursor-pointer"
            >
              <ImageDown className="w-4 h-4 shrink-0" />
              <span className="hidden lg:inline">
                {lang === 'bn' ? 'আজকের দর কার্ড (PNG ডাউনলোড)' : 'Today\'s Price Card (PNG)'}
              </span>
              <span className="lg:hidden">
                {lang === 'bn' ? 'দর কার্ড' : 'Price Card'}
              </span>
            </button>

            {/* Fair-price checker — "দোকানদার কত চাইছে?" */}
            <button
              type="button"
              onClick={() => onOpenBargainChecker(product.id)}
              className="h-10 px-3 rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap hover:bg-amber-100 dark:hover:bg-amber-950/60 transition-colors cursor-pointer"
            >
              <HandCoins className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">
                {lang === 'bn' ? 'ন্যায্য দাম যাচাই' : 'Fair Price Check'}
              </span>
              <span className="sm:hidden">
                {lang === 'bn' ? 'দাম যাচাই' : 'Check'}
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
              className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div className="overflow-y-auto px-5 sm:px-6 py-5 space-y-7">
          {/* Quick Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-5 border-b border-slate-200/80 dark:border-slate-800">
            <div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'bn' ? 'সর্বনিম্ন অনলাইন দাম' : 'Lowest Online Price'}
              </span>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                {formatTaka(lowest.price, lang)}
              </div>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                {lang === 'bn'
                  ? PLATFORMS[lowest.platformId].nameBn
                  : PLATFORMS[lowest.platformId].nameEn}
              </span>
            </div>

            <div className="sm:border-l sm:border-slate-200/80 sm:dark:border-slate-800 sm:pl-4">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'bn' ? 'স্থানীয় কাঁচাবাজার দর' : 'Local Kacha Bazar'}
              </span>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-800 dark:text-amber-300 mt-0.5">
                {formatTaka(localRange.min, lang)}–{formatNumber(localRange.max, lang)}
              </div>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                {lang === 'bn' ? localRange.bazarLabelBn : localRange.bazarLabelEn}
              </span>

              {/* Crowd confidence: how many neighbours back this price up */}
              {crowdConfidence > 0 && (
                <span className="mt-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[11px] font-semibold">
                  <Users className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>
                    {lang === 'bn'
                      ? `${activeAreaObj.nameBn} এলাকার ${formatNumber(crowdConfidence, 'bn')} জনের রিপোর্ট`
                      : `${crowdConfidence} reports from ${activeAreaObj.nameEn}`}
                  </span>
                </span>
              )}
            </div>

            <div className="sm:border-l sm:border-slate-200/80 sm:dark:border-slate-800 sm:pl-4">
              <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: TCB_BRAND.color }}
                  aria-hidden="true"
                />
                {lang === 'bn' ? 'টিসিবি সরকারি নির্ধারিত দর' : 'TCB Govt Official Ref.'}
              </span>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {formatTaka(product.tcbRange.min, lang)}–{formatNumber(product.tcbRange.max, lang)}
              </div>
              <span className="text-xs text-slate-600 dark:text-slate-300">
                {lang === 'bn' ? product.tcbRange.unitLabelBn : product.tcbRange.unitLabelEn}
              </span>
            </div>
          </div>

          {/* Area Price Index chip */}
          {areaPriceIndex && (
            <div className="-mt-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold ${
                  areaPriceIndex.isCheaper
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60'
                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60'
                }`}
              >
                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{areaPriceIndex.text}</span>
              </span>
            </div>
          )}

          {/* 5 Online Stores Comparison Table */}
          <section className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                  {lang === 'bn'
                    ? '৫টি অনলাইন সুপারশপের দাম তুলনা'
                    : 'All 5 Online Stores Price Comparison'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {lang === 'bn'
                    ? 'রেফারেন্স বাজারদর · ডানের বাটনে ক্লিক করে স্টোর থেকে সরাসরি লাইভ দাম স্ক্র্যাপ করুন'
                    : 'Reference market rates · Click the button to scrape live prices directly from the stores'}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {lastSyncedAt && (
                  <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    <Clock className="w-3 h-3" />
                    {formatRelativeTime(lastSyncedAt, lang)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleRefreshLivePrice}
                  disabled={liveLoading}
                  className="h-9 px-3.5 rounded-xl bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {liveLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {liveLoading
                      ? lang === 'bn'
                        ? 'লাইভ দাম আনা হচ্ছে...'
                        : 'Scraping live prices...'
                      : lang === 'bn'
                        ? 'লাইভ দাম রিফ্রেশ করুন'
                        : 'Refresh Live Price'}
                  </span>
                </button>
              </div>
            </div>

            {/* Per-store live/cached status with brand identity + freshness */}
            {storeStatuses.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {storeStatuses.map((status) => {
                  const platformId = STORE_PLATFORM[status.storeId];
                  const label = platformId
                    ? lang === 'bn'
                      ? PLATFORMS[platformId].nameBn
                      : PLATFORMS[platformId].nameEn
                    : status.storeId;
                  const brand = platformId ? STORE_BRANDS[platformId] : null;
                  const isLive = status.state === 'live';
                  const verified = formatVerifiedAt(status.scrapedAt, lang);

                  return (
                    <span
                      key={status.storeId}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border font-medium ${
                        isLive
                          ? 'bg-white dark:bg-[#131C1A] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                          : 'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                      }`}
                      title={
                        status.stale
                          ? (lang === 'bn'
                              ? `সর্বশেষ স্ক্র্যাপ ব্যর্থ — পুরনো দাম দেখানো হচ্ছে${status.error ? ` (${status.error})` : ''}`
                              : `Last scrape failed — showing the previous price${status.error ? ` (${status.error})` : ''}`)
                          : (status.error ?? undefined)
                      }
                    >
                      {/* Store brand dot */}
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{
                          backgroundColor: brand?.color ?? '#94A3B8',
                        }}
                        aria-hidden="true"
                      />
                      <span className="font-semibold">{label}</span>
                      {status.price !== null && (
                        <span className="font-mono tabular-nums">
                          {formatTaka(status.price, lang)}
                        </span>
                      )}
                      {/* Exact freshness, honestly stated */}
                      <span
                        className={
                          isLive && verified.isToday
                            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                            : ''
                        }
                      >
                        {verified.text}
                      </span>
                    </span>
                  );
                })}
                {lastSyncedAt && (
                  <span className="text-slate-500 dark:text-slate-400">
                    {lang === 'bn' ? 'সর্বশেষ সিঙ্ক:' : 'Last synced:'}{' '}
                    {formatRelativeTime(lastSyncedAt, lang)}
                  </span>
                )}
              </div>
            )}

            {/* Live Scrape Results */}
            {liveResult && (
              <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/70 space-y-3.5">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  <span className="inline-flex items-center gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5" />
                    {lang === 'bn'
                      ? 'স্টোর থেকে সরাসরি স্ক্র্যাপ করা লাইভ দাম'
                      : 'Live Prices Scraped Directly From Stores'}
                  </span>
                  <span className="font-normal text-emerald-700/80 dark:text-emerald-300/80">
                    {formatRelativeTime(liveResult.checkedAt, lang)}
                  </span>
                </div>

                {liveResult.darazLiveItems.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      {lang === 'bn'
                        ? 'দারাজ বাংলাদেশ (daraz.com.bd) থেকে সরাসরি লাইভ দাম:'
                        : 'Direct live listings pulled from Daraz BD:'}
                    </div>
                    <div className="divide-y divide-emerald-200/60 dark:divide-emerald-900/60 rounded-lg border border-emerald-200/80 dark:border-emerald-900/60 bg-white dark:bg-[#111917]">
                      {liveResult.darazLiveItems.map((item, idx) => (
                        <div
                          key={`${item.url}-${idx}`}
                          className="p-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-800 dark:text-slate-100 hover:text-emerald-700 dark:hover:text-emerald-400 font-medium line-clamp-2 flex-1"
                          >
                            {item.name}
                          </a>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                              {formatTaka(item.price, lang)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                onApplyLivePrice(
                                  product.id,
                                  'daraz',
                                  item.price,
                                  item.url,
                                )
                              }
                              className="h-7 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                            >
                              {lang === 'bn' ? 'আপডেট' : 'Apply'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {liveResult.note && !liveResult.summary && (
                  <p className="text-xs text-amber-800 dark:text-amber-300">
                    {liveResult.note}
                  </p>
                )}

                {liveResult.sources.length > 0 && (
                  <div className="pt-2 border-t border-emerald-200/70 dark:border-emerald-900/50 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                    <span className="font-semibold text-slate-600 dark:text-slate-400">
                      {lang === 'bn' ? 'সোর্স:' : 'Sources:'}
                    </span>
                    {liveResult.sources.map((src) => (
                      <a
                        key={src.uri}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 max-w-[220px] truncate"
                      >
                        <span className="truncate">{src.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}

            {liveError && (
              <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl px-3.5 py-2.5">
                {liveError}
              </p>
            )}

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4 font-semibold">
                      {lang === 'bn' ? 'প্ল্যাটফর্ম' : 'Platform'}
                    </th>
                    <th className="py-3 px-3 font-semibold text-right">
                      {lang === 'bn' ? 'দাম' : 'Price'}
                    </th>
                    <th className="py-3 px-3 font-semibold">
                      {lang === 'bn' ? 'স্টক' : 'Stock'}
                    </th>
                    <th className="py-3 px-3 font-semibold">
                      {lang === 'bn' ? 'ডেলিভারি' : 'Delivery'}
                    </th>
                    <th className="py-3 px-4 font-semibold text-right">
                      {lang === 'bn' ? 'লিংক' : 'Store'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {sortedOffers.map((offer, idx) => {
                    const platform = PLATFORMS[offer.platformId];
                    const brand = STORE_BRANDS[offer.platformId];
                    const isCheapest = idx === 0 && offer.stock !== 'out_of_stock';
                    // Live/cached badge: only stores we actually scrape have a
                    // status; the other platforms keep their reference price.
                    const storeStatus = Object.values(STORE_PLATFORM).includes(
                      offer.platformId,
                    )
                      ? storeStatuses.find(
                          (status) =>
                            STORE_PLATFORM[status.storeId] === offer.platformId,
                        )
                      : undefined;
                    const storeState = storeStatus?.state;
                    const storeVerified = storeStatus
                      ? formatVerifiedAt(storeStatus.scrapedAt, lang)
                      : null;
                    const stockText =
                      offer.stock === 'in_stock'
                        ? lang === 'bn'
                          ? 'স্টকে আছে'
                          : 'In Stock'
                        : offer.stock === 'low_stock'
                          ? lang === 'bn'
                            ? 'সীমিত স্টক'
                            : 'Low Stock'
                          : lang === 'bn'
                            ? 'স্টক শেষ'
                            : 'Out of Stock';

                    return (
                      <tr
                        key={offer.platformId}
                        className={
                          isCheapest
                            ? 'bg-emerald-50/60 dark:bg-emerald-950/30'
                            : 'bg-white dark:bg-transparent'
                        }
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                            {/* Store brand dot */}
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: brand.color }}
                              aria-hidden="true"
                            />
                            <span>{lang === 'bn' ? platform.nameBn : platform.nameEn}</span>
                            {isCheapest && (
                              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                ({lang === 'bn' ? 'সেরা দাম' : 'Best'})
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {lang === 'bn'
                              ? `ডেলিভারি ফি ${formatTaka(platform.deliveryFee, 'bn')} · ১৫০০+ ফ্রি`
                              : `Fee ${formatTaka(platform.deliveryFee, 'en')} · Free over ৳1,500`}
                          </div>
                          {/* Exact freshness for this row */}
                          {storeVerified && (
                            <div
                              className={`mt-1 text-[11px] inline-flex items-center gap-1 ${
                                storeState === 'live' && storeVerified.isToday
                                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>{storeVerified.text}</span>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 text-right">
                          <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                            {formatTaka(offer.price, lang)}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                            {formatTaka(getPerUnitPrice(offer.price, product), lang)}/
                            {lang === 'bn' ? product.perUnitLabelBn : product.perUnitLabelEn}
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          <span
                            className={`text-xs font-medium whitespace-nowrap ${
                              offer.stock === 'in_stock'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : offer.stock === 'low_stock'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {stockText}
                          </span>
                        </td>

                        <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {lang === 'bn' ? offer.deliveryTimeBn : offer.deliveryTimeEn}
                        </td>

                        <td className="py-3 px-4 text-right">
                          <a
                            href={offer.productUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
                          >
                            <span>{lang === 'bn' ? 'স্টোরে দেখুন' : 'See in store'}</span>
                            <span aria-hidden="true">↗</span>
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Interactive 30-Day Price History Chart */}
          <section className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                {lang === 'bn'
                  ? 'গত ৩০ দিনের বাজারদরের গ্রাফ'
                  : '30-Day Price History Trend'}
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'bn'
                  ? 'অনলাইন গড় বনাম কাঁচাবাজার বনাম টিসিবি (৳)'
                  : 'Online Avg vs. Local Bazar vs. TCB (৳)'}
              </span>
            </div>

            <div className="h-64 w-full border border-slate-200 dark:border-slate-800 rounded-xl p-3 bg-slate-50/50 dark:bg-[#0D1412]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: axisColor }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: axisColor }}
                    axisLine={false}
                    tickLine={false}
                    domain={['auto', 'auto']}
                    tickFormatter={(v) => `৳${v}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: isDark ? '#131C1A' : '#FFFFFF',
                      borderColor: isDark ? '#334155' : '#E2E8F0',
                      borderRadius: '10px',
                      fontSize: '12px',
                      color: isDark ? '#F1F5F9' : '#0F172A',
                    }}
                    formatter={(value: unknown) => [
                      formatTaka(Number(value ?? 0), lang),
                      '',
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
                  <Line
                    type="monotone"
                    dataKey="onlineAvg"
                    name={lang === 'bn' ? 'অনলাইন গড়' : 'Online Avg'}
                    stroke="#059669"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="localBazar"
                    name={lang === 'bn' ? 'কাঁচাবাজার' : 'Local Bazar'}
                    stroke="#D97706"
                    strokeWidth={2.2}
                    dot={{ r: 2.5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="tcbRate"
                    name={lang === 'bn' ? 'টিসিবি দর' : 'TCB Rate'}
                    stroke="#3B82F6"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Area-Wise Local Kacha Bazar & Crowd Reports */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
                {lang === 'bn'
                  ? 'এলাকাভিত্তিক কাঁচাবাজার দর ও ক্রেতাদের রিপোর্ট'
                  : 'Area-Wise Local Bazar Prices & Recent Reports'}
              </h3>
              <button
                type="button"
                onClick={() => onReportForProduct(product.id)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'দর রিপোর্ট করুন' : 'Report Price'}</span>
              </button>
            </div>

            {/* Crowd Submitted Reports for this Product */}
            {productReports.length > 0 && (
              <div className="space-y-2">
                {productReports.map((rep) => {
                  const areaObj = DHAKA_AREAS.find((a) => a.id === rep.areaId);
                  return (
                    <div
                      key={rep.id}
                      className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <div className="text-xs font-semibold text-amber-900 dark:text-amber-300 flex flex-wrap items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 shrink-0" />
                          <span>{lang === 'bn' ? rep.bazarNameBn : rep.bazarNameEn}</span>
                          <span aria-hidden="true">·</span>
                          <span>{lang === 'bn' ? areaObj?.nameBn : areaObj?.nameEn}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-normal text-amber-800/80 dark:text-amber-200/80">
                            {rep.reporterName}
                          </span>
                        </div>
                        {rep.note && (
                          <p className="text-xs text-slate-700 dark:text-slate-300">
                            {rep.note}
                          </p>
                        )}
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{formatRelativeTime(rep.createdAt, lang)}</span>
                        </div>
                      </div>
                      <div className="font-mono tabular-nums text-lg font-bold text-amber-900 dark:text-amber-200 shrink-0">
                        {formatTaka(rep.price, lang)}
                        <span className="text-xs font-sans font-normal text-slate-600 dark:text-slate-400 ml-1">
                          / {lang === 'bn' ? rep.unitLabelBn : rep.unitLabelEn}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Area Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {areaList.map((entry) => {
                const areaObj = DHAKA_AREAS.find((a) => a.id === entry.areaId);
                // How many neighbours reported a price in this area.
                const areaReportCount = crowdReports.filter(
                  (r) => r.productId === product.id && r.areaId === entry.areaId,
                ).length;
                return (
                  <div
                    key={entry.areaId}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {lang === 'bn' ? entry.bazarNameBn : entry.bazarNameEn}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {lang === 'bn' ? areaObj?.nameBn : areaObj?.nameEn} ·{' '}
                        {lang === 'bn' ? entry.updatedAtLabelBn : entry.updatedAtLabelEn}
                      </div>
                      {areaReportCount > 0 && (
                        <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                          <Users className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                          <span>
                            {lang === 'bn'
                              ? `${formatNumber(areaReportCount, 'bn')} জনের রিপোর্ট`
                              : `${areaReportCount} reports`}
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatTaka(entry.min, lang)}–{formatNumber(entry.max, lang)}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Sticky Modal Footer CTA */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0D1412] flex items-center justify-between gap-3 shrink-0">
          <div>
            <span className="text-xs text-slate-500 dark:text-slate-400 block">
              {lang === 'bn' ? 'সেরা অনলাইন দাম' : 'Best Online'}
            </span>
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {formatTaka(lowest.price, lang)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {cartQuantity > 0 ? (
              <div className="h-11 rounded-xl border border-emerald-700/30 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 flex items-center gap-2 px-1">
                <button
                  type="button"
                  onClick={() => onUpdateQuantity(product.id, -1)}
                  className="w-9 h-9 rounded-lg flex items-center justify-center text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="font-mono tabular-nums text-sm font-bold text-emerald-900 dark:text-emerald-200 min-w-[20px] text-center">
                  {formatNumber(cartQuantity, lang)}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateQuantity(product.id, 1)}
                  className="w-9 h-9 rounded-lg flex items-center justify-center text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onAddToCart(product.id)}
                className="h-11 px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {lang === 'bn' ? 'আমার বাজার লিস্টে যোগ করুন' : 'Add to Bazar List'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
