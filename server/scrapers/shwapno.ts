import { BrowserContext } from 'playwright';
import { ScrapeResult } from '../types';
import { extractProduct, PriceBand, ProductMatch } from './extract';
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

    await page.waitForTimeout(1200);
    return await extractProduct(page, url, band, match);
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
