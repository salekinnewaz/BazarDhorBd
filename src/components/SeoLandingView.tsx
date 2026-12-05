import { ArrowRight, MapPin, Store, TrendingDown, TrendingUp } from 'lucide-react';
import { DHAKA_AREAS } from '../data/markets';
import { CrowdPriceReport, DhakaAreaId, Product } from '../types';
import { buildAreaFaq, buildProductFaq, FaqEntry } from '../utils/faq';
import { formatNumber, formatTaka } from '../utils/i18n';
import { getLowestOnlineOffer } from '../utils/optimizer';
import { FaqAccordion } from './FaqAccordion';

interface SeoLandingViewProps {
  kind: 'product' | 'area' | 'compare' | 'ramadan';
  products: Product[];
  areaId: DhakaAreaId;
  crowdReports: CrowdPriceReport[];
  /** Called when the shopper clicks through to the full app. */
  onOpenProduct: (product: Product) => void;
  /** Called when the shopper switches the app's selected area. */
  onChangeArea: (areaId: DhakaAreaId) => void;
}

/**
 * The SEO landing views.
 *
 * These render *inside* the app shell, so a shopper who lands on
 * `/price/soybean-oil-5l` gets the full interactive experience — but the
 * static pre-renderer writes the same information as plain HTML for the
 * crawlers, which is what actually ranks the page.
 */
export function SeoLandingView({
  kind,
  products,
  areaId,
  crowdReports,
  onOpenProduct,
  onChangeArea,
}: SeoLandingViewProps) {
  if (kind === 'product') {
    const product = products[0];
    if (!product) return null;

    const cheapest = getLowestOnlineOffer(product);
    const priciest = [...product.platformPrices].sort((a, b) => b.price - a.price)[0];
    const local = product.localPricesByArea.find((l) => l.areaId === areaId)
      ?? product.localPricesByArea[0];
    const faq = buildProductFaq(product);
    const isDrop = product.weeklyChangePercent < 0;

    return (
      <div className="space-y-6">
        {/* The price headline — the single number the query was about. */}
        <section className="bg-emerald-700 text-white rounded-2xl p-5 sm:p-7 space-y-4">
          <div>
            <p className="text-xs font-medium text-emerald-100">
              আজকের দাম • {product.packLabelBn}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold mt-1">
              {product.nameBn}
            </h1>
            <p className="text-sm text-emerald-50 mt-1">
              {product.brandBn} • {product.packLabelEn}
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-6">
            <div>
              <span className="text-xs text-emerald-100 block">সবচেয়ে কম দাম</span>
              <span className="text-4xl font-bold font-mono tabular-nums tracking-tight">
                {formatTaka(cheapest.price, 'bn')}
              </span>
            </div>
            <div className="pb-1">
              <span className="text-xs text-emerald-100 block">সবচেয়ে বেশি দাম</span>
              <span className="text-lg font-semibold font-mono tabular-nums">
                {formatTaka(priciest.price, 'bn')}
              </span>
            </div>
            <div className="pb-1">
              <span className="text-xs text-emerald-100 block">টিসিবি সরকারি দর</span>
              <span className="text-lg font-semibold font-mono tabular-nums">
                {formatTaka(product.tcbRange.min, 'bn')}–{formatTaka(product.tcbRange.max, 'bn')}
              </span>
            </div>
            {local && (
              <div className="pb-1">
                <span className="text-xs text-emerald-100 block">কাঁচাবাজার</span>
                <span className="text-lg font-semibold font-mono tabular-nums">
                  {formatTaka(local.min, 'bn')}–{formatTaka(local.max, 'bn')}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold ${
                isDrop
                  ? 'bg-white/20 text-white'
                  : 'bg-rose-500/30 text-rose-50'
              }`}
            >
              {isDrop ? (
                <TrendingDown className="w-3.5 h-3.5" />
              ) : (
                <TrendingUp className="w-3.5 h-3.5" />
              )}
              ৭ দিনে {formatNumber(Math.abs(product.weeklyChangePercent), 'bn')}%
            </span>
            <button
              type="button"
              onClick={() => onOpenProduct(product)}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-xl bg-white text-emerald-800 text-xs font-bold hover:bg-emerald-50 transition-colors cursor-pointer"
            >
              সব দাম তুলনা করুন
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </section>

        {/* The per-store table. */}
        <section className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
            আজকে {product.nameBn} কোথায় কত?
          </h2>
          <div className="space-y-2">
            {product.platformPrices.map((offer) => (
              <div
                key={offer.platformId}
                className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800 last:border-0"
              >
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                  <Store className="w-4 h-4 text-slate-400 shrink-0" />
                  {offer.platformId}
                </span>
                <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                  {formatTaka(offer.price, 'bn')}
                </span>
              </div>
            ))}
            {local && (
              <div className="flex items-center justify-between gap-3 py-2">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                  <MapPin className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  {local.bazarNameBn}
                </span>
                <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                  {formatTaka(local.min, 'bn')}–{formatTaka(local.max, 'bn')}
                </span>
              </div>
            )}
          </div>
        </section>

        <FaqAccordion
          entries={faq}
          title="সাধারণ প্রশ্ন"
          subtitle="আজকের দাম নিয়ে যা জানা দরকার"
        />
      </div>
    );
  }

  if (kind === 'area') {
    const area = DHAKA_AREAS.find((a) => a.id === areaId) ?? DHAKA_AREAS[0];
    const faq = buildAreaFaq(area.nameBn, area.nameEn, products);

    return (
      <div className="space-y-6">
        <section className="bg-emerald-700 text-white rounded-2xl p-5 sm:p-7 space-y-3">
          <p className="text-xs font-medium text-emerald-100 inline-flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5" />
            ঢাকা
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold">
            {area.nameBn} কাঁচাবাজারের আজকের দাম
          </h1>
          <p className="text-sm text-emerald-50">
            {area.nameEn} Kacha Bazar — আজকের দাম, টিসিবি রেফারেন্স দর ও অনলাইন
            স্টোরের সাথে তুলনা।
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {DHAKA_AREAS.filter((a) => a.id !== 'all-dhaka').map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => onChangeArea(a.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  a.id === areaId
                    ? 'bg-white text-emerald-800'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                {a.nameBn}
              </button>
            ))}
          </div>
        </section>

        <AreaPriceTable products={products} areaId={areaId} onOpenProduct={onOpenProduct} />

        <FaqAccordion
          entries={faq}
          title={`${area.nameBn} কাঁচাবাজার নিয়ে প্রশ্ন`}
          subtitle="আজকের দাম ও তুলনা নিয়ে সাধারণ প্রশ্ন"
        />
      </div>
    );
  }

  if (kind === 'compare') {
    return (
      <CompareLandingView
        products={products}
        onOpenProduct={onOpenProduct}
      />
    );
  }

  // Ramadan
  const essentials = products.filter((p) =>
    ['rice-lentils', 'oil', 'protein', 'veggies-spices', 'dairy-essentials'].includes(
      p.category,
    ),
  );
  const faq = buildAreaFaq('রমজান বাজারদর', 'Ramadan Bazar Dor', essentials);

  return (
    <div className="space-y-6">
      <section className="bg-emerald-700 text-white rounded-2xl p-5 sm:p-7 space-y-3">
        <p className="text-xs font-medium text-emerald-100">সিজনাল বাজারদর</p>
        <h1 className="text-2xl sm:text-3xl font-bold">রমজান বাজারদর</h1>
        <p className="text-sm text-emerald-50">
          রমজানের বাজারের জন্য প্রয়োজনীয় খালিসা, চাল, ডাল, তেল, ডিম, মাংস ও
          শাকসবজির আজকের দাম। কাঁচাবাজার বনাম অনলাইন স্টোর — কোথায় কিনলে সাশ্রয়?
        </p>
      </section>

      <section className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
          রমজানের বাজারের প্রয়োজনীয় পণ্যের আজকের দাম
        </h2>
        <div className="space-y-2">
          {essentials.slice(0, 12).map((product) => {
            const cheapest = getLowestOnlineOffer(product);
            return (
              <button
                key={product.id}
                type="button"
                onClick={() => onOpenProduct(product)}
                className="w-full flex items-center justify-between gap-3 py-2.5 px-1 border-b border-slate-100 dark:border-slate-800 last:border-0 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg transition-colors text-left cursor-pointer"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {product.nameBn}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {product.packLabelBn}
                  </span>
                </span>
                <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                  {formatTaka(cheapest.price, 'bn')}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <FaqAccordion
        entries={faq}
        title="রমজান বাজারদর নিয়ে প্রশ্ন"
        subtitle="খালিসা, চাল-ডাল ও প্রস্তুত খাবার নিয়ে সাধারণ প্রশ্ন"
      />
    </div>
  );
}

/** The area's price table — every product with its local band. */
function AreaPriceTable({
  products,
  areaId,
  onOpenProduct,
}: {
  products: Product[];
  areaId: DhakaAreaId;
  onOpenProduct: (product: Product) => void;
}) {
  return (
    <section className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
      <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
        আজকের দাম তালিকা
      </h2>
      <div className="space-y-2">
        {products.map((product) => {
          const local = product.localPricesByArea.find((l) => l.areaId === areaId);
          const cheapest = getLowestOnlineOffer(product);
          return (
            <button
              key={product.id}
              type="button"
              onClick={() => onOpenProduct(product)}
              className="w-full flex items-center justify-between gap-3 py-2.5 px-1 border-b border-slate-100 dark:border-slate-800 last:border-0 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg transition-colors text-left cursor-pointer"
            >
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {product.nameBn}
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  {product.packLabelBn}
                </span>
              </span>
              <span className="text-right shrink-0">
                <span className="block font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                  {local
                    ? `${formatTaka(local.min, 'bn')}–${formatTaka(local.max, 'bn')}`
                    : formatTaka(cheapest.price, 'bn')}
                </span>
                <span className="block text-[10px] text-emerald-700 dark:text-emerald-400">
                  অনলাইন {formatTaka(cheapest.price, 'bn')}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** The Chaldal-vs-Shwapno comparison page. */
function CompareLandingView({
  products,
  onOpenProduct,
}: {
  products: Product[];
  onOpenProduct: (product: Product) => void;
}) {
  const chaldal = products.filter((p) =>
    p.platformPrices.some((o) => o.platformId === 'chaldal'),
  );
  const shwapno = products.filter((p) =>
    p.platformPrices.some((o) => o.platformId === 'shwapno'),
  );

  const totalOf = (list: Product[], platformId: string) =>
    list.reduce((sum, p) => {
      const offer = p.platformPrices.find((o) => o.platformId === platformId);
      return sum + (offer?.price ?? 0);
    }, 0);

  const chaldalTotal = totalOf(chaldal, 'chaldal');
  const shwapnoTotal = totalOf(shwapno, 'shwapno');
  const winner = chaldalTotal <= shwapnoTotal ? 'চালডাল' : 'স্বপ্ন';

  const faq: FaqEntry[] = [
    {
      question: 'চালডাল নাকি স্বপ্ন — কোনটিতে বাজার করলে সাশ্রয়?',
      questionBanglish: 'Chaldal naki Shwapno — kontite kore sajroy?',
      answer: `এই মুহূর্তে ${formatNumber(chaldal.length, 'bn')}টি পণ্য হিসাবে চালডাল মোট ${formatTaka(chaldalTotal, 'bn')}, আর স্বপ্ন মোট ${formatTaka(shwapnoTotal, 'bn')}। অর্থাৎ ${winner}-এ কেনা ${formatTaka(Math.abs(chaldalTotal - shwapnoTotal), 'bn')} সাশ্রয়ী।`,
      answerBanglish: `Ekhon Chaldal total ${formatTaka(chaldalTotal, 'bn')}, Shwapno total ${formatTaka(shwapnoTotal, 'bn')}.`,
    },
    {
      question: 'চালডাল ও স্বপ্নের ডেলিভারি ফি কত?',
      questionBanglish: 'Chaldal o Shwapno-r delivery fee koto?',
      answer:
        'দুটো স্টোরেই নির্দিষ্ট টাকার বেশি অর্ডারে ডেলিভারি ফি ফ্রি। সঠিক ফি-সহ মোট খরচ দেখতে অ্যাপের বাজার লিস্ট অপটিমাইজার ব্যবহার করুন।',
      answerBanglish:
        'Duitar same fixed taka-r beshi order-e delivery free. App-er optimizer-e exact total dekha jay.',
    },
    {
      question: 'কোন পণ্যটিতে চালডাল বেশি সাশ্রয়ী?',
      questionBanglish: 'Kon product-e Chaldal beshi sajroyi?',
      answer: 'নিচের তালিকায় প্রতিটি পণ্যের দুই স্টোরের দাম পাশাপাশি দেখানো হয়েছে।',
      answerBanglish: 'Nicher list-e prootpoti product-er dui store-r dam pasapashi dekha hoyeche.',
    },
  ];

  return (
    <div className="space-y-6">
      <section className="bg-emerald-700 text-white rounded-2xl p-5 sm:p-7 space-y-3">
        <p className="text-xs font-medium text-emerald-100">স্টোর তুলনা</p>
        <h1 className="text-2xl sm:text-3xl font-bold">চালডাল vs স্বপ্ন</h1>
        <p className="text-sm text-emerald-50">
          আজকের দাম অনুযায়ী {winner}-এ কেনা সবচেয়ে সাশ্রয়ী — মোট পার্থক্য{' '}
          {formatTaka(Math.abs(chaldalTotal - shwapnoTotal), 'bn')}।
        </p>
      </section>

      <section className="bg-white dark:bg-[#131C1A] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
          পণ্য অনুযায়ী দামের পার্থক্য
        </h2>
        <div className="space-y-2">
          {products.map((product) => {
            const c = product.platformPrices.find((o) => o.platformId === 'chaldal');
            const s = product.platformPrices.find((o) => o.platformId === 'shwapno');
            if (!c || !s) return null;
            const diff = s.price - c.price;
            return (
              <button
                key={product.id}
                type="button"
                onClick={() => onOpenProduct(product)}
                className="w-full flex items-center justify-between gap-3 py-2.5 px-1 border-b border-slate-100 dark:border-slate-800 last:border-0 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg transition-colors text-left cursor-pointer"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {product.nameBn}
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {product.packLabelBn}
                  </span>
                </span>
                <span className="text-right shrink-0 font-mono tabular-nums text-xs">
                  <span className="block">
                    চালডাল {formatTaka(c.price, 'bn')}
                  </span>
                  <span className="block text-slate-500 dark:text-slate-400">
                    স্বপ্ন {formatTaka(s.price, 'bn')}
                  </span>
                  {diff !== 0 && (
                    <span
                      className={`block font-semibold ${
                        diff > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {diff > 0 ? 'চালডাল সস্তা' : 'স্বপ্ন সস্তা'}{' '}
                      {formatTaka(Math.abs(diff), 'bn')}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <FaqAccordion
        entries={faq}
        title="চালডাল ও স্বপ্ন নিয়ে প্রশ্ন"
        subtitle="দুটো স্টোরের দাম ও সাশ্রয় নিয়ে সাধারণ প্রশ্ন"
      />
    </div>
  );
}
