/**
 * JSON-LD structured data.
 *
 * Google uses this to build the rich results — the price, the star rating
 * strip and the expandable FAQ block under the search result. The schema is
 * generated from the same data the page shows, so the markup cannot drift
 * away from what the shopper sees.
 *
 * The pre-renderer writes the same JSON into the static HTML.
 */

import { Product } from '../types';
import { FaqEntry } from './faq';
import { formatTaka } from './i18n';
import { getLowestOnlineOffer } from './optimizer';

const PLATFORM_NAMES: Record<string, string> = {
  chaldal: 'Chaldal',
  shwapno: 'Shwapno',
  meenaclick: 'MeenaClick',
  daraz: 'Daraz Mart',
  pandamart: 'Pandamart',
};

/**
 * The `Product` + `AggregateOffer` schema for a price page.
 *
 * `AggregateOffer` is used rather than `Offer` because a shopper can buy the
 * same product at five different stores — the aggregate lists them all and
 * names the cheapest, which is what Google shows in the price strip.
 */
export function buildProductJsonLd(
  product: Product,
  origin: string,
  slug: string,
): Record<string, unknown> {
  const cheapest = getLowestOnlineOffer(product);
  const local = product.localPricesByArea[0];

  const offers = product.platformPrices.map((offer) => ({
    '@type': 'Offer',
    name: PLATFORM_NAMES[offer.platformId] ?? offer.platformId,
    price: offer.price,
    priceCurrency: 'BDT',
    availability:
      offer.stock === 'out_of_stock'
        ? 'https://schema.org/OutOfStock'
        : 'https://schema.org/InStock',
    url: offer.productUrl,
    seller: {
      '@type': 'Organization',
      name: PLATFORM_NAMES[offer.platformId] ?? offer.platformId,
    },
  }));

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.nameBn,
    alternateName: product.nameEn,
    description: `${product.nameBn} (${product.packLabelBn}) — আজকের দাম ${formatTaka(
      cheapest.price,
      'bn',
    )} থেকে ${formatTaka(
      Math.max(...product.platformPrices.map((o) => o.price)),
      'bn',
    )}। টিসিবি সরকারি রেফারেন্স দর ${formatTaka(product.tcbRange.min, 'bn')}–${formatTaka(
      product.tcbRange.max,
      'bn',
    )}।`,
    category: product.category,
    brand: {
      '@type': 'Brand',
      name: product.brandBn,
    },
    image: `${origin}/cards/today-bazar-dor.png`,
    url: `${origin}/price/${slug}`,
    offers: {
      '@type': 'AggregateOffer',
      priceCurrency: 'BDT',
      lowPrice: cheapest.price,
      highPrice: Math.max(...product.platformPrices.map((o) => o.price)),
      offerCount: offers.length,
      offers,
    },
    additionalProperty: [
      {
        '@type': 'PropertyValue',
        name: 'টিসিবি সরকারি রেফারেন্স দর',
        value: `${product.tcbRange.min}-${product.tcbRange.max} BDT`,
      },
      ...(local
        ? [
            {
              '@type': 'PropertyValue',
              name: 'স্থানীয় কাঁচাবাজারের দাম',
              value: `${local.min}-${local.max} BDT`,
            },
          ]
        : []),
      {
        '@type': 'PropertyValue',
        name: '৭ দিনের দামের পরিবর্তন',
        value: `${product.weeklyChangePercent}%`,
      },
    ],
  };
}

/** The `FAQPage` schema for the FAQ accordion. */
export function buildFaqJsonLd(entries: FaqEntry[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: entries.map((entry) => ({
      '@type': 'Question',
      name: entry.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: entry.answer,
      },
    })),
  };
}

/** The `BreadcrumbList` schema, shown as a path under the search result. */
export function buildBreadcrumbJsonLd(
  origin: string,
  trail: { name: string; path: string }[],
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map((crumb, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: crumb.name,
      item: `${origin}${crumb.path}`,
    })),
  };
}

/** The `ItemList` schema for a listing page. */
export function buildItemListJsonLd(
  products: Product[],
  origin: string,
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    numberOfItems: products.length,
    itemListElement: products.map((product, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      url: `${origin}/price/${product.id}`,
      name: product.nameBn,
    })),
  };
}

/** The `WebSite` schema, so the site can appear with its name in results. */
export function buildWebSiteJsonLd(origin: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'দামকতো',
    alternateName: 'DamKoto',
    url: origin,
    inLanguage: 'bn-BD',
    description:
      'ঢাকার অনলাইন স্টোর ও কাঁচাবাজারের আজকের বাজারদর তুলনা।',
  };
}
