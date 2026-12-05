import { BrowserContext } from 'playwright';
import { ScrapeResult } from '../types';
import { extractProduct, PriceBand, ProductMatch } from './extract';
import { gotoWithRetry, NAVIGATION_TIMEOUT_MS, politeDelay } from './browser';

export const MEENABAZAR_SEARCH_URL = 'https://meenabazaronline.com/';

/**
 * Meena Bazar Online is an Angular SPA. Its pages carry no product markup in
 * the initial HTML — every price arrives from a JSON API — so the storefront
 * is queried directly instead of through the browser.
 */
export const MEENABAZAR_API_URL = 'https://mbonlineapi.com/api/front/search/product';

/** The API returns a "TK" price, which is the taka sign in plain ASCII. */
const TK_PRICE = /^\s*TK\s*/i;

interface MeenaBazarProduct {
  ItemId?: number;
  ItemDisplayName?: string;
  ItemBrandName?: string;
  ItemSlug?: string;
  ItemDescription?: string;
  Unit?: string;
  UnitSalesPrice?: number;
  DiscountSalesPrice?: number;
  StockQuantity?: number;
}

interface MeenaBazarResponse {
  code?: number;
  status?: string;
  data?: { product?: MeenaBazarProduct[] };
}

/**
 * Pull the search term out of a Meena Bazar search URL.
 *
 * The storefront routes searches as `/search/<term>`, so the term is the last
 * path segment. A query string (`?q=`) is also accepted.
 */
export function meenaBazarSearchTerm(url: string): string {
  try {
    const parsed = new URL(url, MEENABAZAR_SEARCH_URL);
    const q = parsed.searchParams.get('q') ?? parsed.searchParams.get('TagName');
    if (q) return q.trim();
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] ?? '';
    if (last && last !== 'search') return decodeURIComponent(last).trim();
  } catch {
    // fall through
  }
  return '';
}

/**
 * Turn a search term into the query the API understands.
 *
 * The API matches with OR semantics, so "pran miniket rice" returns every
 * Pran product in the catalogue. The most distinctive word of the phrase is
 * therefore a far better query than the whole phrase.
 */
export function meenaBazarQueryTerm(searchTerm: string, keywords: string[]): string {
  const term = searchTerm.trim();
  if (term) {
    const words = term.split(/\s+/).filter(Boolean);
    if (words.length > 1) {
      // Longest word first: "miniket" beats "rice" as a query.
      const longest = words.slice().sort((a, b) => b.length - a.length)[0];
      if (longest && longest.length >= 4) return longest;
    }
    return term;
  }
  // No term in the URL — fall back to the product's most distinctive keyword.
  const candidates = keywords.map((k) => k.trim()).filter((k) => k.length >= 4);
  if (candidates.length === 0) return '';
  return candidates.slice().sort((a, b) => b.length - a.length)[0];
}

/**
 * Does the text contain the term as a whole word?
 *
 * A plain substring test lets short keywords match inside longer words —
 * "chini" (sugar) matches "chinigura" (rice), which would report a bag of
 * rice as the price of sugar. Word boundaries keep the two apart.
 */
function containsWord(text: string, term: string): boolean {
  if (!term) return false;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(text);
}

/**
 * Score an API product against the product we are looking for, using the same
 * signals the DOM extractor uses: distinctive keyword terms, brand names and
 * pack size.
 */
function scoreProduct(
  item: MeenaBazarProduct,
  keywords: string[],
  brands: string[],
  packSize: string,
): number {
  const displayName = (item.ItemDisplayName ?? '').toLowerCase();
  const brandName = (item.ItemBrandName ?? '').toLowerCase();
  const slug = (item.ItemSlug ?? '').toLowerCase().replace(/-+/g, ' ');
  const haystack = `${displayName} ${slug}`;

  if (!displayName.trim()) return -1;

  // The product name is the identity of the item and dominates the score;
  // brand and pack size only break ties between equally well-named items.
  // Brand terms are excluded from the name score: a brand is a tie-breaker,
  // and letting it add to the name score would let a card of a different
  // product win purely on the brand.
  const brandSet = new Set(brands.map((b) => b.toLowerCase().trim()));
  let nameScore = 0;
  let matchedTerms = 0;
  for (const keyword of keywords) {
    const term = keyword.toLowerCase().trim();
    if (!term || term.length < 3) continue;
    if (brandSet.has(term)) continue;
    if (containsWord(displayName, term)) {
      nameScore += term.length * 2;
      matchedTerms += 1;
    } else if (containsWord(slug, term)) {
      nameScore += term.length;
    }
  }
  if (nameScore === 0) return -1;

  let brandScore = 0;
  for (const brand of brands) {
    const term = brand.toLowerCase().trim();
    if (!term || term.length < 3) continue;
    if (containsWord(displayName, term) || containsWord(brandName, term)) {
      brandScore += term.length * 6;
    } else if (containsWord(slug, term)) {
      brandScore += term.length * 4;
    }
  }

  let packScore = 0;
  if (packSize) {
    const wanted = packSize.replace(/\s+/g, '').toLowerCase();
    const normalised = haystack
      .replace(/(\d+)\s*-\s*(kg|g|l|ml|pcs|dozen)\b/g, '$1$2')
      .replace(/\s+/g, '');
    if (normalised.includes(wanted)) packScore = 30;
    else if (/\d+(kg|g|l|ml|pcs|dozen)/.test(normalised)) {
      // The item states a pack size, and it is not ours. Comparing a 150 g
      // pack of flour with a 2 kg product would report a wildly wrong
      // price, so the item is rejected outright rather than merely
      // penalised.
      return -1;
    }
  }

  // An in-stock item is worth more than a marginally better scoring but
  // unavailable one: the whole point of the scrape is a price the customer
  // can actually buy.
  const stockScore = (item.StockQuantity ?? 0) > 0 ? 50 : 0;

  return nameScore * 100 + Math.min(brandScore, 40) + packScore + matchedTerms * 5 + stockScore;
}

/**
 * Run a single search against the Meena Bazar product API.
 */
async function searchMeenaBazarApi(query: string): Promise<MeenaBazarProduct[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NAVIGATION_TIMEOUT_MS);

  try {
    const response = await fetch(MEENABAZAR_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        StartSl: 1,
        NoOfItem: 20,
        TagName: query,
        ThumbSize: 'lg',
        SubUnitId: 2,
        AreaId: 0,
      }),
      signal: controller.signal,
    });
    if (!response.ok) return [];
    const payload = (await response.json()) as MeenaBazarResponse;
    return payload?.data?.product ?? [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Query the Meena Bazar product API and pick the best match.
 *
 * The API's own ranking is weak: it matches loosely and returns unrelated
 * products. A multi-word query behaves as an OR, so "soybean oil" pulls in
 * every cooking oil, while the catalogue actually spells it "soyabean". The
 * query is therefore tried against each of the product's keywords in turn
 * and every candidate is scored, so the strongest signal wins regardless of
 * which spelling the storefront happens to use.
 */
export async function queryMeenaBazarApi(
  queries: string[],
  match: ProductMatch,
): Promise<ScrapeResult | null> {
  const terms = [...new Set(queries.map((q) => q.trim()).filter((q) => q.length >= 3))];
  if (terms.length === 0) return null;

  const candidates: MeenaBazarProduct[] = [];
  const seen = new Set<string>();
  for (const term of terms.slice(0, 4)) {
    for (const item of await searchMeenaBazarApi(term)) {
      const key = `${item.ItemId ?? ''}:${item.ItemSlug ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push(item);
    }
  }
  if (candidates.length === 0) return null;

  let best: { item: MeenaBazarProduct; score: number } | null = null;
  for (const item of candidates) {
    const score = scoreProduct(item, match.keywords, match.brands, match.packSize);
    if (score <= 0) continue;
    if (!best || score > best.score) best = { item, score };
  }
  if (!best) return null;

  const item = best.item;
  const rawSell = item.DiscountSalesPrice ?? item.UnitSalesPrice ?? null;
  const rawMrp = item.UnitSalesPrice ?? null;

  const sell = typeof rawSell === 'number' ? rawSell : Number(String(rawSell ?? '').replace(TK_PRICE, '').replace(/,/g, ''));
  const mrp = typeof rawMrp === 'number' ? rawMrp : Number(String(rawMrp ?? '').replace(TK_PRICE, '').replace(/,/g, ''));

  if (!Number.isFinite(sell) || sell <= 0) return null;

  return {
    price: sell,
    claimedMrp: Number.isFinite(mrp) && mrp > sell ? mrp : null,
    inStock: (item.StockQuantity ?? 0) > 0,
    url: `https://meenabazaronline.com/product/${item.ItemSlug ?? ''}`,
    scrapedAt: new Date().toISOString(),
  };
}

/**
 * Meena Bazar Online renders prices client-side, so we give the SPA a moment
 * to hydrate before extracting.
 */
export async function scrapeMeenaBazar(
  context: BrowserContext,
  url: string,
  band: PriceBand | null = null,
  match: ProductMatch = { keywords: [], brands: [], packSize: '' },
): Promise<ScrapeResult> {
  if (!url) {
    return {
      price: null,
      inStock: false,
      url: MEENABAZAR_SEARCH_URL,
      scrapedAt: new Date().toISOString(),
      error: 'unmapped',
    };
  }

  // The storefront has a JSON API that answers the same question as its
  // search page, without the cost of booting the Angular app.
  const searchTerm = meenaBazarSearchTerm(url);
  const queries = [
    meenaBazarQueryTerm(searchTerm, match.keywords),
    ...match.keywords.filter((k) => k.length >= 4),
  ];
  const apiResult = await queryMeenaBazarApi(queries, match);
  if (apiResult) {
    await politeDelay();
    return apiResult;
  }

  // Fall back to the rendered page if the API is unreachable or changed.
  const page = await context.newPage();
  try {
    await gotoWithRetry(page, url);

    await page
      .locator('button:has-text("Accept"), button:has-text("ঠিক আছে"), [aria-label="Close"]')
      .first()
      .click({ timeout: 1500 })
      .catch(() => undefined);

    // Wait for the SPA to hydrate rather than a fixed blind sleep.
    await page
      .waitForSelector('[class*="price"], [class*="Price"], [itemprop="price"]', {
        timeout: 8000,
      })
      .catch(() => undefined);
    await page.waitForTimeout(800);

    return await extractProduct(page, url, band, match);
  } catch (err) {
    return {
      price: null,
      inStock: false,
      url,
      scrapedAt: new Date().toISOString(),
      error: `meenabazar: ${(err as Error).message}`,
    };
  } finally {
    await page.close().catch(() => undefined);
    await politeDelay();
  }
}
