/**
 * SEO routes and metadata.
 *
 * DamKoto has to rank for the queries Bangladeshi shoppers actually type:
 * "আজকে ডিমের দাম কত", "সয়াবিন তেল দাম", "মিরপুর কাঁচাবাজার দাম". Those
 * queries are per-product and per-area, so the app needs a page for each.
 *
 * This module owns the mapping from a URL to a page, and the metadata for
 * that page. The pre-renderer in `scripts/prerender-seo.ts` imports the same
 * functions, which is what keeps the static HTML and the client-rendered
 * page from disagreeing about what a page is called.
 */

/**
 * The public origin. Overridable so staging and preview builds can differ.
 *
 * The precedence is deliberate:
 *
 *   1. `SITE_URL` / `VITE_SITE_URL` — set at build time. This is what lets
 *      the site launch on `damkoto.pages.dev` and later move to a custom
 *      domain by changing one variable and rebuilding.
 *   2. The browser's own origin — correct when the app is served from the
 *      domain it will actually live on.
 *   3. The `.pages.dev` default — so a fresh clone builds something
 *      deployable without any configuration at all.
 *
 * `import.meta.env` is replaced at build time by Vite; in a plain Node
 * script (the pre-renderer) it is undefined, so `process.env` is checked
 * there instead.
 */
const ENV_ORIGIN =
  (typeof process !== 'undefined' &&
    (process.env?.SITE_URL ?? process.env?.VITE_SITE_URL)) ||
  (typeof import.meta !== 'undefined' &&
    (import.meta as { env?: Record<string, string | undefined> }).env
      ?.VITE_SITE_URL) ||
  '';

export const SITE_ORIGIN = (
  ENV_ORIGIN ||
  (typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : 'https://damkoto.pages.dev')
).replace(/\/$/, '');

/** The bare hostname, for the share text and the social card footer. */
export const SITE_HOST = SITE_ORIGIN.replace(/^https?:\/\//, '');

/** The social card image every page shares. */
export const OG_IMAGE_PATH = '/cards/today-bazar-dor.png';

/** The site's name, in both scripts. */
export const SITE_NAME_BN = 'দামকতো';
export const SITE_NAME_EN = 'DamKoto';

export type SeoRoute =
  | { kind: 'home' }
  | { kind: 'product'; slug: string }
  | { kind: 'area'; slug: string }
  | { kind: 'compare'; slug: string }
  | { kind: 'ramadan' }
  | { kind: 'not-found' };

/**
 * Turn a product id into a URL slug.
 *
 * The ids in the catalogue are already slugs (`soybean-oil-5l`), so the
 * mapping is nearly the identity — but a product whose id contained a
 * non-ASCII character would break the URL, so everything is normalised here
 * rather than assumed.
 */
export function productSlug(productId: string): string {
  return productId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Turn an area id into a URL slug (`karwan-bazar` → `karwan-bazar`). */
export function areaSlug(areaId: string): string {
  return areaId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Parse a pathname into a route.
 *
 * Unknown paths are reported as `not-found` rather than being silently
 * treated as the home page — the home page and a 404 must not share a
 * canonical URL, or the wrong page gets indexed.
 */
export function parseRoute(pathname: string): SeoRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';

  if (clean === '/') return { kind: 'home' };

  if (clean === '/ramadan-bazar-dor') return { kind: 'ramadan' };

  const segments = clean.split('/').filter(Boolean);

  if (segments[0] === 'price' && segments[1]) {
    return { kind: 'product', slug: segments[1].toLowerCase() };
  }

  if (segments[0] === 'bazar' && segments[1]) {
    return { kind: 'area', slug: segments[1].toLowerCase() };
  }

  if (segments[0] === 'compare' && segments[1]) {
    return { kind: 'compare', slug: segments[1].toLowerCase() };
  }

  return { kind: 'not-found' };
}

/** The canonical path for a route. */
export function routePath(route: SeoRoute): string {
  switch (route.kind) {
    case 'home':
      return '/';
    case 'product':
      return `/price/${route.slug}`;
    case 'area':
      return `/bazar/${route.slug}`;
    case 'compare':
      return `/compare/${route.slug}`;
    case 'ramadan':
      return '/ramadan-bazar-dor';
    case 'not-found':
      return '/';
  }
}

/** The absolute canonical URL for a route. */
export function canonicalUrl(route: SeoRoute, origin = SITE_ORIGIN): string {
  return `${origin}${routePath(route)}`;
}

export interface PageMeta {
  /** The `<title>` text. */
  title: string;
  /** The `<meta name="description">` text. */
  description: string;
  /** The absolute URL of the social card. */
  ogImage: string;
  /** The absolute canonical URL. */
  canonical: string;
}

/** Build the metadata for the home page. */
export function homeMeta(origin = SITE_ORIGIN): PageMeta {
  return {
    title: `${SITE_NAME_BN} — আজকের বাজারদর ও কাঁচাবাজারের দাম তুলনা | DamKoto`,
    description:
      'ঢাকার ৫টি অনলাইন স্টোর (চালডাল, স্বপ্ন, মীনাক্লিক, দারাজ মার্ট, পান্ডা মার্ট) ও স্থানীয় কাঁচাবাজারের আজকের দাম একসাথে দেখুন। টিসিবি সরকারি রেফারেন্স দর, ৭ দিনের দামের ধারা ও বাজার লিস্ট অপটিমাইজার — সবই এক জায়গায়।',
    ogImage: `${origin}${OG_IMAGE_PATH}`,
    canonical: `${origin}/`,
  };
}

/** Build the metadata for a product price page. */
export function productMeta(
  product: {
    nameBn: string;
    nameEn: string;
    packLabelBn: string;
    brandBn: string;
  },
  slug: string,
  lowestPrice: number,
  highestPrice: number,
  origin = SITE_ORIGIN,
): PageMeta {
  return {
    title: `${product.nameBn} দাম আজ — ${formatTakaBn(lowestPrice)} থেকে ${formatTakaBn(highestPrice)} | ${SITE_NAME_BN}`,
    description: `আজকে ${product.nameBn} (${product.packLabelBn}) এর দাম ${formatTakaBn(lowestPrice)}–${formatTakaBn(highestPrice)}. টিসিবি সরকারি দর, ঢাকার কাঁচাবাজারের দাম ও ৫টি অনলাইন স্টোরের দাম একসাথে তুলনা করুন।`,
    ogImage: `${origin}${OG_IMAGE_PATH}`,
    canonical: `${origin}/price/${slug}`,
  };
}

/** Build the metadata for an area's bazar page. */
export function areaMeta(
  area: { nameBn: string; nameEn: string },
  slug: string,
  origin = SITE_ORIGIN,
): PageMeta {
  return {
    title: `${area.nameBn} কাঁচাবাজারের আজকের দাম | ${SITE_NAME_BN}`,
    description: `${area.nameBn} এলাকার কাঁচাবাজারে আজকের দাম — চাল, ডাল, তেল, ডিম, মাছ ও সবজির দাম টিসিবি সরকারি রেফারেন্স দর এবং অনলাইন স্টোরের দামের সাথে তুলনা করে দেখানো হলো।`,
    ogImage: `${origin}${OG_IMAGE_PATH}`,
    canonical: `${origin}/bazar/${slug}`,
  };
}

/** Build the metadata for a store-vs-store comparison page. */
export function compareMeta(
  left: string,
  right: string,
  origin = SITE_ORIGIN,
): PageMeta {
  return {
    title: `${left} vs ${right} — কোনটিতে দাম কম? | ${SITE_NAME_BN}`,
    description: `${left} ও ${right} এর দামের তুলনা — পণ্য, ডেলিভারি ফি ও মোট খরচ সহ। আজকের দাম দেখে সঠিক স্টোর বেছে নিন।`,
    ogImage: `${origin}${OG_IMAGE_PATH}`,
    canonical: `${origin}/compare/${left}-vs-${right}`,
  };
}

/** The Ramadan landing page's metadata. */
export function ramadanMeta(origin = SITE_ORIGIN): PageMeta {
  return {
    title: `রমজান বাজারদর — রমজানের খাবারের দাম ও লিস্ট | ${SITE_NAME_BN}`,
    description:
      'রমজানের বাজারের জন্য প্রয়োজনীয় খালিসা, চাল, ডাল, তেল, ডিম, মাংস ও শাকসবজির আজকের দাম, কাঁচাবাজার বনাম অনলাইন স্টোরের তুলনা ও সাশ্রয়ী বাজার লিস্ট।',
    ogImage: `${origin}${OG_IMAGE_PATH}`,
    canonical: `${origin}/ramadan-bazar-dor`,
  };
}

/** Format a taka amount with Bengali digits — used in metadata strings. */
export function formatTakaBn(amount: number): string {
  return `৳${toBnDigits(Math.round(amount).toLocaleString('en-US'))}`;
}

/** Convert Western digits to Bengali digits. */
export function toBnDigits(input: string | number): string {
  const map: Record<string, string> = {
    '0': '০',
    '1': '১',
    '2': '২',
    '3': '৩',
    '4': '৪',
    '5': '৫',
    '6': '৬',
    '7': '৭',
    '8': '৮',
    '9': '৯',
  };
  return String(input).replace(/[0-9]/g, (d) => map[d] ?? d);
}
