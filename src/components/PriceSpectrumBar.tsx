import { useMemo } from 'react';
import { Language, Product } from '../types';
import { formatTaka } from '../utils/i18n';
import {
  getHighestOnlineOffer,
  getLocalBazarRange,
  getLowestOnlineOffer,
} from '../utils/optimizer';
import { CrowdPriceReport, DhakaAreaId } from '../types';

interface PriceSpectrumBarProps {
  product: Product;
  areaId: DhakaAreaId;
  crowdReports: CrowdPriceReport[];
  lang: Language;
}

/**
 * The price spectrum: where this product's price can be found today.
 *
 * The bar runs from the cheapest source (the government bulletin or the
 * local kacha bazar) on the left to the priciest online store on the
 * right, with a marker showing where the best online price sits inside
 * that span. A shopper sees the whole market in one glance — and how much
 * room there is to move — without reading four separate numbers.
 */
export function PriceSpectrumBar({
  product,
  areaId,
  crowdReports,
  lang,
}: PriceSpectrumBarProps) {
  const spectrum = useMemo(() => {
    const local = getLocalBazarRange(product, areaId, crowdReports);
    const lowest = getLowestOnlineOffer(product);
    const highest = getHighestOnlineOffer(product);

    // The floor is whichever of the local bazar and the government rate is
    // cheaper; the ceiling is the dearest store.
    const floor = Math.min(local.min, product.tcbRange.min);
    const ceiling = Math.max(highest.price, product.tcbRange.max, local.max);

    const span = ceiling - floor;
    const markerPercent =
      span > 0
        ? Math.min(100, Math.max(0, ((lowest.price - floor) / span) * 100))
        : 0;

    return { floor, ceiling, markerPercent, lowestPrice: lowest.price, local, highest };
  }, [product, areaId, crowdReports]);

  const { floor, ceiling, markerPercent, lowestPrice, local, highest } = spectrum;

  return (
    <div className="space-y-1.5">
      {/* The spectrum track */}
      <div className="relative h-2 rounded-full bg-gradient-to-r from-emerald-200 via-amber-200 to-rose-200 dark:from-emerald-900/70 dark:via-amber-900/60 dark:to-rose-900/60">
        {/* Best online price marker */}
        <span
          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-slate-900 dark:bg-white border-[3px] border-white dark:border-[#131C1A] shadow-md"
          style={{ left: `${markerPercent}%` }}
          aria-hidden="true"
        />
      </div>

      {/* Spectrum legend */}
      <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px] tabular-nums">
        <span className="font-semibold text-emerald-800 dark:text-emerald-300 truncate">
          {lang === 'bn' ? 'সর্বনিম্ন' : 'Lowest'}{' '}
          {formatTaka(floor, lang)}
        </span>
        <span className="text-slate-500 dark:text-slate-400 shrink-0">
          {lang === 'bn' ? 'সেরা অনলাইন' : 'Best online'}{' '}
          <span className="font-bold text-slate-900 dark:text-white">
            {formatTaka(lowestPrice, lang)}
          </span>
        </span>
        <span className="font-semibold text-rose-700 dark:text-rose-300 truncate">
          {lang === 'bn' ? 'সর্বোচ্চ' : 'Highest'}{' '}
          {formatTaka(Math.max(ceiling, highest.price), lang)}
        </span>
      </div>
    </div>
  );
}
