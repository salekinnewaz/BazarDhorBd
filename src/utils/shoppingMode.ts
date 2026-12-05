import {
  CartItem,
  DhakaAreaId,
  Language,
  Product,
  ShoppingLine,
  ShoppingSession,
} from '../types';
import { getLocalBazarRange } from './optimizer';

/**
 * Shopping Mode: the shopper walks the bazar with the app open and records
 * what they actually paid.
 *
 * The estimated price on the list is a prediction from online stores; the
 * number typed into the bazar is a fact. This module keeps the two side by
 * side and reports the gap.
 */

/** An empty session — nothing bought, nothing recorded yet. */
export function createShoppingSession(): ShoppingSession {
  return {
    lines: [],
    checkedProductIds: [],
    recordedPrices: {},
    shareWithCommunity: true,
  };
}

/**
 * Rebuild the session's lines from the cart.
 *
 * The cart is the source of truth for what is on the list; the session only
 * carries the annotations (which lines are ticked off and what was paid).
 * Lines the shopper has already priced keep their recorded price when the
 * cart changes, so an accidental quantity tweak does not erase a real
 * observation.
 */
export function syncSessionWithCart(
  session: ShoppingSession,
  cart: CartItem[],
  products: Product[],
  areaId: DhakaAreaId,
): ShoppingSession {
  const lines: ShoppingLine[] = [];

  for (const item of cart) {
    if (item.quantity <= 0) continue;
    const product = products.find((p) => p.id === item.productId);
    if (!product) continue;

    const estimatedPrice = estimateLinePrice(product, item.quantity, areaId);

    const recorded = session.recordedPrices[item.productId] ?? null;
    lines.push({
      productId: item.productId,
      quantity: item.quantity,
      estimatedPrice,
      // Keep a recorded price only while the quantity it was recorded for has
      // not changed — otherwise the price no longer describes the line.
      entry: recorded && recorded.quantity === item.quantity ? recorded : null,
    });
  }

  return {
    lines,
    checkedProductIds: session.checkedProductIds.filter((id) =>
      lines.some((l) => l.productId === id),
    ),
    recordedPrices: session.recordedPrices,
    shareWithCommunity: session.shareWithCommunity,
  };
}

/**
 * What a line is expected to cost.
 *
 * Fresh produce is priced at the local kacha bazar rate for the selected
 * area, because that is where the shopper will actually buy it. Packaged
 * goods are priced at the cheapest online offer.
 */
export function estimateLinePrice(
  product: Product,
  quantity: number,
  areaId: DhakaAreaId,
): number {
  if (product.isFreshProduce) {
    const range = getLocalBazarRange(product, areaId, []);
    return Math.round(range.avg * quantity);
  }

  const inStock = product.platformPrices.filter((p) => p.stock !== 'out_of_stock');
  const pool = inStock.length > 0 ? inStock : product.platformPrices;
  const cheapest = [...pool].sort((a, b) => a.price - b.price)[0];
  return Math.round((cheapest?.price ?? 0) * quantity);
}

/** The running totals for the shopping trip. */
export interface ShoppingTotals {
  /** The sum of the estimated prices of every ticked-off line. */
  estimatedTotal: number;
  /** The sum of what the shopper actually paid for ticked-off lines. */
  actualTotal: number;
  /** actualTotal - estimatedTotal. Negative means they paid less. */
  difference: number;
  /** The percentage difference against the estimate. */
  percent: number;
  /** How many lines are ticked off. */
  checkedCount: number;
  /** How many ticked-off lines have a recorded price. */
  pricedCount: number;
}

/** Add up the shopping trip. */
export function calculateShoppingTotals(
  session: ShoppingSession,
): ShoppingTotals {
  let estimatedTotal = 0;
  let actualTotal = 0;
  let checkedCount = 0;
  let pricedCount = 0;

  for (const line of session.lines) {
    if (!session.checkedProductIds.includes(line.productId)) continue;
    checkedCount += 1;
    estimatedTotal += line.estimatedPrice;
    if (line.entry) {
      actualTotal += line.entry.paidPrice;
      pricedCount += 1;
    }
  }

  const difference = actualTotal - estimatedTotal;
  const percent =
    estimatedTotal > 0 ? (difference / estimatedTotal) * 100 : 0;

  return {
    estimatedTotal,
    actualTotal,
    difference,
    percent: Math.round(percent * 10) / 10,
    checkedCount,
    pricedCount,
  };
}

/**
 * The headline for the shopping-mode summary.
 *
 * The wording follows the direction of the gap: "you saved" when the actual
 * spend came in under the estimate, "you paid more" when it did not.
 */
export function formatShoppingTotals(
  totals: ShoppingTotals,
  lang: Language,
): string {
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  const bn = (n: number) =>
    String(Math.round(n)).replace(/\d/g, (d) => bnDigits[Number(d)] ?? d);
  const amount = lang === 'bn' ? `৳${bn(Math.abs(totals.difference))}` : `৳${Math.abs(totals.difference)}`;

  if (lang === 'bn') {
    if (totals.difference < 0) {
      return `আপনি আনুমানের চেয়ে ${amount} কম খরচ করেছেন`;
    }
    if (totals.difference > 0) {
      return `আপনি আনুমানের চেয়ে ${amount} বেশি খরচ করেছেন`;
    }
    return 'আনুমানের সমান খরচ হয়েছে';
  }

  if (totals.difference < 0) return `You spent ${amount} less than estimated`;
  if (totals.difference > 0) return `You spent ${amount} more than estimated`;
  return 'You spent exactly as estimated';
}
