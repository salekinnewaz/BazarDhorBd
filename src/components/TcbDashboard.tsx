import {
  ArrowDownRight,
  ArrowUpRight,
  Clock,
  Lightbulb,
  Loader2,
  MapPin,
  PlusCircle,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useState } from 'react';
import { CATEGORIES, DHAKA_AREAS, PLATFORMS } from '../data/markets';
import {
  CartOptimizationResult,
  CategoryId,
  CrowdPriceReport,
  DhakaAreaId,
  Language,
  Product,
} from '../types';
import {
  formatDecimal,
  formatNumber,
  formatRelativeTime,
  formatTaka,
  getTodayLabel,
} from '../utils/i18n';
import {
  buildRuleBasedSavingsTip,
  getLocalBazarRange,
  getLowestOnlineOffer,
  matchesProductQuery,
} from '../utils/optimizer';

interface TcbDashboardProps {
  products: Product[];
  crowdReports: CrowdPriceReport[];
  optimization: CartOptimizationResult;
  areaId: DhakaAreaId;
  lang: Language;
  lastSyncAt: string | null;
  onOpenProduct: (product: Product) => void;
  onOpenReportModal: () => void;
  onSyncAll: () => void;
  syncInProgress: boolean;
  syncStatus: string | null;
}

export function TcbDashboard({
  products,
  crowdReports,
  optimization,
  areaId,
  lang,
  lastSyncAt,
  onOpenProduct,
  onOpenReportModal,
  onSyncAll,
  syncInProgress,
  syncStatus,
}: TcbDashboardProps) {
  const [tableQuery, setTableQuery] = useState('');
  const [tableCategory, setTableCategory] = useState<CategoryId>('all');

  const area = DHAKA_AREAS.find((a) => a.id === areaId) ?? DHAKA_AREAS[0];
  const ruleTip = buildRuleBasedSavingsTip(products, optimization, areaId, lang);

  const topDrops = [...products]
    .filter((p) => p.weeklyChangePercent < 0)
    .sort((a, b) => a.weeklyChangePercent - b.weeklyChangePercent)
    .slice(0, 4);

  const topHikes = [...products]
    .filter((p) => p.weeklyChangePercent > 0)
    .sort((a, b) => b.weeklyChangePercent - a.weeklyChangePercent)
    .slice(0, 4);

  const filteredRows = products.filter((p) => {
    if (tableCategory !== 'all' && p.category !== tableCategory) return false;
    return matchesProductQuery(p, tableQuery);
  });

  const handleAskAdvisor = async (e: React.FormEvent) => {
    e.preventDefault();
    onSyncAll();
  };

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {getTodayLabel(lang)} ·{' '}
            {lang === 'bn'
              ? 'ট্রেডিং কর্পোরেশন অব বাংলাদেশ (টিসিবি) দৈনিক বাজারদর'
              : 'Trading Corporation of Bangladesh (TCB) Daily Market Reference'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            {lang === 'bn'
              ? 'টিসিবি সরকারি দর ও সাপ্তাহিক বাজার আপডেট'
              : 'TCB Daily Rates & Weekly Price Movers'}
          </h1>
        </div>

        <button
          type="button"
          onClick={onOpenReportModal}
          className="h-11 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <PlusCircle className="w-4 h-4" />
          <span>{lang === 'bn' ? 'কাঁচাবাজারের দর দিন' : 'Report Local Price'}</span>
        </button>
      </div>

      {/* Transparent Data Source & Freshness Note */}
      <div className="px-4 py-3 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
        {lang === 'bn'
          ? 'ডাটা সোর্স তথ্য: মূল তালিকার দামগুলো ঢাকার সাম্প্রতিক বাজার ও টিসিবি রেফারেন্সের ভিত্তিতে তৈরি। "সব দাম আপডেট করুন" বাটনে ক্লিক করলে চালডাল, স্বপ্ন ও মীনা বাজার থেকে সরাসরি লাইভ দাম স্ক্র্যাপ করা হয়, আর টিসিবির দৈনিক সরকারি দর PDF থেকে নির্ভরযোগ্যভাবে আপডেট হয়। যেকোনো পণ্যের বিস্তারিত খুলে "লাইভ দাম রিফ্রেশ করুন" বাটনে ক্লিক করে একটি পণ্যের দামও তাৎক্ষণিকভাবে নেওয়া যায়।'
          : 'Data Transparency: Base catalog tables use curated Dhaka market & TCB reference estimates. Click "Sync All Prices" to scrape live prices directly from Chaldal, Shwapno and Meena Bazar, and to pull the TCB daily official rate sheet PDF. Open any product and use "Refresh Live Price" to re-scrape a single item on demand.'}
      </div>

      {/* Smart Savings Tip / AI Bazar Assistant Banner */}
      <section className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Lightbulb className="w-5 h-5" />
          </div>
          <div className="space-y-1 flex-1">
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              {lang === 'bn'
                ? 'স্মার্ট বাজার সাশ্রয় টিপস ও পরামর্শদাতা'
                : 'Smart Bazar Savings Tip & Assistant'}
            </div>
            <p className="text-sm sm:text-[15px] text-slate-800 dark:text-slate-100 leading-relaxed">
              {ruleTip}
            </p>
          </div>
        </div>

        {/* Sync All — scrapes every mapped store via the local backend */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-2">
          <button
            type="button"
            onClick={handleAskAdvisor}
            disabled={syncInProgress}
            className="h-11 px-4 rounded-xl bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {syncInProgress ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span>
              {syncInProgress
                ? lang === 'bn'
                  ? 'দাম আপডেট হচ্ছে...'
                  : 'Syncing prices...'
                : lang === 'bn'
                  ? 'সব দাম আপডেট করুন (Sync All)'
                  : 'Sync All Prices'}
            </span>
          </button>

          <div className="text-[11px] text-slate-500 dark:text-slate-400 sm:ml-1">
            {syncStatus ? (
              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                {syncStatus}
              </span>
            ) : lastSyncAt ? (
              <>
                {lang === 'bn' ? 'সর্বশেষ সিঙ্ক:' : 'Last synced:'}{' '}
                {formatRelativeTime(lastSyncAt, lang)}
              </>
            ) : (
              lang === 'bn'
                ? 'এখনো কোনো সিঙ্ক হয়নি — স্টোর থেকে লাইভ দাম আনতে বাটনে ক্লিক করুন।'
                : 'No sync yet — click the button to pull live prices from the stores.'
            )}
          </div>
        </div>
      </section>

      {/* Weekly Price Movers: Top Price Drops & Top Price Hikes */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Top Price Drops */}
        <div className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ArrowDownRight className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              <span>{lang === 'bn' ? 'এ সপ্তাহে দাম কমেছে' : 'Top Price Drops This Week'}</span>
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'bn' ? 'গত ৭ দিন' : 'Last 7 days'}
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {topDrops.map((p) => {
              const lowest = getLowestOnlineOffer(p);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onOpenProduct(p)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {lang === 'bn' ? p.nameBn : p.nameEn}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {lang === 'bn'
                        ? PLATFORMS[lowest.platformId].nameBn
                        : PLATFORMS[lowest.platformId].nameEn}{' '}
                      · {lang === 'bn' ? p.packLabelBn : p.packLabelEn}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-white">
                      {formatTaka(lowest.price, lang)}
                    </div>
                    <div className="font-mono tabular-nums text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                      ▼ {formatDecimal(p.weeklyChangePercent, lang)}%
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Top Price Hikes */}
        <div className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ArrowUpRight className="w-5 h-5 text-rose-600 dark:text-rose-400" />
              <span>{lang === 'bn' ? 'এ সপ্তাহে দাম বেড়েছে' : 'Top Price Hikes This Week'}</span>
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'bn' ? 'গত ৭ দিন' : 'Last 7 days'}
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {topHikes.map((p) => {
              const lowest = getLowestOnlineOffer(p);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onOpenProduct(p)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {lang === 'bn' ? p.nameBn : p.nameEn}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {lang === 'bn'
                        ? PLATFORMS[lowest.platformId].nameBn
                        : PLATFORMS[lowest.platformId].nameEn}{' '}
                      · {lang === 'bn' ? p.packLabelBn : p.packLabelEn}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-white">
                      {formatTaka(lowest.price, lang)}
                    </div>
                    <div className="font-mono tabular-nums text-xs font-semibold text-rose-700 dark:text-rose-400">
                      ▲ {formatDecimal(p.weeklyChangePercent, lang)}%
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Searchable TCB Official Retail Price Reference Table */}
      <section className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              {lang === 'bn'
                ? 'টিসিবি দৈনিক সরকারি খুচরা মূল্য তালিকা'
                : 'TCB Daily Official Retail Price Table'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'bn'
                ? 'পিডিএফ ছাড়াই সহজে টিসিবি দর বনাম অনলাইন ও কাঁচাবাজারের পার্থক্য দেখুন'
                : 'Clean, searchable comparison of TCB official rates vs. online stores and local bazars'}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={tableQuery}
                onChange={(e) => setTableQuery(e.target.value)}
                placeholder={lang === 'bn' ? 'তালিকায় খুঁজুন...' : 'Filter table...'}
                className="h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600 w-full sm:w-48"
              />
            </div>

            <select
              value={tableCategory}
              onChange={(e) => setTableCategory(e.target.value as CategoryId)}
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs sm:text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600 cursor-pointer"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {lang === 'bn' ? c.nameBn : c.nameEn}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-semibold">
                  {lang === 'bn' ? 'পণ্যের নাম' : 'Commodity'}
                </th>
                <th className="py-3 px-3 font-semibold text-right">
                  {lang === 'bn' ? 'টিসিবি সরকারি দর' : 'TCB Official'}
                </th>
                <th className="py-3 px-3 font-semibold text-right">
                  {lang === 'bn' ? 'কাঁচাবাজার' : 'Local Bazar'}
                </th>
                <th className="py-3 px-3 font-semibold text-right">
                  {lang === 'bn' ? 'অনলাইন সর্বনিম্ন' : 'Online Lowest'}
                </th>
                <th className="py-3 px-4 font-semibold text-right">
                  {lang === 'bn' ? 'সাপ্তাহিক পরিবর্তন' : '7d Trend'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filteredRows.map((p) => {
                const lowest = getLowestOnlineOffer(p);
                const localRange = getLocalBazarRange(p, areaId, crowdReports);
                const isDrop = p.weeklyChangePercent < 0;
                const isHike = p.weeklyChangePercent > 0;

                return (
                  <tr
                    key={p.id}
                    onClick={() => onOpenProduct(p)}
                    className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {lang === 'bn' ? p.nameBn : p.nameEn}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {lang === 'bn' ? p.tcbRange.unitLabelBn : p.tcbRange.unitLabelEn}
                      </div>
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatTaka(p.tcbRange.min, lang)}–{formatNumber(p.tcbRange.max, lang)}
                    </td>

                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                      {formatTaka(localRange.min, lang)}–{formatNumber(localRange.max, lang)}
                    </td>

                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                        {formatTaka(lowest.price, lang)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {lang === 'bn'
                          ? PLATFORMS[lowest.platformId].nameBn
                          : PLATFORMS[lowest.platformId].nameEn}
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap">
                      {isDrop ? (
                        <span className="text-emerald-700 dark:text-emerald-400">
                          ▼ {formatDecimal(p.weeklyChangePercent, lang)}%
                        </span>
                      ) : isHike ? (
                        <span className="text-rose-700 dark:text-rose-400">
                          ▲ {formatDecimal(p.weeklyChangePercent, lang)}%
                        </span>
                      ) : (
                        <span className="text-slate-400">0.0%</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Verified Recent Local Kacha Bazar Reports Feed */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              {lang === 'bn'
                ? 'সাম্প্রতিক যাচাইকৃত কাঁচাবাজার রিপোর্ট'
                : 'Verified Recent Local Bazar Reports'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'bn'
                ? 'ঢাকার বিভিন্ন বাজার থেকে ক্রেতাদের পাঠানো সর্বশেষ বাজারদর'
                : 'Live community-submitted kacha bazar prices across Dhaka'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {crowdReports.slice(0, 8).map((rep) => {
            const product = products.find((p) => p.id === rep.productId);
            const repArea = DHAKA_AREAS.find((a) => a.id === rep.areaId);
            if (!product) return null;

            return (
              <div
                key={rep.id}
                onClick={() => onOpenProduct(product)}
                className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 hover:border-emerald-600/40 rounded-2xl p-4 flex items-start justify-between gap-3 transition-colors cursor-pointer"
              >
                <div className="space-y-1 min-w-0">
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {lang === 'bn' ? rep.bazarNameBn : rep.bazarNameEn}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{lang === 'bn' ? repArea?.nameBn : repArea?.nameEn}</span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {lang === 'bn' ? product.nameBn : product.nameEn}
                  </div>
                  {rep.note && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                      {rep.note}
                    </p>
                  )}
                  <div className="text-[11px] text-slate-400 flex items-center gap-1.5 pt-0.5">
                    <span>{rep.reporterName}</span>
                    <span aria-hidden="true">·</span>
                    <Clock className="w-3 h-3" />
                    <span>{formatRelativeTime(rep.createdAt, lang)}</span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="font-mono tabular-nums text-lg font-bold text-amber-800 dark:text-amber-300">
                    {formatTaka(rep.price, lang)}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    / {lang === 'bn' ? rep.unitLabelBn : rep.unitLabelEn}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
