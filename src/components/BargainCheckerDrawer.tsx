import {
  BadgeCheck,
  CircleAlert,
  HandCoins,
  Search,
  ThumbsDown,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { DHAKA_AREAS } from '../data/markets';
import { CrowdPriceReport, DhakaAreaId, Language, Product } from '../types';
import { formatTaka } from '../utils/i18n';
import { evaluateAskingPrice } from '../utils/bargain';
import { matchesProductQuery } from '../utils/optimizer';

interface BargainCheckerDrawerProps {
  isOpen: boolean;
  initialProductId?: string | null;
  areaId: DhakaAreaId;
  products: Product[];
  crowdReports: CrowdPriceReport[];
  lang: Language;
  onClose: () => void;
  /** Called when the shopper opens the full price-report flow for this item. */
  onReportPrice: (productId: string) => void;
}

/**
 * "দোকানদার কত চাইছে?" — the fair-price checker.
 *
 * The shopper types the price the vendor is asking for and immediately sees
 * whether it is a good deal, a fair price, or too much — along with the band
 * worth bargaining towards.
 */
export function BargainCheckerDrawer({
  isOpen,
  initialProductId,
  areaId,
  products,
  crowdReports,
  lang,
  onClose,
  onReportPrice,
}: BargainCheckerDrawerProps) {
  const [search, setSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string>(
    initialProductId ?? products[0]?.id ?? '',
  );
  const [askingPrice, setAskingPrice] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSelectedProductId(initialProductId ?? products[0]?.id ?? '');
    setAskingPrice('');
    setSearch('');
  }, [isOpen, initialProductId, products]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const selectedProduct =
    products.find((p) => p.id === selectedProductId) ?? products[0];

  const filteredProducts = useMemo(() => {
    if (!search.trim()) return products.slice(0, 40);
    return products.filter((p) => matchesProductQuery(p, search));
  }, [products, search]);

  const numericPrice = Number(askingPrice);
  const verdict =
    selectedProduct &&
    Number.isFinite(numericPrice) &&
    numericPrice > 0 &&
    askingPrice.trim() !== ''
      ? evaluateAskingPrice(selectedProduct, numericPrice, areaId, crowdReports)
      : null;

  const area = DHAKA_AREAS.find((a) => a.id === areaId) ?? DHAKA_AREAS[0];

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'bn' ? 'ন্যায্য দাম যাচাই' : 'Fair Price Checker'}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full bg-[#F6F8F7] dark:bg-[#0B1110] border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-white dark:bg-[#111917] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {lang === 'bn' ? 'ন্যায্য দাম যাচাই' : 'Fair Price Checker'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'bn'
                ? 'দোকানদার কত চাইছে জানতে দামটা লিখুন'
                : "Type the shopkeeper's asking price"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
            className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Product picker */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {lang === 'bn' ? 'কোন পণ্য?' : 'Which item?'}
            </label>

            <div className="relative mb-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  lang === 'bn' ? 'খুঁজুন (পেঁয়াজ, ডিম, তেল)...' : 'Search (onion, eggs, oil)...'
                }
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              aria-label={lang === 'bn' ? 'পণ্য নির্বাচন' : 'Select product'}
              className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {filteredProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {lang === 'bn' ? p.nameBn : p.nameEn}
                </option>
              ))}
            </select>
          </div>

          {/* Asking price */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {lang === 'bn'
                ? `দোকানদার কত চাইছে? (${selectedProduct?.packLabelBn ?? ''})`
                : `The shopkeeper is asking? (${selectedProduct?.packLabelEn ?? ''})`}
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono font-bold text-lg text-emerald-700 dark:text-emerald-400">
                ৳
              </span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={askingPrice}
                onChange={(e) => setAskingPrice(e.target.value)}
                placeholder={
                  selectedProduct
                    ? String(selectedProduct.tcbRange.min)
                    : '0'
                }
                className="w-full h-12 pl-9 pr-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-lg font-mono tabular-nums font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {/* Verdict */}
          {verdict && selectedProduct && (
            <div
              className={`rounded-2xl border p-4 space-y-2 ${
                verdict.level === 'good'
                  ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200/90 dark:border-emerald-900/60'
                  : verdict.level === 'fair'
                    ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200/90 dark:border-amber-900/60'
                    : 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200/90 dark:border-rose-900/60'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {verdict.level === 'good' ? (
                  <BadgeCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 mt-0.5 shrink-0" />
                ) : verdict.level === 'fair' ? (
                  <HandCoins className="w-5 h-5 text-amber-700 dark:text-amber-400 mt-0.5 shrink-0" />
                ) : (
                  <ThumbsDown className="w-5 h-5 text-rose-700 dark:text-rose-400 mt-0.5 shrink-0" />
                )}

                <div className="min-w-0">
                  <div
                    className={`text-base font-bold ${
                      verdict.level === 'good'
                        ? 'text-emerald-800 dark:text-emerald-300'
                        : verdict.level === 'fair'
                          ? 'text-amber-800 dark:text-amber-300'
                          : 'text-rose-800 dark:text-rose-300'
                    }`}
                  >
                    {lang === 'bn' ? verdict.headlineBn : verdict.headlineEn}
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-200 mt-1 leading-relaxed">
                    {lang === 'bn' ? verdict.detailBn : verdict.detailEn}
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-black/5 dark:border-white/10 flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-300">
                  {lang === 'bn' ? 'দরদামের লক্ষ্য' : 'Bargain towards'}
                </span>
                <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                  {formatTaka(verdict.targetMin, lang)}–
                  {formatTaka(verdict.targetMax, lang)}
                </span>
              </div>
            </div>
          )}

          {/* Reference panel */}
          {selectedProduct && (
            <div className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                <CircleAlert className="w-3.5 h-3.5 shrink-0" />
                <span className="font-semibold">
                  {lang === 'bn' ? 'তুলনার ভিত্তি' : 'Reference used'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {lang === 'bn' ? `${area.nameBn} কাঁচাবাজার` : `${area.nameEn} Kacha Bazar`}
                </span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {formatTaka(verdict?.targetMin ?? selectedProduct.tcbRange.min, lang)}–
                  {formatTaka(verdict?.targetMax ?? selectedProduct.tcbRange.max, lang)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-300">
                  {lang === 'bn' ? 'টিসিবি সরকারি দর' : 'TCB government rate'}
                </span>
                <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {formatTaka(selectedProduct.tcbRange.min, lang)}–
                  {formatTaka(selectedProduct.tcbRange.max, lang)}
                </span>
              </div>
            </div>
          )}

          {selectedProduct && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onReportPrice(selectedProduct.id);
              }}
              className="w-full h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {lang === 'bn'
                ? 'এই দামটি রিপোর্ট করে সবাইকে জানান'
                : 'Report this price for everyone else'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
