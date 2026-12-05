import {
  Beef,
  Droplets,
  Fish,
  Milk,
  Package,
  Salad,
  Sprout,
  Wheat,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { CategoryId, Language, PlatformId } from '../types';

/**
 * Store identity: the colour a shopper already associates with each brand.
 *
 * The dot next to a price is a promise — "this number came from Chaldal" —
 * so the colour has to match the storefront's own livery. Chaldal is amber,
 * Shwapno crimson, Meena Bazar orange, and so on.
 */
export interface StoreBrand {
  id: PlatformId;
  /** The storefront's own brand colour. */
  color: string;
  /** A lighter wash of the same colour, for icon badges and pill backgrounds. */
  tint: string;
  /** The ring colour for a dot sitting on a light surface. */
  ring: string;
}

export const STORE_BRANDS: Record<PlatformId, StoreBrand> = {
  chaldal: {
    id: 'chaldal',
    color: '#F59E0B',
    tint: '#FEF3C7',
    ring: '#FDE68A',
  },
  shwapno: {
    id: 'shwapno',
    color: '#DC2626',
    tint: '#FEE2E2',
    ring: '#FECACA',
  },
  meenaclick: {
    id: 'meenaclick',
    color: '#F97316',
    tint: '#FFEDD5',
    ring: '#FED7AA',
  },
  daraz: {
    id: 'daraz',
    color: '#EA580C',
    tint: '#FFEDD5',
    ring: '#FED7AA',
  },
  pandamart: {
    id: 'pandamart',
    color: '#DB2777',
    tint: '#FCE7F3',
    ring: '#FBCFE8',
  },
};

/** The government bulletin is not a store, but it carries its own identity. */
export const TCB_BRAND = {
  color: '#0D9488',
  tint: '#CCFBF1',
  ring: '#99F6E4',
} as const;

/**
 * Category iconography.
 *
 * A duotone badge gives the eye an anchor before it reads a single word, so
 * a shopper scanning a column of cards can tell "this is fish" from "this is
 * oil" without parsing the label.
 */
export interface CategoryBadge {
  icon: LucideIcon;
  /** The saturated colour of the glyph. */
  color: string;
  /** The pale wash behind it. */
  tint: string;
}

export const CATEGORY_BADGES: Record<
  Exclude<CategoryId, 'all'>,
  CategoryBadge
> = {
  'rice-lentils': { icon: Wheat, color: '#B45309', tint: '#FEF3C7' },
  oil: { icon: Droplets, color: '#CA8A04', tint: '#FEF9C3' },
  'veggies-spices': { icon: Salad, color: '#15803D', tint: '#DCFCE7' },
  protein: { icon: Beef, color: '#B91C1C', tint: '#FEE2E2' },
  'dairy-essentials': { icon: Milk, color: '#1D4ED8', tint: '#DBEAFE' },
  household: { icon: Package, color: '#475569', tint: '#E2E8F0' },
};

/** Fish and sprouts get their own glyphs for the sub-categories that use them. */
export const SUBCATEGORY_ICONS: {
  match: RegExp;
  icon: LucideIcon;
  color: string;
  tint: string;
}[] = [
  { match: /fish|মাছ|rui|pangas|tilapia|ilish/i, icon: Fish, color: '#0F766E', tint: '#CCFBF1' },
  { match: /ডিম|egg/i, icon: Sprout, color: '#15803D', tint: '#DCFCE7' },
];

/**
 * Pick the icon for a product: a sub-category match wins over the broad
 * category, so a pack of eggs reads as eggs rather than as "protein".
 */
export function getProductBadge(product: {
  category: Exclude<CategoryId, 'all'>;
  nameEn: string;
  nameBn: string;
}): CategoryBadge {
  const haystack = `${product.nameEn} ${product.nameBn}`;
  for (const { match, icon, color, tint } of SUBCATEGORY_ICONS) {
    if (match.test(haystack)) {
      return { icon, color, tint };
    }
  }
  return CATEGORY_BADGES[product.category];
}

/** The Bangladesh locale the app prices in. */
const BN_TIME = 'Asia/Dhaka';

/**
 * The exact moment a price was verified, in the shopper's own timezone.
 *
 * "আজ সকাল ৯:০৫-এ যাচাইকৃত" — this morning at 9:05, verified — is a far
 * stronger claim than "2 hours ago", and it is the one the data supports:
 * the scraper records the timestamp it read the price.
 */
export function formatVerifiedAt(
  isoDate: string,
  lang: Language,
): { text: string; isToday: boolean; isYesterday: boolean } {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return { text: lang === 'bn' ? 'যাচাইয়ের সময় অজানা' : 'Time unknown', isToday: false, isYesterday: false };
  }

  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: BN_TIME,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  const timeText = formatter.format(parsed).replace(/\s?(am|pm)/i, (m) => m.toUpperCase());

  const dayKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: BN_TIME,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed);

  const todayKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: BN_TIME,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const yesterday = new Date(Date.now() - 86_400_000);
  const yesterdayKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: BN_TIME,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(yesterday);

  const isToday = dayKey === todayKey;
  const isYesterday = dayKey === yesterdayKey;

  if (isToday) {
    const hour = Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: BN_TIME,
        hour: '2-digit',
        hour12: false,
      }).format(parsed),
    );
    const partOfDay = hour < 6 ? 'ভোর' : hour < 12 ? 'সকাল' : hour < 17 ? 'দুপুর' : 'সন্ধ্যা';
    const partEn = hour < 6 ? 'early morning' : hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening';

    return {
      text:
        lang === 'bn'
          ? `আজ ${partOfDay} ${timeText}-এ যাচাইকৃত`
          : `Verified today at ${timeText}`,
      isToday,
      isYesterday,
    };
  }

  if (isYesterday) {
    return {
      text: lang === 'bn' ? 'গতকালের দাম' : "Yesterday's price",
      isToday,
      isYesterday,
    };
  }

  return {
    text:
      lang === 'bn'
        ? `${new Intl.DateTimeFormat('en-GB', { timeZone: BN_TIME, day: 'numeric', month: 'short' }).format(parsed)} এর দাম`
        : `Price from ${new Intl.DateTimeFormat('en-GB', { timeZone: BN_TIME, day: 'numeric', month: 'short' }).format(parsed)}`,
    isToday,
    isYesterday,
  };
}

/**
 * The price a platform last showed, expressed as a signed change.
 *
 * The magnitude is the absolute taka move — a shopper cares about "৳১০ কম"
 * far more than "২.৩% কম".
 */
export function formatDelta(
  current: number,
  previous: number,
  lang: Language,
): { text: string; direction: 'up' | 'down' | 'flat' } {
  const diff = current - previous;
  if (Math.abs(diff) < 1) {
    return { text: lang === 'bn' ? 'অপরিবর্তিত' : 'Flat', direction: 'flat' };
  }
  const magnitude = Math.abs(Math.round(diff));
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  const text = String(magnitude).replace(/\d/g, (d) => bnDigits[Number(d)] ?? d);

  return {
    text: lang === 'bn' ? text : String(magnitude),
    direction: diff > 0 ? 'up' : 'down',
  };
}

/**
 * How an area's price compares with the Dhaka average.
 *
 * The chip that carries it answers the only question a shopper has after
 * picking an area: "am I paying more or less than everyone else?".
 */
export interface AreaPriceIndex {
  /** Signed percentage difference from the Dhaka average. */
  percent: number;
  /** True when the area is cheaper than the average. */
  isCheaper: boolean;
  text: string;
}

export function getAreaPriceIndex(
  areaAvg: number,
  dhakaAvg: number,
  areaNameBn: string,
  lang: Language,
): AreaPriceIndex | null {
  if (!Number.isFinite(areaAvg) || !Number.isFinite(dhakaAvg) || dhakaAvg <= 0) {
    return null;
  }

  const percent = ((areaAvg - dhakaAvg) / dhakaAvg) * 100;
  // Below half a percent is noise, not a difference worth a chip.
  if (Math.abs(percent) < 0.5) return null;

  const isCheaper = percent < 0;
  const magnitude = Math.abs(Math.round(percent));
  const bnDigits = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
  const bnMagnitude = String(magnitude).replace(/\d/g, (d) => bnDigits[Number(d)] ?? d);

  const text =
    lang === 'bn'
      ? `${areaNameBn}: ঢাকার গড়ের চেয়ে ~${bnMagnitude}% ${isCheaper ? 'সস্তা' : 'বেশি'}`
      : `${areaNameBn}: ~${magnitude}% ${isCheaper ? 'cheaper' : 'more expensive'} than the Dhaka average`;

  return { percent, isCheaper, text };
}
