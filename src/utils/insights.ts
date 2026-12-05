import {
  CartItem,
  DiscountBadge,
  InflationSummary,
  Language,
  Product,
} from '../types';
import { getLowestOnlineOffer } from './optimizer';

/**
 * The household's own inflation rate: what the same basket cost today versus
 * a month ago.
 *
 * A shopper can already see that a single item went up. What they cannot see
 * is what their *whole* basket costs more, because no single line moved by
 * much. This adds up the same basket across two points in the price history
 * and reports the difference.
 */

/**
 * The price a product had at the oldest point of its history.
 *
 * The history runs oldest-first. Seeded points are dated "Nov 05" while
 * points the sync wrote carry an ISO date key, so the oldest entry is simply
 * the first one in the array.
 */
function getOldestHistoryPrice(product: Product): number | null {
  const first = product.history30d?.[0];
  if (!first) return null;
  const price = first.onlineAvg;
  return Number.isFinite(price) && price > 0 ? price : null;
}

/** The price a product carries today — its best online offer. */
function getCurrentPrice(product: Product): number {
  return getLowestOnlineOffer(product).price;
}

/**
 * Compare the cart's cost today with its cost a month ago.
 *
 * Lines whose product has no usable history are skipped rather than counted
 * as free, so the comparison never flatters itself by dropping expensive
 * items — the skip count is reported alongside the result.
 */
export function calculateBasketInflation(
  cart: CartItem[],
  products: Product[],
): InflationSummary {
  let currentTotal = 0;
  let previousTotal = 0;
  let comparedItems = 0;
  let missingHistoryItems = 0;

  for (const item of cart) {
    if (item.quantity <= 0) continue;
    const product = products.find((p) => p.id === item.productId);
    if (!product) continue;

    const oldPrice = getOldestHistoryPrice(product);
    if (oldPrice === null) {
      missingHistoryItems += 1;
      continue;
    }

    currentTotal += getCurrentPrice(product) * item.quantity;
    previousTotal += oldPrice * item.quantity;
    comparedItems += 1;
  }

  if (comparedItems === 0 || previousTotal <= 0) {
    return {
      currentTotal: currentTotal,
      previousTotal: previousTotal,
      difference: 0,
      percent: 0,
      isCheaper: false,
      comparedItems,
      missingHistoryItems,
    };
  }

  const difference = currentTotal - previousTotal;
  const percent = (difference / previousTotal) * 100;

  return {
    currentTotal: Math.round(currentTotal),
    previousTotal: Math.round(previousTotal),
    difference: Math.round(difference),
    percent: Math.round(percent * 10) / 10,
    isCheaper: difference < 0,
    comparedItems,
    missingHistoryItems,
  };
}

/**
 * Detect a discount that is not really a discount.
 *
 * Two shapes of fake discount are common in Dhaka retail:
 *
 *   1. A genuine price cut — the current price sits meaningfully below the
 *      30-day average. This is a real deal and gets the green badge.
 *
 *   2. An inflated "was" price — the store strikes through an MRP that sits
 *      *above* the 30-day average, while the current price is not actually
 *      below it. The shopper saves nothing; the shelf label simply moved.
 */
export function detectFakeDiscount(
  product: Product,
  claimedMrp: number | null,
): DiscountBadge | null {
  const history = product.history30d ?? [];
  if (history.length === 0) return null;

  const prices = history.map((point) => point.onlineAvg).filter((p) => p > 0);
  if (prices.length === 0) return null;

  const referenceAverage =
    prices.reduce((acc, p) => acc + p, 0) / prices.length;
  const currentPrice = getCurrentPrice(product);

  const percentBelowReference =
    ((referenceAverage - currentPrice) / referenceAverage) * 100;

  const hasRealDiscount = percentBelowReference >= 3;

  if (hasRealDiscount) {
    const magnitude = Math.round(percentBelowReference);
    return {
      level: 'real',
      claimedMrp,
      referenceAverage: Math.round(referenceAverage),
      percentBelowReference: Math.round(percentBelowReference * 10) / 10,
      mrpInflationPercent: 0,
      labelBn: 'আসল ডিল',
      labelEn: 'Real Deal',
      tooltipBn:
        `বর্তমান দাম ৩০ দিনের গড়ের চেয়ে ${magnitude}% কম — এটি সত্যিকারের ছাড়।`,
      tooltipEn:
        `Current price is ${magnitude}% below the 30-day average — a genuine discount.`,
    };
  }

  // No real discount. If the store still claims a crossed-out MRP that sits
  // above the 30-day average, the "discount" is a marketing label on an
  // inflated reference price.
  if (claimedMrp && claimedMrp > 0) {
    const mrpInflationPercent =
      ((claimedMrp - referenceAverage) / referenceAverage) * 100;

    if (mrpInflationPercent >= 3) {
      const inflation = Math.round(mrpInflationPercent);
      return {
        level: 'fake',
        claimedMrp,
        referenceAverage: Math.round(referenceAverage),
        percentBelowReference: Math.round(percentBelowReference * 10) / 10,
        mrpInflationPercent: Math.round(mrpInflationPercent * 10) / 10,
        labelBn: 'ভুয়া ছাড় সতর্কতা',
        labelEn: 'Fake Discount Warning',
        tooltipBn:
          `দোকান ${Math.round(claimedMrp)} টাকার "আগের দাম" দেখাচ্ছে, কিন্তু সেটা ৩০ দিনের গড়ের চেয়ে ${inflation}% বেশি। বর্তমান দাম সত্যিই কম নয় — ছাড়টা শুধুই লেবেলে।`,
        tooltipEn:
          `The shop shows a struck-through price of ${Math.round(claimedMrp)}, ${inflation}% above the 30-day average. The current price is not genuinely lower — the discount exists only on the label.`,
      };
    }
  }

  return null;
}

/** The headline for the inflation card, in the shopper's language. */
export function formatInflationHeadline(
  summary: InflationSummary,
  lang: Language,
): string {
  const abs = Math.abs(summary.difference);
  const amount =
    lang === 'bn'
      ? `৳${abs.toLocaleString('en-IN').replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)])}`
      : `৳${abs.toLocaleString('en-IN')}`;
  const percent = Math.abs(summary.percent).toFixed(1);

  if (lang === 'bn') {
    return summary.isCheaper
      ? `গত মাসের তুলনায় আপনার বাজার খরচ ${amount} কমেছে (-${percent}%)`
      : `গত মাসের তুলনায় আপনার বাজার খরচ ${amount} বেড়েছে (+${percent}%)`;
  }

  return summary.isCheaper
    ? `Your bazar costs ${amount} less than last month (-${percent}%)`
    : `Your bazar costs ${amount} more than last month (+${percent}%)`;
}
