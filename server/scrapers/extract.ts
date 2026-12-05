import { Page } from 'playwright';
import { ScrapeResult } from '../types';

const BN_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

/**
 * Normalise Bengali digits to ASCII and strip currency symbols, thousands
 * separators and stray whitespace so a raw scraped string becomes a number.
 */
export function normalisePriceText(input: string): string {
  return String(input ?? '')
    .replace(/[০-৯]/g, (d) => BN_DIGIT_MAP[d] ?? d)
    .replace(/[৳]/g, '')
    .replace(/,/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parse a price string into a finite positive number, or null. */
export function parsePrice(input: string): number | null {
  const cleaned = normalisePriceText(input);
  if (!cleaned) return null;
  const match = cleaned.match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

function isValidPrice(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * Deep-search a parsed JSON blob for the first plausible price under any of the
 * common commerce keys. Used for `__NEXT_DATA__` / page-state payloads.
 */
function findPriceInJson(node: unknown, depth = 0): number | null {
  if (depth > 8 || node === null || node === undefined) return null;

  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findPriceInJson(item, depth + 1);
      if (found !== null) return found;
    }
    return null;
  }

  if (typeof node !== 'object') return null;
  const obj = node as Record<string, unknown>;

  // Prefer explicit selling-price keys.
  const preferredKeys = [
    'selling_price',
    'sale_price',
    'current_price',
    'price',
    'offer_price',
    'discounted_price',
    'final_price',
  ];
  for (const key of preferredKeys) {
    const raw = obj[key];
    if (isValidPrice(raw)) return raw;
    if (typeof raw === 'string') {
      const parsed = parsePrice(raw);
      if (parsed !== null) return parsed;
    }
  }

  for (const value of Object.values(obj)) {
    const found = findPriceInJson(value, depth + 1);
    if (found !== null) return found;
  }
  return null;
}

function findMrpInJson(node: unknown, depth = 0): number | null {
  if (depth > 8 || node === null || node === undefined) return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findMrpInJson(item, depth + 1);
      if (found !== null) return found;
    }
    return null;
  }
  if (typeof node !== 'object') return null;
  const obj = node as Record<string, unknown>;
  for (const key of ['mrp', 'original_price', 'regular_price', 'list_price', 'strike_price']) {
    const raw = obj[key];
    if (isValidPrice(raw)) return raw;
    if (typeof raw === 'string') {
      const parsed = parsePrice(raw);
      if (parsed !== null) return parsed;
    }
  }
  for (const value of Object.values(obj)) {
    const found = findMrpInJson(value, depth + 1);
    if (found !== null) return found;
  }
  return null;
}

/**
 * Strategy 1 — JSON-LD `Product` schema. The most reliable structured source:
 * it exposes `offers.price`, `offers.highPrice` and `offers.availability`.
 */
async function extractFromLdJson(page: Page): Promise<ScrapeResult | null> {
  const payload = await page.evaluate(() => {
    const nodes = Array.from(
      document.querySelectorAll('script[type="application/ld+json"]'),
    );
    const results: unknown[] = [];
    for (const node of nodes) {
      const text = node.textContent;
      if (!text) continue;
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) results.push(...parsed);
        else results.push(parsed);
      } catch {
        // A malformed JSON-LD block should not abort the whole scrape.
      }
    }
    return results;
  });

  for (const entry of payload) {
    const candidates: unknown[] = Array.isArray(entry) ? entry : [entry];
    for (const candidate of candidates) {
      if (typeof candidate !== 'object' || candidate === null) continue;
      const obj = candidate as Record<string, unknown>;
      const graph = obj['@graph'];
      const type = obj['@type'];
      const isProduct =
        type === 'Product' ||
        (Array.isArray(type) && type.includes('Product')) ||
        (Array.isArray(graph) &&
          graph.some(
            (g) =>
              typeof g === 'object' &&
              g !== null &&
              (g as Record<string, unknown>)['@type'] === 'Product',
          ));

      if (!isProduct) continue;

      const offers = obj.offers ?? (Array.isArray(graph) ? graph : []).find?.(g => {
        const go = g as Record<string, unknown>;
        return go.offers !== undefined;
      })?.offers;

      const offerList = Array.isArray(offers) ? offers : offers ? [offers] : [];
      for (const offer of offerList) {
        if (typeof offer !== 'object' || offer === null) continue;
        const o = offer as Record<string, unknown>;
        const price = isValidPrice(o.price)
          ? o.price
          : typeof o.price === 'string'
            ? parsePrice(o.price)
            : null;
        if (price === null) continue;

        const high = isValidPrice(o.highPrice)
          ? o.highPrice
          : typeof o.highPrice === 'string'
            ? parsePrice(o.highPrice)
            : null;
        const mrp = isValidPrice(o.originalPrice)
          ? o.originalPrice
          : typeof o.originalPrice === 'string'
            ? parsePrice(o.originalPrice)
            : null;

        const availability = String(o.availability ?? '').toLowerCase();
        const inStock =
          availability === '' ? true : !availability.includes('outofstock');

        return {
          price,
          claimedMrp: mrp ?? (high !== null && high > price ? high : null),
          inStock,
          url: typeof o.url === 'string' ? o.url : page.url(),
          scrapedAt: new Date().toISOString(),
        } satisfies ScrapeResult;
      }
    }
  }
  return null;
}

/**
 * Strategy 2 — embedded page-state JSON (`__NEXT_DATA__`, `__APOLLO_STATE__`,
 * `window.__INITIAL_STATE__` and friends).
 */
async function extractFromEmbeddedJson(page: Page): Promise<ScrapeResult | null> {
  const payload = await page.evaluate(() => {
    const found: unknown[] = [];

    const nextData = document.getElementById('__NEXT_DATA__');
    if (nextData?.textContent) {
      try {
        found.push(JSON.parse(nextData.textContent));
      } catch {
        /* ignore */
      }
    }

    for (const key of ['__APOLLO_STATE__', '__INITIAL_STATE__', '__PRELOADED_STATE__', '__NUXT__']) {
      const value = (window as unknown as Record<string, unknown>)[key];
      if (value) found.push(value);
    }

    return found;
  });

  for (const blob of payload) {
    const price = findPriceInJson(blob);
    if (price === null) continue;
    const mrp = findMrpInJson(blob);
    return {
      price,
      claimedMrp: mrp !== null && mrp > price ? mrp : null,
      inStock: true,
      url: page.url(),
      scrapedAt: new Date().toISOString(),
    };
  }
  return null;
}

/**
 * Strategy 3 — product-scoped DOM extraction.
 *
 * A storefront search page lists many products, so a page-wide price scan
 * cannot tell which price belongs to the product we asked for: Chaldal's
 * header alone renders a "৳5" cart badge using the same `price` class as a
 * real product. This strategy scopes the search to individual product cards
 * and picks the card whose title matches the requested product's keywords.
 */
async function extractFromProductCards(
  page: Page,
  keywords: string[],
  brandTerms: string[] = [],
  packSizeToken = '',
): Promise<ScrapeResult | null> {
  if (keywords.length === 0) return null;

  const payload = await page.evaluate(
    ({ searchTerms, brands, packToken }) => {
      const BN_MAP: Record<string, string> = {
        '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
        '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
      };
      const BENGALI_DIGITS = /[০-৯]/g;

      // Brand terms are scored at a reduced weight, so they are collected
      // into a set for quick lookup while scoring the product name.
      const brandSet = new Set(brands.map((b) => b.trim()));

      // Storefront product cards, most-specific first.
      const CARD_SELECTORS = [
        '[class*="productV2Catalog"]',
        '[class*="productV2"]',
        '[class*="product-box"]',
        '[class*="product-card"]',
        '[class*="ProductCard"]',
        'li[class*="product"]',
        '[data-product-id]',
        '[itemtype*="Product"]',
      ];

      // Product title elements, per storefront.
      const TITLE_SELECTORS = [
        '[class*="product-box-title"]',
        '[class*="productV2Catalog"] [class*="name"]',
        '[class*="product-title"]',
        '[class*="product-name"]',
        '[class*="product_name"]',
        '[class*="productV2"] [class*="name"]',
        '[class*="name"]',
        '[class*="title"]',
        'h1',
        'h2',
        'h3',
      ];

      const cards: Element[] = [];
      const seen = new Set<Element>();
      for (const selector of CARD_SELECTORS) {
        for (const el of Array.from(document.querySelectorAll(selector))) {
          if (seen.has(el)) continue;
          // Only treat it as a card if it actually holds a price.
          if (!el.querySelector('[class*="price"], [class*="Price"]')) continue;
          seen.add(el);
          cards.push(el);
        }
      }

      const results: {
        title: string;
        priceText: string;
        mrpText: string | null;
        outOfStock: boolean;
        score: number;
      }[] = [];

      // Collect every card title first, so each search term's rarity across
      // the page can be measured before scoring.
      const cardTitles: string[] = [];
      for (const card of cards) {
        const titleEl = card.querySelector(TITLE_SELECTORS.join(', '));
        const title = (titleEl?.textContent ?? '').trim().toLowerCase();
        if (!title) continue;
        cardTitles.push(title);
      }

      // How many cards does each search term match? A term that matches
      // every card is generic and must carry far less weight than a term
      // that matches only one.
      //
      // The count uses the same whole-word rule as the scoring below, so a
      // term's rarity is measured against exactly the cards it can win.
      const termDocCounts: Record<string, number> = {};
      for (const term of searchTerms) {
        if (!term) continue;
        const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const pattern = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`);
        let count = 0;
        for (const title of cardTitles) {
          if (pattern.test(title)) count += 1;
        }
        termDocCounts[term] = count;
      }

      for (const card of cards) {
        const titleEl = card.querySelector(TITLE_SELECTORS.join(', '));
        const title = (titleEl?.textContent ?? '').trim().toLowerCase();
        if (!title) continue;

        // Score the card by how *distinctive* its title match is.
        //
        // A product's keywords mix distinctive terms ("miniket") with generic
        // ones ("rice"), and a generic term matches every card on the page.
        // Weighting each term by how many cards it matches — inverse
        // document frequency — means a card matching the rare term outranks
        // one matching only common terms.
        //
        // Brand terms are scored separately, below. They must not contribute
        // to the product-name score at all: a brand is a tie-breaker, not the
        // product's identity, and letting it add to the name score would
        // let an "aarong chinigura" card outrank a "nazirshail" card.
        let nameScore = 0;
        let matchedTerms = 0;
        for (const term of searchTerms) {
          if (!term) continue;
          if (brandSet.has(term)) continue;
          // Whole-word match only: a plain substring test lets "chini"
          // (sugar) match "chinigura" (rice).
          const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          if (!new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(title)) continue;
          const occurrences = termDocCounts[term] ?? 0;
          const rarity = 1 / (1 + occurrences);
          nameScore += term.length * rarity;
          matchedTerms += 1;
        }
        if (nameScore === 0) continue;

        // Storefront image URLs embed the product's own slug, e.g.
        // "pran-miniket-rice-5-kg". It carries the brand and the pack size,
        // which the visible title often omits, so it is the best signal for
        // telling two similarly named products apart.
        const img = card.querySelector('img');
        const imgSrc = img?.getAttribute('src') ?? '';
        const slug = decodeURIComponent(
          imgSrc.split('?')[0].replace(/^.*_mpimage\//, ''),
        )
          .toLowerCase()
          .replace(/-+/g, ' ')
          .trim();

        // A brand term confirms the product identity. It is looked for in
        // both the image slug and the visible title: some storefronts put the
        // brand in the slug only, others print it on the card and use a
        // generic image name.
        let brandScore = 0;
        for (const brand of brands) {
          if (!brand) continue;
          const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const pattern = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`);
          if (pattern.test(slug)) brandScore += brand.length * 4;
          if (pattern.test(title)) brandScore += brand.length * 6;
        }

        // Pack size must match, otherwise we would be comparing a 5 kg bag
        // with a 10 kg one. Storefronts write the size inconsistently
        // ("5kg", "5 kg", "5-kg"), so both sides are normalised to "5kg"
        // before comparison.
        let packScore = 0;
        if (packToken) {
          // "5 kg", "5kg" and "5-kg" all mean the same pack, so collapse the
          // separators before comparing.
          const wanted = packToken.replace(/\s+/g, '').toLowerCase();
          const haystack = `${slug} ${title}`
            .replace(/(\d+)\s*-\s*(kg|g|l|ml|pcs|dozen)\b/g, '$1$2')
            .replace(/\s+/g, '')
            .toLowerCase();
          if (haystack.includes(wanted)) packScore = 30;
          else if (/\d+(kg|g|l|ml|pcs|dozen)/.test(haystack)) {
            // The card states a pack size, and it is not ours. Comparing a
            // 150 g pack with a 2 kg product would report a wildly wrong
            // price, so the card is skipped outright rather than merely
            // penalised.
            continue;
          }
        }

        // The final score keeps the product-name match dominant: the brand
        // and pack signals only reorder cards whose names match equally
        // well. A card matching more of the requested terms always wins.
        //
        // The brand bonus is capped so it can separate cards that name the
        // same product ("aarong nazirshail" from "pran nazirshail") without
        // ever outweighing a difference in how well the card names the
        // product itself.
        const score =
          nameScore * 100 +
          Math.min(brandScore, 40) +
          packScore +
          matchedTerms * 5;

        // Read the price from the card's own price container.
        const priceEl = card.querySelector(
          '[class*="discountedPrice"], [class*="product-price"], [class*="Price"], [class*="price"]',
        );
        if (!priceEl) continue;

        const parts: { value: string; struck: boolean }[] = [];

        // Walk the price subtree iteratively. A named function would be
        // wrapped by esbuild's `__name` helper, which does not exist in the
        // page context.
        const stack: Element[] = [priceEl];
        while (stack.length > 0) {
          const current = stack.pop() as Element;
          for (const node of Array.from(current.childNodes)) {
            if (node.nodeType === Node.TEXT_NODE) {
              const v = (node.textContent ?? '')
                .replace(BENGALI_DIGITS, (d) => BN_MAP[d] ?? d)
                .replace(/৳/g, '')
                .replace(/,/g, '')
                .trim();
              if (v && /\d/.test(v)) parts.push({ value: v, struck: false });
              continue;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) continue;
            const child = node as Element;
            const v = (child.textContent ?? '')
              .replace(BENGALI_DIGITS, (d) => BN_MAP[d] ?? d)
              .replace(/৳/g, '')
              .replace(/,/g, '')
              .trim();
            if (!v || !/\d/.test(v)) continue;
            const st = window.getComputedStyle(child);
            const cc = child.className.toString().toLowerCase();
            const childStruck =
              st.textDecorationLine.includes('line-through') ||
              cc.includes('strike') || cc.includes('old-price') ||
              cc.includes('mrp') || cc.includes('line-through');
            if (childStruck) {
              parts.push({ value: v, struck: true });
              continue;
            }
            // An unstruck element may itself hold the discounted price and
            // the MRP, so descend into it rather than flattening it.
            const nested = child.querySelector('[class*="price"], [class*="Price"]');
            if (nested) {
              stack.push(nested);
            } else {
              parts.push({ value: v, struck: false });
            }
          }
        }

        const selling = parts.filter((p) => !p.struck);
        const struck = parts.filter((p) => p.struck);
        if (selling.length === 0) continue;

        const cardClass = card.className.toString().toLowerCase();
        const isOutOfStock =
          cardClass.includes('outofstock') ||
          cardClass.includes('sold-out') ||
          cardClass.includes('unavailable');
        results.push({
          title,
          priceText: selling[0].value,
          mrpText:
            struck.length > 0 && struck[0].value !== selling[0].value
              ? struck[0].value
              : null,
          outOfStock: isOutOfStock,
          // An in-stock card is worth more than a marginally better scoring
          // but unavailable one: the whole point of the scrape is a price
          // the customer can actually buy. The bonus outweighs the brand
          // tie-breaker but not the product-name match, so a genuinely
          // different product still cannot win on stock alone.
          score: score + (isOutOfStock ? 0 : 50),
        });
      }

      // Prefer the highest score; break ties towards the shorter (more
      // specific) product title.
      results.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.title.length - b.title.length;
      });
      return results;
    },
    {
      // Brand names stay in the term list but are scored at a reduced
      // weight inside the page, so they can separate cards that name the
      // same product without ever outranking a real product-name match.
      searchTerms: keywords.map((k) => k.toLowerCase().trim()).filter((k) => k.length > 1),
      brands: brandTerms.map((b) => b.toLowerCase().trim()).filter((b) => b.length > 1),
      packToken: packSizeToken,
    },
  );

  const best = payload[0];
  if (!best) return null;

  const price = parsePrice(best.priceText);
  if (price === null) return null;

  const mrp = best.mrpText ? parsePrice(best.mrpText) : null;

  return {
    price,
    claimedMrp: mrp !== null && mrp > price ? mrp : null,
    inStock: !best.outOfStock,
    url: page.url(),
    scrapedAt: new Date().toISOString(),
  };
}

/**
 * Strategy 4 — DOM fallback. Scans candidate price nodes, preferring
 * elements that look like a selling price over strikethrough MRP.
 */
async function extractFromDom(page: Page): Promise<ScrapeResult | null> {
  // NOTE: this function body is serialised and executed inside the browser.
  // It must not reference anything from the Node scope.
  //
  // It also must not declare named functions or arrow consts of its own:
  // esbuild (with `keepNames`) wraps those in a `__name` helper, which does
  // not exist in the page context and throws
  // "ReferenceError: __name is not defined". Only plain data is passed in
  // (the digit map), and the helpers are written as inline expressions.
  const payload = await page.evaluate(
    ({ bnMap }) => {
      const BENGALI_DIGITS = /[০-৯]/g;
      const BN_MAP = bnMap;

      const SELECTORS = [
        '[itemprop="price"]',
      '[data-price]',
      '[class*="price"]',
      '[class*="Price"]',
      '[id*="price"]',
      '[id*="Price"]',
      'meta[property="product:price:amount"]',
      'meta[itemprop="price"]',
    ];

    const candidates: { text: string; mrp: string | null; struck: boolean }[] = [];

    for (const selector of SELECTORS) {
      const elements = Array.from(document.querySelectorAll(selector));
      for (const el of elements) {
        if (el instanceof HTMLMetaElement) {
          const text = (el.getAttribute('content') ?? '')
            .replace(BENGALI_DIGITS, (d) => BN_MAP[d] ?? d)
            .replace(/৳/g, '')
            .replace(/,/g, '')
            .trim();
          if (!text || !/\d/.test(text)) continue;
          candidates.push({ text, mrp: null, struck: false });
          continue;
        }

        // Containers that hold their own price parts are read structurally.
        // Storefronts such as Chaldal render the selling price as a bare text
        // node with no class of its own and the original MRP as a sibling
        // carrying `text-decoration: line-through`, so reading `textContent`
        // of the container alone yields "329379" and loses both values.
        if (el.children.length > 0) {
          const parts: { value: string; struck: boolean }[] = [];

          for (const node of Array.from(el.childNodes)) {
            if (node.nodeType === Node.TEXT_NODE) {
              const value = (node.textContent ?? '')
                .replace(BENGALI_DIGITS, (d) => BN_MAP[d] ?? d)
                .replace(/৳/g, '')
                .replace(/,/g, '')
                .trim();
              if (value && /\d/.test(value)) parts.push({ value, struck: false });
              continue;
            }
            if (node.nodeType !== Node.ELEMENT_NODE) continue;
            const child = node as Element;
            const value = (child.textContent ?? '')
              .replace(BENGALI_DIGITS, (d) => BN_MAP[d] ?? d)
              .replace(/৳/g, '')
              .replace(/,/g, '')
              .trim();
            if (!value || !/\d/.test(value)) continue;

            const style = window.getComputedStyle(child);
            const childClass = child.className.toString().toLowerCase();
            const childStruck =
              style.textDecorationLine.includes('line-through') ||
              childClass.includes('strike') ||
              childClass.includes('old-price') ||
              childClass.includes('mrp') ||
              childClass.includes('line-through');
            parts.push({ value, struck: childStruck });
          }

          if (parts.length === 0) continue;

          const selling = parts.filter((p) => !p.struck);
          const struck = parts.filter((p) => p.struck);

          if (selling.length > 0) {
            const priceText = selling[0].value;
            const mrpText =
              struck.length > 0 && struck[0].value !== priceText
                ? struck[0].value
                : null;
            candidates.push({ text: priceText, mrp: mrpText, struck: false });
          } else if (struck.length > 0) {
            candidates.push({ text: struck[0].value, mrp: null, struck: true });
          }
          continue;
        }

        const text = (el.textContent ?? '')
          .replace(BENGALI_DIGITS, (d) => BN_MAP[d] ?? d)
          .replace(/৳/g, '')
          .replace(/,/g, '')
          .trim();
        if (!text) continue;
        if (!/\d/.test(text)) continue;

        const style = window.getComputedStyle(el);
        const className = el.className.toString().toLowerCase();
        const struck =
          style.textDecorationLine.includes('line-through') ||
          className.includes('strike') ||
          className.includes('old-price') ||
          className.includes('mrp') ||
          className.includes('line-through');

        candidates.push({ text, mrp: null, struck });
      }
    }

    // Also look for an MRP sibling of a price node (e.g. "৳120 ৳140").
    // Containers that were already read structurally are skipped: their
    // `textContent` concatenates the selling price and the MRP into one
    // string ("329379"), which would parse as a single bogus number.
    const priceNodes = Array.from(
      document.querySelectorAll('[class*="price"], [class*="Price"]'),
    );
    for (const el of priceNodes) {
      const parent = el.parentElement;
      if (!parent) continue;
      // The parent is a price container we already walked element-wise.
      if (parent.children.length > 0) {
        const parentClass = parent.className.toString().toLowerCase();
        if (parentClass.includes('price')) continue;
      }
      const parentText = (parent.textContent ?? '')
        .replace(BENGALI_DIGITS, (d) => BN_MAP[d] ?? d)
        .replace(/৳/g, '')
        .replace(/,/g, ' ')
        .trim();
      const nums = parentText.match(/\d+(?:\.\d+)?/g);
      if (nums && nums.length >= 2) {
        const values = nums
          .map(Number)
          .filter((n) => n > 0)
          .sort((a, b) => a - b);
        if (values.length >= 2) {
          candidates.push({
            text: String(values[0]),
            mrp: String(values[values.length - 1]),
            struck: false,
          });
        }
      }
    }

    const bodyText = (document.body?.textContent ?? '').replace(
      BENGALI_DIGITS,
      (d) => BN_MAP[d] ?? d,
    );

    return { candidates, bodyText };
    },
    {
      bnMap: BN_DIGIT_MAP,
    },
  );

  const prices: number[] = [];
  let mrp: number | null = null;

  for (const candidate of payload.candidates) {
    const parsed = parsePrice(candidate.text);
    if (parsed === null) continue;
    if (candidate.struck) {
      mrp = mrp === null ? parsed : Math.max(mrp, parsed);
      continue;
    }
    prices.push(parsed);
    if (candidate.mrp) {
      const parsedMrp = parsePrice(candidate.mrp);
      if (parsedMrp !== null && parsedMrp > parsed) {
        mrp = mrp === null ? parsedMrp : Math.max(mrp, parsedMrp);
      }
    }
  }

  // Out-of-stock heuristics from the visible text.
  const bodyText = payload.bodyText ?? '';
  const outOfStock =
    /out\s*of\s*stock|sold\s*out|stock\s*out|স্টক\s*শেষ|স্টক\s*আউট|বিক্রি\s*হয়ে\s*গেছে/i.test(
      bodyText,
    );

  if (prices.length === 0) return null;

  // The current selling price is the most frequently repeated candidate.
  const counts = new Map<number, number>();
  for (const price of prices) {
    counts.set(price, (counts.get(price) ?? 0) + 1);
  }
  let best = prices[0];
  let bestCount = 0;
  for (const [price, count] of counts) {
    if (count > bestCount || (count === bestCount && price < best)) {
      best = price;
      bestCount = count;
    }
  }

  return {
    price: best,
    claimedMrp: mrp !== null && mrp > best ? mrp : null,
    inStock: !outOfStock,
    url: page.url(),
    scrapedAt: new Date().toISOString(),
  };
}

/**
 * Plausibility band for a scraped price.
 *
 * Search-result pages are full of numbers that look like prices but are not
 * (result counts, page numbers, ratings, delivery charges). When we know the
 * product's reference price we reject anything wildly outside a generous band
 * around it; this stops garbage like "৳5" overwriting a valid "৳389".
 */
export interface PriceBand {
  min: number;
  max: number;
}

/**
 * Build a generous acceptance band around the product's reference price.
 * A scraped price must fall inside this band to be trusted.
 */
export function buildPriceBand(referencePrices: number[]): PriceBand | null {
  const valid = referencePrices.filter((p) => Number.isFinite(p) && p > 0);
  if (valid.length === 0) return null;

  const low = Math.min(...valid);
  const high = Math.max(...valid);
  const reference = (low + high) / 2;

  // Between a third and three times the reference, plus an absolute floor so
  // very cheap items still accept a wide range.
  const min = Math.max(1, Math.floor(reference / 3));
  const max = Math.ceil(reference * 3) + 100;
  return { min, max };
}

/** Is a price inside the plausible band for this product? */
export function isPricePlausible(
  price: number,
  band: PriceBand | null,
): boolean {
  if (!band) return true;
  return price >= band.min && price <= band.max;
}

/**
 * Identity hints used to pick the right product out of a search-results
 * page, where many near-identical products are listed side by side.
 */
export interface ProductMatch {
  /** Distinctive search terms for the product. */
  keywords: string[];
  /** Brand names, e.g. ["pran", "rashid"]. */
  brands: string[];
  /** Pack size token as it appears in a product slug, e.g. "5 kg". */
  packSize: string;
}

/**
 * Run all extraction strategies in priority order and return the first hit.
 * Never throws — failures come back as a ScrapeResult with `error` set.
 *
 * When a `band` is supplied, extracted prices outside it are rejected and the
 * next strategy is tried, so a listing page's stray numbers never win.
 *
 * When a `match` is supplied, the product-scoped strategy runs before the
 * page-wide DOM scan because only it can tell which of the many prices on a
 * search page belongs to the product we want.
 */
export async function extractProduct(
  page: Page,
  url: string,
  band: PriceBand | null = null,
  match: ProductMatch = { keywords: [], brands: [], packSize: '' },
): Promise<ScrapeResult> {
  const strategies: Array<[string, () => Promise<ScrapeResult | null>]> = [
    ['ld+json', () => extractFromLdJson(page)],
    ['embedded-json', () => extractFromEmbeddedJson(page)],
    ...(match.keywords.length > 0
      ? ([
          [
            'product-cards',
            () =>
              extractFromProductCards(
                page,
                match.keywords,
                match.brands,
                match.packSize,
              ),
          ],
        ] as Array<[string, () => Promise<ScrapeResult | null>]>)
      : []),
    ['dom', () => extractFromDom(page)],
  ];

  const errors: string[] = [];
  for (const [name, run] of strategies) {
    try {
      const result = await run();
      if (result && result.price !== null) {
        if (!isPricePlausible(result.price, band)) {
          errors.push(
            `${name}: price ${result.price} outside plausible range ${band?.min}–${band?.max}`,
          );
          continue;
        }
        return { ...result, url: result.url || url };
      }
      errors.push(`${name}: no price found`);
    } catch (err) {
      errors.push(`${name}: ${(err as Error).message}`);
    }
  }

  return {
    price: null,
    inStock: false,
    url,
    scrapedAt: new Date().toISOString(),
    error: errors.join(' | '),
  };
}
