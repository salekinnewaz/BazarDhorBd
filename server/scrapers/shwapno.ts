import { BrowserContext } from 'playwright';
import { ScrapeResult } from '../types';
import { extractProduct, PriceBand, ProductMatch } from './extract';
import { alternativeSearchUrls } from './product-nouns';
import { gotoWithRetry, politeDelay } from './browser';

export const SHWAPNO_SEARCH_URL = 'https://www.shwapno.com/search?q=';

/**
 * Shwapno is a Next.js storefront, so `__NEXT_DATA__` is often present in
 * addition to JSON-LD. The shared extractor tries both.
 */
export async function scrapeShwapno(
  context: BrowserContext,
  url: string,
  band: PriceBand | null = null,
  match: ProductMatch = { keywords: [], brands: [], packSize: '' },
): Promise<ScrapeResult> {
  if (!url) {
    return {
      price: null,
      inStock: false,
      url: SHWAPNO_SEARCH_URL,
      scrapedAt: new Date().toISOString(),
      error: 'unmapped',
    };
  }

  const page = await context.newPage();
  try {
    await gotoWithRetry(page, url);

    await page
      .locator('button:has-text("Accept"), button:has-text("ঠিক আছে"), [aria-label="Close"]')
      .first()
      .click({ timeout: 1500 })
      .catch(() => undefined);

    // Shwapno renders its search grid as shimmer placeholders first and
    // fills them in a few seconds later. Reading the page while the
    // placeholders are still up finds no price at all, so the wait is for
    // a real price to appear rather than a fixed pause.
    await page
      .waitForFunction(
        () =>
          document.querySelectorAll('.active-price, .price-shimmer').length > 0,
        undefined,
        { timeout: 20000 },
      )
      .catch(() => undefined);

    // The placeholders are still present when the first price lands, so
    // the wait continues until they are gone.
    await page
      .waitForFunction(
        () => {
          const shimmer = document.querySelectorAll('.price-shimmer').length;
          const prices = document.querySelectorAll('.active-price').length;
          return prices > 0 && shimmer === 0;
        },
        undefined,
        { timeout: 20000 },
      )
      .catch(() => undefined);

    await page.waitForTimeout(600);
    const result = await extractProduct(page, url, band, match);
    if (result.price !== null) return result;

    // The shelf labels the fish "hilsha" and the catalogue calls it
    // "ilish", and the two spellings are indexed as separate products: the
    // "ilish fish" page lists only the 400-499 gm pack, so the 1 kg one is
    // invisible until the search is retried with the shop's own word.
    const alternatives = alternativeSearchUrls(url, match.keywords ?? []);
    let best = result;
    for (const alternative of alternatives) {
      await gotoWithRetry(page, alternative);
      await page
        .waitForFunction(
          () =>
            document.querySelectorAll('.active-price, .price-shimmer').length > 0,
          undefined,
          { timeout: 20000 },
        )
        .catch(() => undefined);
      await page
        .waitForFunction(
          () => {
            const shimmer = document.querySelectorAll('.price-shimmer').length;
            const prices = document.querySelectorAll('.active-price').length;
            return prices > 0 && shimmer === 0;
          },
          undefined,
          { timeout: 20000 },
        )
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
      error: `shwapno: ${(err as Error).message}`,
    };
  } finally {
    await page.close().catch(() => undefined);
    await politeDelay();
  }
}
