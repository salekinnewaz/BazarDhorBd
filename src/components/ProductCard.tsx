import {
  ArrowUpRight,
  BadgeCheck,
  Minus,
  Plus,
  Scale,
  TriangleAlert,
} from 'lucide-react';
import { CATEGORIES, DHAKA_AREAS, PLATFORMS } from '../data/markets';
import { getProductBadge, STORE_BRANDS } from '../config/storeMeta';
import { ProductSyncMeta } from '../services/marketService';
import { CrowdPriceReport, DhakaAreaId, Language, Product } from '../types';
import { formatDecimal, formatNumber, formatTaka } from '../utils/i18n';
import { detectFakeDiscount } from '../utils/insights';
import {
  getHighestOnlineOffer,
  getLocalBazarRange,
  getLowestOnlineOffer,
  getPerUnitPrice,
} from '../utils/optimizer';
import { PriceSpectrumBar } from './PriceSpectrumBar';

interface ProductCardProps {
  product: Product;
  lang: Language;
  areaId: DhakaAreaId;
  crowdReports: CrowdPriceReport[];
  /** Live scrape metadata — carries each store's claimed "was" price. */
  syncMeta?: ProductSyncMeta | null;
  cartQuantity: number;
  onAddToCart: (productId: string) => void;
  onUpdateQuantity: (productId: string, delta: number) => void;
  onOpenDetail: (product: Product) => void;
}

export function ProductCard({
  product,
  lang,
  areaId,
  crowdReports,
  syncMeta,
  cartQuantity,
  onAddToCart,
  onUpdateQuantity,
  onOpenDetail,
}: ProductCardProps) {
  const lowest = getLowestOnlineOffer(product);
  const highest = getHighestOnlineOffer(product);
  const bestPlatform = PLATFORMS[lowest.platformId];
  const bestBrand = STORE_BRANDS[lowest.platformId];
  const perUnit = getPerUnitPrice(lowest.price, product);
  const localRange = getLocalBazarRange(product, areaId, crowdReports);
  const areaObj = DHAKA_AREAS.find((a) => a.id === areaId) ?? DHAKA_AREAS[0];
  const categoryObj = CATEGORIES.find((c) => c.id === product.category);
  const badge = getProductBadge(product);
  const BadgeIcon = badge.icon;
  const onlineSpread = highest.price - lowest.price;

  const isDrop = product.weeklyChangePercent < 0;
  const isHike = product.weeklyChangePercent > 0;

  /**
   * The fake discount badge. The claimed MRP comes from the store's own
   * scraped listing when there is one; without it the badge can still report
   * a genuine price cut, but not accuse a store of inflating a reference
   * price it never published.
   *
   * When several stores publish a "was" price, the highest one is used — a
   * store can only be accused of inflating the reference price it showed
   * most prominently.
   */
  const claimedMrp = syncMeta
    ? (Object.values(syncMeta.stores ?? {})
        .map((store) => store.claimedMrp)
        .filter((value): value is number => typeof value === 'number' && value > 0)
        .sort((a, b) => b - a)[0] ?? null)
    : null;

  const discountBadge = detectFakeDiscount(product, claimedMrp);

  return (
    <article className="bg-white dark:bg-[#131C1A] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-emerald-600/40 dark:hover:border-emerald-500/40 transition-colors">
      {/* Title row: duotone badge + name + trend */}
      <div className="flex items-start gap-3">
        <span
          className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
          style={{ backgroundColor: badge.tint }}
          aria-hidden="true"
        >
          <BadgeIcon className="w-5 h-5" style={{ color: badge.color }} />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => onOpenDetail(product)}
              className="text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded min-w-0"
            >
              <h2 className="text-[15px] sm:text-base font-bold text-slate-900 dark:text-slate-50 group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors leading-snug line-clamp-2">
                {lang === 'bn' ? product.nameBn : product.nameEn}
              </h2>
            </button>

            {/* 7-day trend pill */}
            <div
              className={`shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums whitespace-nowrap ${
                isDrop
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : isHike
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                    : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
              }`}
              title={
                lang === 'bn'
                  ? 'গত ৭ দিনের পরিবর্তন'
                  : 'Change over the last 7 days'
              }
            >
              {isDrop && <span aria-hidden="true">▼</span>}
              {isHike && <span aria-hidden="true">▲</span>}
              {formatDecimal(Math.abs(product.weeklyChangePercent), lang)}%
            </div>
          </div>

          {/* Fake discount detector — a genuine cut gets a green badge, an
              inflated "was" price gets a warning. */}
          {discountBadge && (
            <span
              title={
                lang === 'bn' ? discountBadge.tooltipBn : discountBadge.tooltipEn
              }
              className={`mt-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold whitespace-nowrap cursor-help ${
                discountBadge.level === 'real'
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
              }`}
            >
              {discountBadge.level === 'real' ? (
                <BadgeCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : (
                <TriangleAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
              )}
              {lang === 'bn' ? discountBadge.labelBn : discountBadge.labelEn}
            </span>
          )}

          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
            {lang === 'bn'
              ? `${product.brandBn} · ${categoryObj?.nameBn}`
              : `${product.brandEn} · ${categoryObj?.nameEn}`}
          </p>
        </div>
      </div>

      {/* Hero price + spectrum */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800/90 space-y-3">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">
              {/* Store brand dot */}
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: bestBrand.color }}
                aria-hidden="true"
              />
              <span className="truncate">
                {lang === 'bn' ? bestPlatform.nameBn : bestPlatform.nameEn}
              </span>
            </div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-[28px] leading-none font-bold font-mono tabular-nums text-slate-900 dark:text-white tracking-tight">
                {formatTaka(lowest.price, lang)}
              </span>
              <span className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">
                / {lang === 'bn' ? product.packLabelBn : product.packLabelEn}
              </span>
            </div>
          </div>

          {onlineSpread > 0 && (
            <div className="text-right shrink-0">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                {lang === 'bn' ? 'সর্বোচ্চ' : 'Up to'}{' '}
                {formatTaka(highest.price, lang)}
              </div>
              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                {lang === 'bn'
                  ? `সাশ্রয় ${formatTaka(onlineSpread, lang)}`
                  : `Save ${formatTaka(onlineSpread, lang)}`}
              </div>
            </div>
          )}
        </div>

        {/* Price Spectrum Bar */}
        <PriceSpectrumBar
          product={product}
          areaId={areaId}
          crowdReports={crowdReports}
          lang={lang}
        />

        {/* Muted benchmark metadata */}
        <div className="grid grid-cols-2 gap-3 pt-2 text-[11px] sm:text-xs">
          <div className="min-w-0">
            <span className="block text-slate-500 dark:text-slate-400 truncate">
              {lang === 'bn'
                ? `কাঁচাবাজার · ${areaObj.nameBn}`
                : `Kacha Bazar · ${areaObj.nameEn}`}
            </span>
            <span className="font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300 mt-0.5 block truncate">
              {formatTaka(localRange.min, lang)}–{formatNumber(localRange.max, lang)}
              {localRange.reportCount > 0 && (
                <span className="ml-1 font-sans font-normal text-slate-400 dark:text-slate-500">
                  ({formatNumber(localRange.reportCount, lang)})
                </span>
              )}
            </span>
          </div>

          <div className="min-w-0 border-l border-slate-100 dark:border-slate-800 pl-3">
            <span className="block text-slate-500 dark:text-slate-400 truncate">
              {lang === 'bn' ? 'টিসিবি সরকারি দর' : 'TCB Govt Ref.'}
            </span>
            <span className="font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300 mt-0.5 block truncate">
              {formatTaka(product.tcbRange.min, lang)}–{formatNumber(product.tcbRange.max, lang)}
            </span>
          </div>
        </div>

        {/* Per-unit price, quietly */}
        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          {lang === 'bn' ? 'প্রতি ' : 'per '}
          {formatTaka(perUnit, lang)}/
          {lang === 'bn' ? product.perUnitLabelBn : product.perUnitLabelEn}
        </div>
      </div>

      {/* Primary Action Row */}
      <div className="grid grid-cols-2 gap-2 pt-1">
        {cartQuantity > 0 ? (
          <div className="h-11 rounded-xl border border-emerald-700/30 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-between px-1">
            <button
              type="button"
              onClick={() => onUpdateQuantity(product.id, -1)}
              aria-label={lang === 'bn' ? 'পরিমাণ কমান' : 'Decrease quantity'}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="font-mono tabular-nums text-sm font-bold text-emerald-900 dark:text-emerald-200">
              {formatNumber(cartQuantity, lang)}
            </span>
            <button
              type="button"
              onClick={() => onUpdateQuantity(product.id, 1)}
              aria-label={lang === 'bn' ? 'পরিমাণ বাড়ান' : 'Increase quantity'}
              className="w-9 h-9 rounded-lg flex items-center justify-center text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onAddToCart(product.id)}
            className="h-11 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{lang === 'bn' ? 'লিস্টে যোগ' : 'Add to List'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onOpenDetail(product)}
          className="h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Scale className="w-3.5 h-3.5 shrink-0" />
          <span>{lang === 'bn' ? 'বিস্তারিত তুলনা' : 'Compare All'}</span>
          <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
        </button>
      </div>
    </article>
  );
}
