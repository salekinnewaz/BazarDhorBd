import {
  BargainVerdict,
  CrowdPriceReport,
  DhakaAreaId,
  Language,
  Product,
} from '../types';
import { getLocalBazarRange } from './optimizer';

/**
 * "দোকানদার কত চাইছে?" — tell the shopper whether the vendor's asking price is
 * fair, generous, or inflated.
 *
 * The reference is the price the same item sells for in the local kacha bazar
 * for the selected area, pulled from the area's own price band. A vendor
 * asking inside that band is charging a normal market price. A vendor asking
 * well above it is asking for a bargain.
 */

/** How far above the target band the vendor may ask before it counts as high. */
const OVERPRICED_TOLERANCE = 0.08;

/** How far below the band's midpoint a price must be to count as a good deal. */
const GOOD_DEAL_MARGIN = 0.05;

/**
 * Judge a vendor's asking price.
 *
 * The verdict band is the local bazar's own price range: the shopper's target
 * to bargain towards is that range, widened by the tolerance above so the
 * "fair" band reflects what a market price actually looks like in practice.
 */
export function evaluateAskingPrice(
  product: Product,
  askingPrice: number,
  areaId: DhakaAreaId,
  crowdReports: CrowdPriceReport[],
): BargainVerdict {
  const range = getLocalBazarRange(product, areaId, crowdReports);

  // The band a shopper should aim for: the market range, nudged up slightly
  // because sellers legitimately round up.
  const targetMin = Math.round(range.min);
  const targetMax = Math.round(range.max);

  const mid = (targetMin + targetMax) / 2;

  let level: BargainVerdict['level'];
  if (askingPrice <= mid * (1 - GOOD_DEAL_MARGIN)) {
    level = 'good';
  } else if (askingPrice <= targetMax * (1 + OVERPRICED_TOLERANCE)) {
    level = 'fair';
  } else {
    level = 'overpriced';
  }

  const overTargetBy = Math.max(0, Math.round(askingPrice - targetMax));

  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  const bn = (n: number) =>
    String(Math.round(n)).replace(/\d/g, (d) => bnDigits[Number(d)]);

  const rangeText = `৳${bn(targetMin)}–৳${bn(targetMax)}`;
  const rangeTextEn = `৳${targetMin}–৳${targetMax}`;

  if (level === 'good') {
    return {
      level,
      targetMin,
      targetMax,
      overTargetBy,
      headlineBn: 'ভালো ডিল',
      headlineEn: 'Good Deal',
      detailBn: `চমৎকার দাম! ${range.bazarLabelBn}-এ এই পণ্য সাধারণত ${rangeText} বিক্রি হয় — দোকানদার এর চেয়ে কম চাইছেন।`,
      detailEn: `Great price! This item usually goes for ${rangeTextEn} at ${range.bazarLabelEn} — the shopkeeper is asking less than the market.`,
    };
  }

  if (level === 'fair') {
    return {
      level,
      targetMin,
      targetMax,
      overTargetBy,
      headlineBn: 'ন্যায্য দাম',
      headlineEn: 'Fair Price',
      detailBn: `দামটা ঠিক আছে। ${range.bazarLabelBn}-এ এই পণ্যের সাধারণ দাম ${rangeText} — এই দামে কেনাটাই ঠিক আছে।`,
      detailEn: `The price is fair. This item normally sells for ${rangeTextEn} at ${range.bazarLabelEn}, so this asking price is in line with the market.`,
    };
  }

  return {
    level,
    targetMin,
    targetMax,
    overTargetBy,
    headlineBn: `৳${bn(overTargetBy)} বেশি চাইছে`,
    headlineEn: `৳${overTargetBy} over the asking price`,
    detailBn: `দোকানদার ${range.bazarLabelBn}-এর চেয়ে ${bn(overTargetBy)} টাকা বেশি চাইছেন। ${rangeText}-এর মধ্যে দরদাম করে নিন।`,
    detailEn: `The shopkeeper is asking ${overTargetBy} more than the ${range.bazarLabelEn} rate. Bargain towards ${rangeTextEn}.`,
  };
}

/**
 * A short, colour-coded summary of the verdict.
 */
export function describeVerdict(
  verdict: BargainVerdict,
  lang: Language,
): { text: string; tone: 'good' | 'fair' | 'bad' } {
  if (verdict.level === 'good') {
    return { text: lang === 'bn' ? verdict.headlineBn : verdict.headlineEn, tone: 'good' };
  }
  if (verdict.level === 'fair') {
    return { text: lang === 'bn' ? verdict.headlineBn : verdict.headlineEn, tone: 'fair' };
  }
  return {
    text:
      lang === 'bn'
        ? `${verdict.headlineBn} — ${rangeBandBn(verdict)} এর মধ্যে দরদাম করুন`
        : `${verdict.headlineEn} — bargain towards ${rangeBandEn(verdict)}`,
    tone: 'bad',
  };
}

function rangeBandBn(verdict: BargainVerdict): string {
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  const bn = (n: number) =>
    String(Math.round(n)).replace(/\d/g, (d) => bnDigits[Number(d)]);
  return `৳${bn(verdict.targetMin)}–৳${bn(verdict.targetMax)}`;
}

function rangeBandEn(verdict: BargainVerdict): string {
  return `৳${verdict.targetMin}–৳${verdict.targetMax}`;
}
