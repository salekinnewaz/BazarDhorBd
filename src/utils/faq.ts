/**
 * The Bangla + Banglish FAQ for a product price page.
 *
 * The questions are the ones shoppers actually type into Google, and the
 * answers are filled from the live price data — so the FAQ stays true after
 * the nightly sync without anyone editing it.
 *
 * "Banglish" means Bengali written in Latin script (`soya biner tel`),
 * which is how many people search in Bangladesh, so every question gets
 * both a Bangla and a Romanised phrasing.
 */

import { Product } from '../types';
import { formatTaka } from './i18n';
import { getLowestOnlineOffer } from './optimizer';
import { toBnDigits } from './seo';

export interface FaqEntry {
  /** The question, in Bangla. */
  question: string;
  /** The question, in Romanised Bengali. */
  questionBanglish: string;
  /** The answer, in Bangla. */
  answer: string;
  /** The answer, in Romanised Bengali. */
  answerBanglish: string;
}

/** The name of a platform, in Bangla and English. */
const PLATFORM_NAMES: Record<string, { bn: string; en: string }> = {
  chaldal: { bn: 'চালডাল', en: 'Chaldal' },
  shwapno: { bn: 'স্বপ্ন', en: 'Shwapno' },
  meenaclick: { bn: 'মীনাক্লিক', en: 'MeenaClick' },
  daraz: { bn: 'দারাজ মার্ট', en: 'Daraz Mart' },
  pandamart: { bn: 'পান্ডা মার্ট', en: 'Pandamart' },
};

/**
 * A Banglish spelling of a product's short name.
 *
 * The catalogue's `searchKeywords` already hold the Romanised spellings
 * shoppers use ("chal", "tel", "dim"), so the Banglish name is assembled
 * from those rather than transliterated — a machine transliteration of
 * "সয়াবিন তেল" would not match what anyone types.
 */
function banglishName(product: Product): string {
  const latin = product.searchKeywords.filter((k) => /^[a-z0-9\s]+$/i.test(k));
  // The keyword that best matches the name is usually the first Latin one.
  const noun = latin.find((k) => k.length >= 3) ?? product.nameEn.split(' ')[0];
  return noun.toLowerCase();
}

/** The Taka amount in Bengali digits. */
function taka(amount: number): string {
  return `৳${toBnDigits(Math.round(amount).toLocaleString('en-US'))}`;
}

/**
 * Build the FAQ for a product.
 *
 * The entries are derived from the price data itself: the cheapest store,
 * the most expensive store, the government's reference band, and the local
 * bazar band. A price change therefore rewrites the answers, which is the
 * point — a stale FAQ is worse than no FAQ.
 */
export function buildProductFaq(product: Product): FaqEntry[] {
  const cheapest = getLowestOnlineOffer(product);
  const priciest = [...product.platformPrices].sort((a, b) => b.price - a.price)[0];

  const cheapestName = PLATFORM_NAMES[cheapest.platformId] ?? {
    bn: cheapest.platformId,
    en: cheapest.platformId,
  };
  const priciestName = PLATFORM_NAMES[priciest.platformId] ?? {
    bn: priciest.platformId,
    en: priciest.platformId,
  };

  const local = product.localPricesByArea[0];
  const localMin = local?.min ?? 0;
  const localMax = local?.max ?? 0;

  const entries: FaqEntry[] = [];

  /* --- 1. The "what does it cost today" question --- */
  entries.push({
    question: `আজকে ${product.nameBn} দাম কত?`,
    questionBanglish: `Aajke ${banglishName(product)} dam koto?`,
    answer: `আজকে ${product.nameBn} (${product.packLabelBn}) সবচেয়ে কম ${taka(cheapest.price)} — ${cheapestName.bn}-এ পাওয়া যাচ্ছে। সবচেয়ে দামি স্টোরে এটি ${taka(priciest.price)}, তাই সর্বোচ্চ ${taka(priciest.price - cheapest.price)} বেশি। টিসিবি সরকারি রেফারেন্স দর ${taka(product.tcbRange.min)}–${taka(product.tcbRange.max)}।`,
    answerBanglish: `Aajke ${banglishName(product)} er dam ${taka(cheapest.price)} theke ${taka(priciest.price)}. Sobcheye kom ${cheapestName.en}-e paoa jachhe. TCB sarkari reference dar ${taka(product.tcbRange.min)}-${taka(product.tcbRange.max)}.`,
  });

  /* --- 2. The local bazar question --- */
  if (local && localMax > 0) {
    entries.push({
      question: `ঢাকার কাঁচাবাজারে ${product.nameBn} দাম কত?`,
      questionBanglish: `Dhakar kachabajar-e ${banglishName(product)} dam koto?`,
      answer: `${local.bazarNameBn}-এ ${product.nameBn} এর দাম ${taka(localMin)}–${taka(localMax)}। ঢাকার সব কাঁচাবাজারের গড় দাম অনলাইন স্টোরের চেয়ে প্রায়ই কম, তবে পরিবর্তন হয় — আজকের সব লোকাল দাম একসাথে দেখুন।`,
      answerBanglish: `${local.bazarNameEn}-e dam ${taka(localMin)}-${taka(localMax)}. Online store-er cheye kachabazarer dam onek shomoy kom.`,
    });
  }

  /* --- 3. The "which store is cheaper" question --- */
  entries.push({
    question: `${product.nameBn} কোন স্টোরে সস্তা?`,
    questionBanglish: `${banglishName(product)} kon store-e shosta?`,
    answer: `এখন সবচেয়ে সস্তা ${cheapestName.bn} (${taka(cheapest.price)}), আর সবচেয়ে দামি ${priciestName.bn} (${taka(priciest.price)})। ${taka(priciest.price - cheapest.price)} পার্থক্য — এই পার্থক্যই সঠিক স্টোর বেছে নেওয়ায় সাশ্রয়।`,
    answerBanglish: `Ekhon sobcheye shosta ${cheapestName.en} (${taka(cheapest.price)}), sobcheye dami ${priciestName.en} (${taka(priciest.price)}). ${taka(priciest.price - cheapest.price)} difference.`,
  });

  /* --- 4. The per-unit question --- */
  if (product.perUnitDivisor > 0) {
    const perUnit = Math.round(cheapest.price / product.perUnitDivisor);
    entries.push({
      question: `প্রতি ${product.unitBaseBn} ${product.nameBn} এর দাম কত?`,
      questionBanglish: `Proti ${product.unitBaseEn}-er dam koto?`,
      answer: `প্রতি ${product.unitBaseBn}-এ সবচেয়ে কম দাম ${taka(perUnit)} (${cheapestName.bn}-এ)। ${product.packLabelBn} বস্তা কিনলে সেই দামেই পাবেন।`,
      answerBanglish: `Proti ${product.unitBaseEn}-e sobcheye kom dam ${taka(perUnit)} (${cheapestName.en}-e).`,
    });
  }

  /* --- 5. The "is it going up or down" question --- */
  const change = product.weeklyChangePercent;
  const isDrop = change < 0;
  entries.push({
    question: `${product.nameBn}-এর দাম কি বাড়ছে নাকি কমছে?`,
    questionBanglish: `${banglishName(product)} er dam ki barche naki komche?`,
    answer: isDrop
      ? `গত ৭ দিনে ${product.nameBn}-এর দাম ${Math.abs(change).toFixed(1)}% কমেছে। এখন কিনলে সুবিধা — দাম আরও বাড়ার আশঙ্কা কম।`
      : change > 0
        ? `গত ৭ দিনে ${product.nameBn}-এর দাম ${change.toFixed(1)}% বেড়েছে। দাম বাড়ছে, তাই দ্রুত কেনা ভালো।`
        : `গত ৭ দিনে ${product.nameBn}-এর দাম উল্লেখযোগ্যভাবে বদলায়নি।`,
    answerBanglish: isDrop
      ? `Gat 7 dine dam ${Math.abs(change).toFixed(1)}% komche. Ekhon kinte sohoj.`
      : change > 0
        ? `Gat 7 dine dam ${change.toFixed(1)}% bereche. Druto kena bhalo.`
        : `Gat 7 dine dam tolobondho bodlayni.`,
  });

  /* --- 6. The TCB comparison question --- */
  entries.push({
    question: `টিসিবি দরের চেয়ে ${product.nameBn} সস্তা নাকি দামি?`,
    questionBanglish: `TCB dar-er cheye ${banglishName(product)} shosta naki dami?`,
    answer:
      product.tcbRange.min > cheapest.price
        ? `টিসিবি সরকারি রেফারেন্স দর ${taka(product.tcbRange.min)}–${taka(product.tcbRange.max)}, অর্থাৎ সরকারি রেফারেন্সের চেয়ে আজ ${taka(product.tcbRange.min - cheapest.price)} কম দামে পাওয়া যাচ্ছে ${cheapestName.bn}-এ।`
        : `টিসিবি সরকারি রেফারেন্স দর ${taka(product.tcbRange.min)}–${taka(product.tcbRange.max)}, অর্থাৎ অনলাইন স্টোরের চেয়ে ${taka(cheapest.price - product.tcbRange.min)} বেশি। কাঁচাবাজারে এখনও ${taka(localMin)}–${taka(localMax)} পাওয়া যাচ্ছে, যা সাধারণত রেফারেন্সের কাছাকাছি।`,
    answerBanglish: `TCB sarkari reference dar ${taka(product.tcbRange.min)}-${taka(product.tcbRange.max)}. Kachabazar-e ${taka(localMin)}-${taka(localMax)}.`,
  });

  /* --- 7. The "how much for the whole basket" question --- */
  entries.push({
    question: `ঢাকায় ${product.nameBn} কেনার সবচেয়ে ভালো উপায় কী?`,
    questionBanglish: `Dhaka-te ${banglishName(product)} kener sobcheye bhalo upay ki?`,
    answer: `কাঁচাপণ্য হলে এলাকার কাঁচাবাজারে কিনুন (${taka(localMin)}–${taka(localMax)}), প্যাকেটজাত হলে ${cheapestName.bn}-এ (${taka(cheapest.price)}) — অ্যাপের বাজার লিস্ট অপটিমাইজার মিশ্র পদ্ধতিতে সব মিলিয়ে সবচেয়ে কম খরচ দেখায়।`,
    answerBanglish: `Kachashobji hole kachabazar-e, packaged hole ${cheapestName.en}-e kinen. App-er optimizer mix kore sobcheye kom kharch dekhay.`,
  });

  return entries;
}

/**
 * The question set for an area's bazar page.
 *
 * Same shape as the product FAQ, but about the area's market rather than a
 * single product.
 */
export function buildAreaFaq(
  areaNameBn: string,
  areaNameEn: string,
  products: Product[],
): FaqEntry[] {
  if (products.length === 0) return [];

  const byCategory = new Map<string, Product[]>();
  for (const p of products) {
    const list = byCategory.get(p.category) ?? [];
    list.push(p);
    byCategory.set(p.category, list);
  }

  const cheapest = [...products].sort(
    (a, b) => getLowestOnlineOffer(a).price - getLowestOnlineOffer(b).price,
  )[0];
  const biggestDrop = [...products].sort(
    (a, b) => a.weeklyChangePercent - b.weeklyChangePercent,
  )[0];

  const localRange = (product: Product) => product.localPricesByArea[0];
  const avgLocal = Math.round(
    products.reduce((sum, p) => sum + ((localRange(p)?.min ?? 0) + (localRange(p)?.max ?? 0)) / 2, 0) /
      products.length,
  );

  const entries: FaqEntry[] = [];

  entries.push({
    question: `আজ ${areaNameBn} কাঁচাবাজারের দাম কত?`,
    questionBanglish: `Aaj ${areaNameEn} kachabajarer dam koto?`,
    answer: `${areaNameBn} এলাকায় আজ ${products.length}টি বাজারপণ্যের দাম ট্র্যাক করা হচ্ছে। গড় কাঁচাবাজার দাম প্রায় ${taka(avgLocal)}। ${areaNameBn}-এর সব পণ্যের দাম ও টিসিবি রেফারেন্স দর একসাথে দেখুন।`,
    answerBanglish: `${areaNameEn}-e ${products.length} ta product-er dam track korche. Goro kachabazar dam ${taka(avgLocal)}.`,
  });

  entries.push({
    question: `${areaNameBn}-এ সবচেয়ে সস্তা কোন পণ্য?`,
    questionBanglish: `${areaNameEn}-e sobcheye shosta kon product?`,
    answer: `এখন সবচেয়ে কম দামে পাওয়া যাচ্ছে ${cheapest.nameBn} — ${taka(getLowestOnlineOffer(cheapest).price)}।`,
    answerBanglish: `Ekhon sobcheye kom dam-e paoa jachhe ${cheapest.nameEn} — ${taka(getLowestOnlineOffer(cheapest).price)}.`,
  });

  entries.push({
    question: `গত ৭ দিনে ${areaNameBn}-এ কোন পণ্যের দাম সবচেয়ে বেশি কমেছে?`,
    questionBanglish: `Gat 7 dine ${areaNameEn}-e kon product-er dam sobcheye beshi komche?`,
    answer: biggestDrop.weeklyChangePercent < 0
      ? `${biggestDrop.nameBn} — ${Math.abs(biggestDrop.weeklyChangePercent).toFixed(1)}% কমেছে, এখন ${taka(getLowestOnlineOffer(biggestDrop).price)}।`
      : `গত ৭ দিনে ${areaNameBn}-এ কোনো পণ্যের উল্লেখযোগ্য পতন ছিল না।`,
    answerBanglish: biggestDrop.weeklyChangePercent < 0
      ? `${biggestDrop.nameEn} — ${Math.abs(biggestDrop.weeklyChangePercent).toFixed(1)}% komche.`
      : `Gat 7 dine kono product-er tolobondho patan chilo na.`,
  });

  entries.push({
    question: `${areaNameBn}-এ কাঁচাবাজার নাকি অনলাইন স্টোর সস্তা?`,
    questionBanglish: `${areaNameEn}-e kachabazar naki online store shosta?`,
    answer: `কাঁচাপণ্যের ক্ষেত্রে কাঁচাবাজার সাধারণত সস্তা — ডেলিভারি ফি ও প্যাকেজিং ছাড়াই সরাসরি কেনা যায়। প্যাকেটজাত পণ্যের ক্ষেত্রে অনলাইন স্টোরের দাম প্রায়ই কম, কারণ সরাসরি কারখানা থেকে আসে। অ্যাপের মিশ্র পরিকল্পনায় দুটোর যোগফলই সবচেয়ে সাশ্রয়ী।`,
    answerBanglish: `Kachashobji-r khatre kachabazar shosta. Packaged product-e online store shosta. App-er mixed plan-e duitoyogfoli shobcheye sashroyi.`,
  });

  entries.push({
    question: `${areaNameBn} এলাকার কাঁচাবাজারের দাম কি আপডেট হয়?`,
    questionBanglish: `${areaNameEn} elakar kachabajarer dam ki update hoy?`,
    answer: `হ্যাঁ। প্রতিদিন সকাল ও দুপুরে দাম স্ক্যান করা হয়, আর আপনি নিজে বাজারে গিয়ে দাম দেখে জমা দিলে সেটিও যোগ হয় — তাই সবচেয়ে ভরসাভরসার দাম দেখা যায়।`,
    answerBanglish: `Haan. Protidin shokal o dupure dam scan kora hoy, ar nijer bazare giye dam deye joma dile setiyo jog hoy.`,
  });

  return entries;
}
