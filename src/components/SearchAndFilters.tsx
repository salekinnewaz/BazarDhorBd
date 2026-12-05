import { ArrowUpDown, Plus, Search, X } from 'lucide-react';
import { CATEGORIES, DHAKA_AREAS, TRENDING_SEARCHES } from '../data/markets';
import { CategoryId, DhakaAreaId, Language, Product } from '../types';
import { formatNumber, getTodayLabel } from '../utils/i18n';
import { MarketPulseTicker } from './MarketPulseTicker';

export type SortMode = 'best-price' | 'biggest-drop' | 'biggest-hike' | 'name';

interface SearchAndFiltersProps {
  lang: Language;
  areaId: DhakaAreaId;
  query: string;
  onChangeQuery: (q: string) => void;
  category: CategoryId;
  onChangeCategory: (cat: CategoryId) => void;
  sortMode: SortMode;
  onChangeSort: (mode: SortMode) => void;
  totalMatching: number;
  /** The full catalogue, so the ticker can price its bellwethers. */
  products: Product[];
  onOpenProduct: (product: Product) => void;
  onOpenReportModal: () => void;
}

export function SearchAndFilters({
  lang,
  areaId,
  query,
  onChangeQuery,
  category,
  onChangeCategory,
  sortMode,
  onChangeSort,
  totalMatching,
  products,
  onOpenProduct,
  onOpenReportModal,
}: SearchAndFiltersProps) {
  const activeArea = DHAKA_AREAS.find((a) => a.id === areaId) ?? DHAKA_AREAS[0];

  return (
    <section className="space-y-4">
      {/* Compact Utility Hero Bar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 pt-1">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
            <span>{getTodayLabel(lang)}</span>
            <span aria-hidden="true">·</span>
            <span>{lang === 'bn' ? activeArea.nameBn : activeArea.nameEn}</span>
            <span aria-hidden="true">·</span>
            <span>
              {lang === 'bn'
                ? '৫ অনলাইন স্টোর + কাঁচাবাজার + টিসিবি'
                : '5 Online Stores + Local Bazar + TCB'}
            </span>
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 mt-1 text-balance">
            {lang === 'bn'
              ? 'আজকের নিত্যপণ্যের বাজারদর তুলনা করুন'
              : 'Compare Daily Grocery & Kacha Bazar Prices'}
          </h1>
        </div>

        <button
          type="button"
          onClick={onOpenReportModal}
          className="hidden sm:inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-emerald-700/25 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{lang === 'bn' ? 'আজকের বাজার দর দিন' : 'Report Local Bazar Price'}</span>
        </button>
      </div>

      {/* Prominent Instant Search Bar */}
      <div className="relative">
        <Search
          className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => onChangeQuery(e.target.value)}
          placeholder={
            lang === 'bn'
              ? 'পণ্য খুঁজুন — যেমন: মিনিকেট চাল, সয়াবিন তেল, dim, peyaj, alu, murgi...'
              : 'Search in English, Bangla, or Banglish — e.g. miniket chal, dim, peyaj, oil...'
          }
          className="w-full h-12 pl-11 pr-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C1A] text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-600 transition-shadow shadow-xs"
        />
        {query && (
          <button
            type="button"
            onClick={() => onChangeQuery('')}
            aria-label={lang === 'bn' ? 'মুছুন' : 'Clear search'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Market Pulse Ticker — directly under the search bar, above the fold */}
      <MarketPulseTicker products={products} lang={lang} onOpenProduct={onOpenProduct} />

      {/* Trending Quick-Search Buttons */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
          {lang === 'bn' ? 'জনপ্রিয় খোঁজ:' : 'Trending:'}
        </span>
        {TRENDING_SEARCHES.map((item) => {
          const isActive = query.trim().toLowerCase() === item.query.toLowerCase();
          return (
            <button
              key={item.query}
              type="button"
              onClick={() => onChangeQuery(isActive ? '' : item.query)}
              className={`h-8 px-3 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isActive
                  ? 'bg-emerald-700 text-white'
                  : 'bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-emerald-600/50 hover:text-emerald-700 dark:hover:text-emerald-400'
              }`}
            >
              {lang === 'bn' ? item.labelBn : item.labelEn}
            </button>
          );
        })}
      </div>

      {/* Horizontal Category Filter Tabs + Sort Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1 border-b border-slate-200/80 dark:border-slate-800 pb-3">
        <div
          role="tablist"
          aria-label={lang === 'bn' ? 'পণ্য ক্যাটাগরি' : 'Product categories'}
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar"
        >
          {CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => onChangeCategory(cat.id)}
                className={`h-10 px-3.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-slate-900 dark:bg-emerald-700 text-white shadow-xs'
                    : 'bg-slate-100/80 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                {lang === 'bn' ? cat.nameBn : cat.nameEn}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between lg:justify-end gap-3 shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {lang === 'bn'
              ? `${formatNumber(totalMatching, 'bn')}টি পণ্য`
              : `${totalMatching} items`}
          </span>

          <div className="flex items-center gap-1.5">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <select
              aria-label={lang === 'bn' ? 'সাজান' : 'Sort products'}
              value={sortMode}
              onChange={(e) => onChangeSort(e.target.value as SortMode)}
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131C1A] text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-600 cursor-pointer"
            >
              <option value="best-price">
                {lang === 'bn' ? 'সেরা সাশ্রয়' : 'Best Savings'}
              </option>
              <option value="biggest-drop">
                {lang === 'bn' ? 'দাম কমেছে আগে' : 'Biggest Price Drops'}
              </option>
              <option value="biggest-hike">
                {lang === 'bn' ? 'দাম বেড়েছে আগে' : 'Biggest Price Hikes'}
              </option>
              <option value="name">
                {lang === 'bn' ? 'নাম অনুযায়ী' : 'Name (A–Z)'}
              </option>
            </select>
          </div>
        </div>
      </div>
    </section>
  );
}
