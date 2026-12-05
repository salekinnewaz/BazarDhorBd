import { Activity, ChevronRight } from 'lucide-react';
import { useMemo } from 'react';
import { Language, Product } from '../types';
import { formatNumber, formatTaka } from '../utils/i18n';
import { getLowestOnlineOffer } from '../utils/optimizer';

/**
 * The bellwethers a Dhaka household actually buys weekly.
 *
 * These are the six items whose prices move often enough that a shopper
 * checks them daily, and they span every shelf — so the ticker is a market
 * summary, not a random selection of the catalogue.
 */
const BELLWETHER_IDS = [
  'brown-eggs-12pcs',
  'deshi-onion-1kg',
  'soybean-oil-5l',
  'broiler-chicken-1kg',
  'miniket-rice-5kg',
  'potato-diamond-1kg',
] as const;

/** Short labels — the ticker is a scan, not a reading task. */
const SHORT_LABELS: Record<string, { bn: string; en: string }> = {
  'brown-eggs-12pcs': { bn: 'ডিম', en: 'Eggs' },
  'deshi-onion-1kg': { bn: 'পেঁয়াজ', en: 'Onion' },
  'soybean-oil-5l': { bn: 'সয়াবিন তেল', en: 'Soya Oil' },
  'broiler-chicken-1kg': { bn: 'ব্রয়লার মুরগি', en: 'Broiler' },
  'miniket-rice-5kg': { bn: 'মিনিকেট চাল', en: 'Miniket' },
  'potato-diamond-1kg': { bn: 'আলু', en: 'Potato' },
};

interface MarketPulseTickerProps {
  products: Product[];
  lang: Language;
  onOpenProduct: (product: Product) => void;
}

export function MarketPulseTicker({
  products,
  lang,
  onOpenProduct,
}: MarketPulseTickerProps) {
  const items = useMemo(() => {
    return BELLWETHER_IDS.map((id) => {
      const product = products.find((p) => p.id === id);
      if (!product) return null;

      const best = getLowestOnlineOffer(product);

      // The change is read off the last two history points, so the pill
      // reflects the same series the detail chart draws.
      const history = product.history30d;
      const previous = history.length >= 2 ? history[history.length - 2] : null;
      const latest = history.length >= 1 ? history[history.length - 1] : null;
      const delta = previous && latest ? latest.onlineAvg - previous.onlineAvg : 0;

      return { product, best, delta };
    }).filter((entry): entry is NonNullable<typeof entry> => entry !== null);
  }, [products]);

  if (items.length === 0) return null;

  return (
    <section
      aria-label={lang === 'bn' ? 'আজকের বাজার পালস' : "Today's market pulse"}
      className="bg-white dark:bg-[#131C1A] border border-slate-200/90 dark:border-slate-800 rounded-2xl overflow-hidden"
    >
      {/* Ticker label rail */}
      <div className="flex items-center gap-2 px-3.5 sm:px-4 py-2 bg-slate-900 dark:bg-[#0D1412] text-white">
        <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
        <span className="text-[11px] sm:text-xs font-bold tracking-wide uppercase">
          {lang === 'bn' ? 'আজকের বাজার পালস' : 'Market Pulse'}
        </span>
        <span className="text-[10px] sm:text-[11px] text-slate-400 truncate">
          {lang === 'bn'
            ? '· সেরা অনলাইন দাম ও সাপ্তাহিক পরিবর্তন'
            : '· best online price & weekly move'}
        </span>
      </div>

      {/* Horizontally scrolling bellwether strip */}
      <div className="flex items-stretch overflow-x-auto no-scrollbar snap-x snap-mandatory">
        {items.map(({ product, best, delta }) => {
          const label = SHORT_LABELS[product.id];
          const isUp = delta > 0;
          const isDown = delta < 0;
          const magnitude = Math.abs(Math.round(delta));

          return (
            <button
              key={product.id}
              type="button"
              onClick={() => onOpenProduct(product)}
              className="group flex-none min-w-[132px] sm:min-w-[152px] snap-start text-left px-3.5 sm:px-4 py-3 border-r border-slate-100 dark:border-slate-800/90 last:border-r-0 hover:bg-slate-50 dark:hover:bg-[#182320] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600"
            >
              {/* Item name */}
              <div className="flex items-center gap-1.5 mb-1.5">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
                  {lang === 'bn' ? (label?.bn ?? product.nameBn) : (label?.en ?? product.nameEn)}
                </span>
                <ChevronRight
                  className="w-3 h-3 text-slate-300 dark:text-slate-600 group-hover:text-emerald-600 group-hover:dark:text-emerald-400 shrink-0 transition-colors"
                  aria-hidden="true"
                />
              </div>

              {/* Price */}
              <div className="font-mono tabular-nums text-[15px] font-bold text-slate-900 dark:text-white leading-none">
                {formatTaka(best.price, lang)}
              </div>

              {/* Delta pill */}
              <div className="mt-1.5">
                {isUp || isDown ? (
                  <span
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                      isUp
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    }`}
                  >
                    <span aria-hidden="true">{isUp ? '▲' : '▼'}</span>
                    {formatNumber(magnitude, lang)}
                  </span>
                ) : (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    {lang === 'bn' ? 'অপরিবর্তিত' : 'Flat'}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
