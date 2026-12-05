import {
  CartItem,
  DhakaAreaId,
  Language,
  PresetPack,
  PresetPackId,
  Product,
  UnitSwapTip,
} from '../types';
import { getLocalBazarRange, getLowestOnlineOffer } from './optimizer';

/**
 * Ready-made baskets, scaled to the size of the household.
 *
 * A "family pack" written for four people is wrong for a household of six,
 * so the packs are authored for a base household and the member slider
 * scales them proportionally. Quantities round to whole units — nobody buys
 * 1.4 kg of rice.
 */

/** How many people a pack is authored for. */
export const PRESET_PACKS: PresetPack[] = [
  {
    id: 'bachelor',
    nameBn: 'ব্যাচেলর মেস প্যাক',
    nameEn: 'Bachelor Mess Pack',
    descriptionBn: '১ জনের জন্য সপ্তাহের মৌলিক বাজার',
    descriptionEn: 'One person’s weekly essentials',
    baseMembers: 1,
    items: [
      { productId: 'miniket-rice-5kg', quantity: 1 },
      { productId: 'soybean-oil-1l', quantity: 1 },
      { productId: 'brown-eggs-12pcs', quantity: 1 },
      { productId: 'deshi-onion-1kg', quantity: 2 },
      { productId: 'potato-diamond-1kg', quantity: 2 },
      { productId: 'deshi-moshur-dal-1kg', quantity: 1 },
    ],
  },
  {
    id: 'family',
    nameBn: 'ফ্যামিলি মাসিক প্যাক',
    nameEn: 'Family Monthly Pack',
    descriptionBn: '৪ জনের পরিবারের জন্য মাসিক বাজার',
    descriptionEn: 'A month of groceries for a family of four',
    baseMembers: 4,
    items: [
      { productId: 'miniket-rice-5kg', quantity: 4 },
      { productId: 'soybean-oil-5l', quantity: 1 },
      { productId: 'deshi-moshur-dal-1kg', quantity: 2 },
      { productId: 'brown-eggs-12pcs', quantity: 4 },
      { productId: 'broiler-chicken-1kg', quantity: 3 },
      { productId: 'deshi-onion-1kg', quantity: 4 },
      { productId: 'potato-diamond-1kg', quantity: 4 },
      { productId: 'refined-sugar-1kg', quantity: 1 },
    ],
  },
  {
    id: 'emergency',
    nameBn: 'জরুরি বেসিক',
    nameEn: 'Emergency Basics',
    descriptionBn: 'একদিনের জন্য দ্রুত জরুরি কেনাকাটা',
    descriptionEn: 'A one-day emergency top-up',
    baseMembers: 1,
    items: [
      { productId: 'miniket-rice-5kg', quantity: 1 },
      { productId: 'brown-eggs-12pcs', quantity: 1 },
      { productId: 'deshi-onion-1kg', quantity: 1 },
      { productId: 'soybean-oil-1l', quantity: 1 },
    ],
  },
];

/** The smallest and largest household the slider allows. */
export const MIN_MEMBERS = 1;
export const MAX_MEMBERS = 8;

/**
 * Scale a pack to the given household size.
 *
 * Quantities are scaled by the ratio of members and then rounded to the
 * nearest whole unit. A pack quantity of zero is dropped entirely.
 */
export function scalePresetPack(
  pack: PresetPack,
  members: number,
): CartItem[] {
  const ratio = members / pack.baseMembers;

  return pack.items
    .map((item) => ({
      productId: item.productId,
      quantity: Math.max(0, Math.round(item.quantity * ratio)),
    }))
    .filter((item) => item.quantity > 0);
}

/** Find a preset pack by its id. */
export function getPresetPack(id: PresetPackId): PresetPack {
  return PRESET_PACKS.find((p) => p.id === id) ?? PRESET_PACKS[1];
}

/**
 * Find a better-value pack of the same product.
 *
 * Two products are variants of one another when they share a unit basis
 * ("kg", "L", "pc") and sit in the same category. The catalogue carries, for
 * example, a 5 L and a 1 L bottle of the same soybean oil; buying the
 * smaller one can work out cheaper per litre if the price gap is narrow
 * enough.
 *
 * The tip is only worth showing when the alternative is genuinely cheaper per
 * unit — by at least 2% — otherwise it is noise on every card.
 */
export function findUnitSwapTip(
  product: Product,
  products: Product[],
): UnitSwapTip | null {
  const sourcePerUnit = getLowestOnlineOffer(product).price / product.perUnitDivisor;
  if (!Number.isFinite(sourcePerUnit) || sourcePerUnit <= 0) return null;

  let best: UnitSwapTip | null = null;

  for (const candidate of products) {
    if (candidate.id === product.id) continue;
    // Same commodity family: same unit basis, same category.
    if (candidate.unitBaseEn !== product.unitBaseEn) continue;
    if (candidate.category !== product.category) continue;

    const candidatePerUnit =
      getLowestOnlineOffer(candidate).price / candidate.perUnitDivisor;
    if (!Number.isFinite(candidatePerUnit) || candidatePerUnit <= 0) continue;

    const savingPerUnit = sourcePerUnit - candidatePerUnit;
    if (savingPerUnit <= 0) continue;

    // At least a 2% better rate, so the tip is worth the shopper's attention.
    if (savingPerUnit / sourcePerUnit < 0.02) continue;

    if (!best || savingPerUnit > best.savingPerUnit) {
      best = {
        sourceProductId: product.id,
        targetProductId: candidate.id,
        sourcePerUnit,
        targetPerUnit: candidatePerUnit,
        savingPerUnit,
        unitBaseEn: candidate.unitBaseEn,
        unitBaseBn: candidate.unitBaseBn,
      };
    }
  }

  return best;
}

/**
 * The unit-swap tip as a sentence.
 *
 * "টিপস: ২ লিটার প্যাক লিটারপ্রতি ৳৪ সস্তা" — the saving is per unit,
 * because that is the number a shopper can act on when deciding how many
 * packs to buy.
 */
export function formatUnitSwapTip(
  tip: UnitSwapTip,
  products: Product[],
  lang: Language,
): string {
  const target = products.find((p) => p.id === tip.targetProductId);
  const targetPack = target
    ? lang === 'bn'
      ? target.packLabelBn
      : target.packLabelEn
    : '';

  const saving = Math.round(tip.savingPerUnit);
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  const savingText =
    lang === 'bn'
      ? `৳${String(saving).replace(/\d/g, (d) => bnDigits[Number(d)])}`
      : `৳${saving}`;
  const unitBn = tip.unitBaseBn === 'L' ? 'লিটার' : tip.unitBaseBn === 'kg' ? 'কেজি' : tip.unitBaseBn;

  if (lang === 'bn') {
    return `টিপস: ${targetPack} ${unitBn}প্রতি ${savingText} সস্তা`;
  }
  return `Tip: ${targetPack} is ${savingText} cheaper per ${tip.unitBaseEn}`;
}

/**
 * The estimated cost of a pack, used to show the total as the member slider
 * moves.
 *
 * Fresh produce is priced at the local kacha bazar rate for the selected
 * area — that is where it will actually be bought — and packaged staples at
 * the cheapest online offer. The same split the hybrid plan uses.
 */
export function estimatePackCost(
  items: CartItem[],
  products: Product[],
  areaId: DhakaAreaId,
): number {
  let total = 0;
  for (const item of items) {
    const product = products.find((p) => p.id === item.productId);
    if (!product) continue;

    if (product.isFreshProduce) {
      const range = getLocalBazarRange(product, areaId, []);
      total += range.avg * item.quantity;
    } else {
      total += getLowestOnlineOffer(product).price * item.quantity;
    }
  }
  return Math.round(total);
}
