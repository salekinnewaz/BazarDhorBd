import { BrowserContext } from 'playwright';
import { ScrapeResult } from '../types';
import { extractProduct, PriceBand, ProductMatch } from './extract';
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

    await page.waitForTimeout(1200);
    return await extractProduct(page, url, band, match);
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
