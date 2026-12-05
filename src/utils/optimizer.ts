import { DHAKA_AREAS, PLATFORM_LIST, PLATFORMS } from '../data/markets';
import {
  CartItem,
  CartOptimizationResult,
  CrowdPriceReport,
  DhakaAreaId,
  Language,
  PlatformBasketBreakdown,
  PlatformPrice,
  Product,
} from '../types';
import { formatNumber, formatTaka } from './i18n';
import { SITE_HOST } from './seo';

export function getLowestOnlineOffer(product: Product): PlatformPrice {
  const inStock = product.platformPrices.filter((p) => p.stock !== 'out_of_stock');
  const pool = inStock.length > 0 ? inStock : product.platformPrices;
  return [...pool].sort((a, b) => a.price - b.price)[0];
}

export function getHighestOnlineOffer(product: Product): PlatformPrice {
  return [...product.platformPrices].sort((a, b) => b.price - a.price)[0];
}

export function getOnlineAverage(product: Product): number {
  const sum = product.platformPrices.reduce((acc, p) => acc + p.price, 0);
  return Math.round(sum / product.platformPrices.length);
}

export function getPerUnitPrice(price: number, product: Product): number {
  return Math.round(price / product.perUnitDivisor);
}

export interface ResolvedLocalRange {
  min: number;
  max: number;
  avg: number;
  bazarLabelBn: string;
  bazarLabelEn: string;
  reportCount: number;
}

export function getLocalBazarRange(
  product: Product,
  areaId: DhakaAreaId,
  crowdReports: CrowdPriceReport[],
): ResolvedLocalRange {
  const relevantReports = crowdReports.filter(
    (r) => r.productId === product.id && (areaId === 'all-dhaka' || r.areaId === areaId),
  );

  let min: number;
  let max: number;
  let bazarLabelBn: string;
  let bazarLabelEn: string;
  /**
   * The mean of the areas' own midpoints, kept separate from the pooled
   * min/max below. The pooled extremes describe the spread of every bazar in
   * the city; the average describes the typical bazar. Averaging the
   * extremes would overstate the typical price, because the cheapest and the
   * dearest bazar are pulled in from opposite ends of the range.
   */
  let areaAvg: number;

  if (areaId === 'all-dhaka') {
    const mins = product.localPricesByArea.map((a) => a.min);
    const maxs = product.localPricesByArea.map((a) => a.max);
    min = Math.min(...mins);
    max = Math.max(...maxs);
    bazarLabelBn = 'ঢাকা কাঁচাবাজার';
    bazarLabelEn = 'Dhaka Kacha Bazar';

    const areaMids = product.localPricesByArea.map((a) => (a.min + a.max) / 2);
    areaAvg =
      areaMids.length > 0
        ? areaMids.reduce((acc, m) => acc + m, 0) / areaMids.length
        : (min + max) / 2;
  } else {
    const found =
      product.localPricesByArea.find((a) => a.areaId === areaId) ??
      product.localPricesByArea[0];
    min = found.min;
    max = found.max;
    bazarLabelBn = found.bazarNameBn;
    bazarLabelEn = found.bazarNameEn;
    areaAvg = (min + max) / 2;
  }

  if (relevantReports.length > 0) {
    const reportPrices = relevantReports.map((r) => r.price);
    min = Math.min(min, ...reportPrices);
    max = Math.max(max, ...reportPrices);
    bazarLabelBn = relevantReports[0].bazarNameBn;
    bazarLabelEn = relevantReports[0].bazarNameEn;
    // A crowd report is a live observation of the typical price, so it pulls
    // the average along with the extremes.
    areaAvg =
      (areaAvg * product.localPricesByArea.length + reportPrices.reduce((a, b) => a + b, 0)) /
      (product.localPricesByArea.length + reportPrices.length);
  }

  return {
    min,
    max,
    avg: Math.round(areaAvg),
    bazarLabelBn,
    bazarLabelEn,
    reportCount: relevantReports.length,
  };
}

/**
 * Matches Bangla, English, and Banglish search queries cleanly
 */
export function matchesProductQuery(product: Product, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;

  const haystack = [
    product.nameBn,
    product.nameEn,
    product.brandBn,
    product.brandEn,
    product.packLabelBn,
    product.packLabelEn,
    ...product.searchKeywords,
  ]
    .join(' ')
    .toLowerCase();

  const tokens = query.split(/\s+/).filter(Boolean);
  return tokens.every((token) => haystack.includes(token));
}

export function optimizeBazarCart(
  cart: CartItem[],
  products: Product[],
  areaId: DhakaAreaId,
  crowdReports: CrowdPriceReport[],
): CartOptimizationResult {
  const validItems = cart
    .map((item) => ({
      item,
      product: products.find((p) => p.id === item.productId),
    }))
    .filter((entry): entry is { item: CartItem; product: Product } => Boolean(entry.product && entry.item.quantity > 0));

  if (validItems.length === 0) {
    return {
      platformsSorted: [],
      bestSinglePlatform: null,
      mostExpensivePlatform: null,
      savingsVsMostExpensive: 0,
      splitCart: null,
    };
  }

  const breakdowns: PlatformBasketBreakdown[] = PLATFORM_LIST.map((platform) => {
    let subtotal = 0;
    let outOfStockCount = 0;
    const itemBreakdown = validItems.map(({ item, product }) => {
      const offer =
        product.platformPrices.find((p) => p.platformId === platform.id) ??
        product.platformPrices[0];
      if (offer.stock === 'out_of_stock') {
        outOfStockCount += 1;
      }
      const lineTotal = offer.price * item.quantity;
      subtotal += lineTotal;
      return {
        productId: product.id,
        nameBn: product.nameBn,
        nameEn: product.nameEn,
        quantity: item.quantity,
        unitPrice: offer.price,
        lineTotal,
      };
    });

    const freeDeliveryUnlocked = subtotal >= platform.freeDeliveryThreshold;
    const deliveryFee = freeDeliveryUnlocked ? 0 : platform.deliveryFee;
    const amountToFreeDelivery = Math.max(0, platform.freeDeliveryThreshold - subtotal);

    return {
      platform,
      subtotal,
      deliveryFee,
      total: subtotal + deliveryFee,
      freeDeliveryUnlocked,
      amountToFreeDelivery,
      outOfStockCount,
      itemBreakdown,
    };
  });

  const platformsSorted = [...breakdowns].sort((a, b) => a.total - b.total);
  const bestSinglePlatform = platformsSorted[0];
  const mostExpensivePlatform = platformsSorted[platformsSorted.length - 1];
  const savingsVsMostExpensive = mostExpensivePlatform.total - bestSinglePlatform.total;

  // Split-Cart Max Savings: Fresh produce from Local Kacha Bazar + Packaged items from cheapest online store
  const freshItems = validItems.filter(({ product }) => product.isFreshProduce);
  const packagedItems = validItems.filter(({ product }) => !product.isFreshProduce);

  let splitCart: CartOptimizationResult['splitCart'] = null;
  if (freshItems.length > 0) {
    const localBazarSubtotal = freshItems.reduce((sum, { item, product }) => {
      const range = getLocalBazarRange(product, areaId, crowdReports);
      return sum + range.avg * item.quantity;
    }, 0);

    let onlinePackagedPlatform = PLATFORMS.chaldal;
    let onlinePackagedSubtotal = 0;
    let onlinePackagedDeliveryFee = 0;

    if (packagedItems.length > 0) {
      const packagedBreakdowns = PLATFORM_LIST.map((platform) => {
        const sub = packagedItems.reduce((sum, { item, product }) => {
          const offer =
            product.platformPrices.find((p) => p.platformId === platform.id) ??
            product.platformPrices[0];
          return sum + offer.price * item.quantity;
        }, 0);
        const fee = sub >= platform.freeDeliveryThreshold ? 0 : platform.deliveryFee;
        return { platform, sub, fee, total: sub + fee };
      }).sort((a, b) => a.total - b.total);

      onlinePackagedPlatform = packagedBreakdowns[0].platform;
      onlinePackagedSubtotal = packagedBreakdowns[0].sub;
      onlinePackagedDeliveryFee = packagedBreakdowns[0].fee;
    }

    const combinedTotal =
      localBazarSubtotal + onlinePackagedSubtotal + onlinePackagedDeliveryFee;

    splitCart = {
      freshItemsCount: freshItems.length,
      packagedItemsCount: packagedItems.length,
      localBazarSubtotal,
      onlinePackagedPlatform,
      onlinePackagedSubtotal,
      onlinePackagedDeliveryFee,
      combinedTotal,
      extraSavingsVsBestSingleOnline: Math.max(0, bestSinglePlatform.total - combinedTotal),
      savingsVsMostExpensiveOnline: Math.max(0, mostExpensivePlatform.total - combinedTotal),
    };
  }

  return {
    platformsSorted,
    bestSinglePlatform,
    mostExpensivePlatform,
    savingsVsMostExpensive,
    splitCart,
  };
}

/**
 * The WhatsApp-ready bazar list.
 *
 * The list is a checklist a shopper can actually take to the bazar: what to
 * buy, how much, and what the basket should cost. It ends with the call to
 * action, because a shared list that sends people back to the app is the
 * whole point — the list is the advertisement.
 */
export function formatWhatsAppShareList(
  cart: CartItem[],
  products: Product[],
  optimization: CartOptimizationResult,
  areaId: DhakaAreaId,
  lang: Language,
): string {
  const area = DHAKA_AREAS.find((a) => a.id === areaId) ?? DHAKA_AREAS[0];
  const best = optimization.bestSinglePlatform;
  const lines: string[] = [];

  // The per-line price depends on which store the list assumes the shopper
  // buys from, so that the line totals add up to the basket total shown at
  // the bottom.
  const priceFor = (product: Product): number => {
    const offer = best
      ? product.platformPrices.find((p) => p.platformId === best.platform.id)
      : getLowestOnlineOffer(product);
    return offer?.price ?? 0;
  };

  if (lang === 'bn') {
    lines.push(`*আমার বাজার লিস্ট — ${area.nameBn}*`);
    lines.push('────────────────────');
    cart.forEach((item, index) => {
      const product = products.find((p) => p.id === item.productId);
      if (!product) return;
      const price = priceFor(product) * item.quantity;
      lines.push(
        `${formatNumber(index + 1, 'bn')}. ${product.nameBn} × ${formatNumber(item.quantity, 'bn')} — ${formatTaka(price, 'bn')}`,
      );
    });

    lines.push('────────────────────');
    if (best) {
      lines.push(`সেরা অনলাইন স্টোর: *${best.platform.nameBn}*`);
      lines.push(`সাবটোটাল: ${formatTaka(best.subtotal, 'bn')}`);
      lines.push(
        `ডেলিভারি ফি: ${best.deliveryFee === 0 ? 'ফ্রি' : formatTaka(best.deliveryFee, 'bn')}`,
      );
      lines.push(`মোট খরচ: *${formatTaka(best.total, 'bn')}*`);
      if (optimization.savingsVsMostExpensive > 0) {
        lines.push(
          `সবচেয়ে দামি স্টোরের চেয়ে সাশ্রয়: *${formatTaka(optimization.savingsVsMostExpensive, 'bn')}*`,
        );
      }
    }
    if (optimization.splitCart && optimization.splitCart.extraSavingsVsBestSingleOnline > 0) {
      lines.push(
        `হাইব্রিড স্মার্ট প্ল্যান: কাঁচাবাজার + ${optimization.splitCart.onlinePackagedPlatform.nameBn} মিলে আরও *${formatTaka(optimization.splitCart.extraSavingsVsBestSingleOnline, 'bn')}* সাশ্রয় (মোট ${formatTaka(optimization.splitCart.combinedTotal, 'bn')})`,
      );
    }
  } else {
    lines.push(`*My Bazar List — ${area.nameEn}*`);
    lines.push('────────────────────');
    cart.forEach((item, index) => {
      const product = products.find((p) => p.id === item.productId);
      if (!product) return;
      const price = priceFor(product) * item.quantity;
      lines.push(
        `${index + 1}. ${product.nameEn} x${item.quantity} — ${formatTaka(price, 'en')}`,
      );
    });

    lines.push('────────────────────');
    if (best) {
      lines.push(`Cheapest Online Store: *${best.platform.nameEn}*`);
      lines.push(`Subtotal: ${formatTaka(best.subtotal, 'en')}`);
      lines.push(
        `Delivery Fee: ${best.deliveryFee === 0 ? 'Free' : formatTaka(best.deliveryFee, 'en')}`,
      );
      lines.push(`Total: *${formatTaka(best.total, 'en')}*`);
      if (optimization.savingsVsMostExpensive > 0) {
        lines.push(
          `You Save: *${formatTaka(optimization.savingsVsMostExpensive, 'en')}* vs the priciest store`,
        );
      }
    }
    if (optimization.splitCart && optimization.splitCart.extraSavingsVsBestSingleOnline > 0) {
      lines.push(
        `Hybrid Smart Plan: Local Bazar + ${optimization.splitCart.onlinePackagedPlatform.nameEn} saves an extra *${formatTaka(optimization.splitCart.extraSavingsVsBestSingleOnline, 'en')}* (Total ${formatTaka(optimization.splitCart.combinedTotal, 'en')})`,
      );
    }
  }

  lines.push('────────────────────');
  lines.push(
    lang === 'bn'
      ? `লাইভ বাজারদর ও নিজের লিস্ট বানান: ${SITE_HOST}`
      : `Live bazar prices and build your own list: ${SITE_HOST}`,
  );

  return lines.join('\n');
}

/**
 * The `wa.me` deep link for the shared list.
 *
 * `wa.me` is used rather than `api.whatsapp.com/send` because it works from
 * a plain link without the Web Share API, so the button behaves the same on
 * desktop as on a phone.
 */
export function buildWhatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildRuleBasedSavingsTip(
  products: Product[],
  optimization: CartOptimizationResult,
  areaId: DhakaAreaId,
  lang: Language,
): string {
  const area = DHAKA_AREAS.find((a) => a.id === areaId) ?? DHAKA_AREAS[0];
  const biggestDrop = [...products].sort(
    (a, b) => a.weeklyChangePercent - b.weeklyChangePercent,
  )[0];
  const biggestHike = [...products].sort(
    (a, b) => b.weeklyChangePercent - a.weeklyChangePercent,
  )[0];

  if (optimization.splitCart && optimization.splitCart.extraSavingsVsBestSingleOnline >= 30) {
    return lang === 'bn'
      ? `${area.nameBn} এলাকায় আজ আপনার লিস্টের কাঁচাপণ্য স্থানীয় কাঁচাবাজার থেকে এবং প্যাকেটজাত পণ্য ${optimization.splitCart.onlinePackagedPlatform.nameBn}-এ অর্ডার করলে সর্বোচ্চ ${formatTaka(optimization.splitCart.savingsVsMostExpensiveOnline, 'bn')} পর্যন্ত সাশ্রয় হবে। এ সপ্তাহে ${biggestDrop.nameBn}-এর দাম সবচেয়ে বেশি কমেছে।`
      : `In ${area.nameEn}, splitting your current list between Local Kacha Bazar (fresh produce) and ${optimization.splitCart.onlinePackagedPlatform.nameEn} (packaged staples) saves up to ${formatTaka(optimization.splitCart.savingsVsMostExpensiveOnline, 'en')}. ${biggestDrop.nameEn} saw the sharpest price drop this week.`;
  }

  return lang === 'bn'
    ? `আজকের বাজার বিশ্লেষণ (${area.nameBn}): এ সপ্তাহে ${biggestDrop.nameBn}-এর দাম ${formatNumber(Math.abs(biggestDrop.weeklyChangePercent), 'bn')}% কমেছে, তবে ${biggestHike.nameBn}-এর দাম ${formatNumber(biggestHike.weeklyChangePercent, 'bn')}% বেড়েছে। চাল ও সয়াবিন তেল ১৫০০+ টাকার অর্ডারে নিলে ফ্রি ডেলিভারি পাওয়া যাবে।`
    : `Today's ${area.nameEn} Market Insight: ${biggestDrop.nameEn} dropped ${Math.abs(biggestDrop.weeklyChangePercent).toFixed(1)}% this week, while ${biggestHike.nameEn} rose ${biggestHike.weeklyChangePercent.toFixed(1)}%. Bundling staples like Rice & 5L Oil above ৳1,500 unlocks free delivery across all 5 platforms.`;
}
