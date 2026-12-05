import {
  Check,
  CircleDollarSign,
  Info,
  ShoppingCart,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { DHAKA_AREAS } from '../data/markets';
import {
  CrowdPriceReport,
  DhakaAreaId,
  Language,
  Product,
  ShoppingSession,
} from '../types';
import { formatNumber, formatTaka } from '../utils/i18n';
import {
  calculateShoppingTotals,
  formatShoppingTotals,
} from '../utils/shoppingMode';

interface ShoppingModePanelProps {
  session: ShoppingSession;
  products: Product[];
  crowdReports: CrowdPriceReport[];
  areaId: DhakaAreaId;
  lang: Language;
  /** Called when the shopper ticks an item off, or unticks it. */
  onToggleChecked: (productId: string) => void;
  /** Called when a price is typed for a line. */
  onRecordPrice: (productId: string, paidPrice: number, quantity: number) => void;
  /** Called when the community-sharing toggle flips. */
  onToggleShare: (share: boolean) => void;
  /** Called when the shopper asks to share the recorded prices. */
  onShareCaptured: () => void;
}

const PRICE_INPUT_WIDTH = 'w-24';

/**
 * Shopping Mode: the panel shown while the shopper is physically in the
 * bazar with the app open.
 *
 * Each line carries a tick and a one-tap price box. The shopper ticks what
 * they have bought and types what they paid; the panel keeps the running
 * comparison between their real spend and the estimate.
 */
export function ShoppingModePanel({
  session,
  products,
  crowdReports,
  areaId,
  lang,
  onToggleChecked,
  onRecordPrice,
  onToggleShare,
  onShareCaptured,
}: ShoppingModePanelProps) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const area = DHAKA_AREAS.find((a) => a.id === areaId) ?? DHAKA_AREAS[0];

  const totals = calculateShoppingTotals(session);

  const handlePriceChange = (
    productId: string,
    quantity: number,
    raw: string,
  ) => {
    setDraft((prev) => ({ ...prev, [productId]: raw }));
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || numeric <= 0) return;
    onRecordPrice(productId, Math.round(numeric), quantity);
  };

  return (
    <div className="space-y-3">
      {/* Running summary */}
      <div className="rounded-2xl bg-slate-900 dark:bg-[#0F1715] text-white p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <ShoppingCart className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="text-xs font-medium text-slate-300">
              {lang === 'bn' ? 'বাজার মোড' : 'Shopping Mode'}
            </span>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
            {formatNumber(totals.checkedCount, lang)}/{formatNumber(session.lines.length, lang)}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <span className="text-[11px] text-slate-400 block">
              {lang === 'bn' ? 'আনুমানিক খরচ' : 'Estimated'}
            </span>
            <span className="font-mono tabular-nums font-bold text-lg">
              {formatTaka(totals.estimatedTotal, lang)}
            </span>
          </div>
          <div>
            <span className="text-[11px] text-slate-400 block">
              {lang === 'bn' ? 'প্রকৃত খরচ' : 'Actual spend'}
            </span>
            <span className="font-mono tabular-nums font-bold text-lg text-emerald-400">
              {formatTaka(totals.actualTotal, lang)}
            </span>
          </div>
        </div>

        {totals.pricedCount > 0 && (
          <div
            className={`text-xs font-semibold pt-2 border-t border-white/10 ${
              totals.difference <= 0
                ? 'text-emerald-400'
                : 'text-amber-400'
            }`}
          >
            {formatShoppingTotals(totals, lang)}
          </div>
        )}

        {totals.pricedCount < totals.checkedCount && (
          <p className="text-[11px] text-slate-400 flex items-start gap-1.5">
            <Info className="w-3 h-3 mt-0.5 shrink-0" />
            <span>
              {lang === 'bn'
                ? `আরও ${formatNumber(totals.checkedCount - totals.pricedCount, 'bn')}টি পণ্যের আসল দাম লিখলে পুরো হিসাব দেখা যাবে।`
                : `Add the price paid for ${totals.checkedCount - totals.pricedCount} more item(s) to see the full comparison.`}
            </span>
          </p>
        )}
      </div>

      {/* The shopping lines */}
      <div className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
        {session.lines.map((line) => {
          const product = products.find((p) => p.id === line.productId);
          if (!product) return null;

          const checked = session.checkedProductIds.includes(line.productId);
          const recorded = line.entry?.paidPrice ?? null;
          const draftValue = draft[line.productId] ?? (recorded ? String(recorded) : '');

          return (
            <div
              key={line.productId}
              className={`p-3.5 flex items-center gap-3 transition-colors ${
                checked
                  ? 'bg-emerald-50/60 dark:bg-emerald-950/20'
                  : ''
              }`}
            >
              {/* Tick */}
              <button
                type="button"
                onClick={() => onToggleChecked(line.productId)}
                aria-label={
                  lang === 'bn'
                    ? `${product.nameBn} কিনেছেন মার্ক করুন`
                    : `Mark ${product.nameEn} as bought`
                }
                aria-pressed={checked}
                className={`w-8 h-8 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                  checked
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'border-slate-300 dark:border-slate-600 text-transparent hover:border-emerald-600'
                }`}
              >
                <Check className="w-4 h-4" strokeWidth={3} />
              </button>

              {/* Name + estimate */}
              <div className="min-w-0 flex-1">
                <div
                  className={`text-sm font-semibold truncate ${
                    checked
                      ? 'text-slate-900 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'bn' ? product.nameBn : product.nameEn}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {lang === 'bn' ? 'আনুমানিক' : 'est.'}{' '}
                  {formatTaka(line.estimatedPrice, lang)}
                  <span aria-hidden="true"> · </span>
                  {lang === 'bn' ? '×' : 'x'}
                  {formatNumber(line.quantity, lang)}
                </div>
              </div>

              {/* Inline price input */}
              <div className="flex items-center gap-1.5 shrink-0">
                <label
                  className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 text-right leading-tight"
                  htmlFor={`paid-${line.productId}`}
                >
                  {lang === 'bn' ? 'কত দিয়ে' : 'Paid'}
                  <br />
                  {lang === 'bn' ? 'কিনলেন?' : 'price?'}
                </label>
                <div className="relative">
                  <span className="absolute left-2 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 pointer-events-none">
                    ৳
                  </span>
                  <input
                    id={`paid-${line.productId}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={draftValue}
                    onChange={(e) =>
                      handlePriceChange(line.productId, line.quantity, e.target.value)
                    }
                    placeholder="___"
                    className={`${PRICE_INPUT_WIDTH} h-9 pl-6 pr-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-600`}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Passive crowd-data capture */}
      <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/90 dark:border-amber-900/60 p-3.5 space-y-2.5">
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={session.shareWithCommunity}
            onChange={(e) => onToggleShare(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded accent-emerald-700 cursor-pointer shrink-0"
          />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Users className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
              {lang === 'bn'
                ? 'বাজারদর আপডেটে সহায়তা করুন'
                : 'Help update BazarDor prices'}
            </span>
            <span className="block text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
              {lang === 'bn'
                ? `আপনি যে দামে কিনেছেন সেটি ${area.nameBn} এলাকার কাঁচাবাজারের দাম হিসেবে যোগ হবে — আপনার নাম ছাড়া।`
                : `The price you paid is added as the ${area.nameEn} kacha bazar rate. Your name is not attached.`}
            </span>
          </span>
        </label>

        {session.shareWithCommunity && totals.pricedCount > 0 && (
          <button
            type="button"
            onClick={onShareCaptured}
            className="w-full h-9 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <CircleDollarSign className="w-4 h-4" />
            {lang === 'bn'
              ? `${formatNumber(totals.pricedCount, 'bn')}টি দাম সংঘে শেয়ার করুন`
              : `Share ${totals.pricedCount} recorded price(s)`}
          </button>
        )}
      </div>
    </div>
  );
}
