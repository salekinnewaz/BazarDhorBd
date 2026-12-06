import { BrowserContext } from 'playwright';
import { ScrapeResult } from '../types';
import { extractProduct, PriceBand, ProductMatch } from './extract';
import { alternativeSearchUrls } from './product-nouns';
import { gotoWithRetry, politeDelay } from './browser';

export const CHALDAL_SEARCH_URL = 'https://chaldal.com/search/';

/**
 * Chaldal exposes structured JSON-LD on product pages, so the shared
 * extractor handles most cases. This wrapper adds the storefront-specific
 * navigation behaviour (cookie/consent dismissal and a settle wait).
 */
export async function scrapeChaldal(
  context: BrowserContext,
  url: string,
  band: PriceBand | null = null,
  match: ProductMatch = { keywords: [], brands: [], packSize: '' },
): Promise<ScrapeResult> {
  if (!url) {
    return {
      price: null,
      inStock: false,
      url: CHALDAL_SEARCH_URL,
      scrapedAt: new Date().toISOString(),
      error: 'unmapped',
    };
  }

  const page = await context.newPage();
  try {
    await gotoWithRetry(page, url);

    // Dismiss the common consent/banner overlays so the DOM is clean.
    await page
      .locator(
        'button:has-text("Accept"), button:has-text("ঠিক আছে"), button:has-text("OK"), [aria-label="Close"]',
      )
      .first()
      .click({ timeout: 1500 })
      .catch(() => undefined);

    // Chaldal's search grid arrives over the network, so the wait is for
    // a price to be on the page rather than a fixed pause — a slow
    // response would otherwise be read as an empty grid.
    await page
      .waitForSelector('[class*="price" i], [itemprop="price"]', { timeout: 12000 })
      .catch(() => undefined);

    await page.waitForTimeout(600);
    const result = await extractProduct(page, url, band, match);
    if (result.price !== null) return result;

    // The shop's own spelling of a word can reach a different shelf: the
    // catalogue's "ilish" is shelved as "hilsha", and only the shop's word
    // finds the one-kilo pack. The search is retried with that spelling
    // when the mapped URL comes back empty.
    const alternatives = alternativeSearchUrls(url, match.keywords ?? []);
    let best = result;
    for (const alternative of alternatives) {
      await gotoWithRetry(page, alternative);
      await page
        .waitForSelector('[class*="price" i], [itemprop="price"]', { timeout: 12000 })
        .catch(() => undefined);
      await page.waitForTimeout(600);
      const retry = await extractProduct(page, alternative, band, match);
      if (retry.price !== null) return retry;
      if (!best.error || retry.error) best = retry;
    }
    return best;
  } catch (err) {
    return {
      price: null,
      inStock: false,
      url,
      scrapedAt: new Date().toISOString(),
      error: `chaldal: ${(err as Error).message}`,
    };
  } finally {
    await page.close().catch(() => undefined);
    await politeDelay();
  }
}
