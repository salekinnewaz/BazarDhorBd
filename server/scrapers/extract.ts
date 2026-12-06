import { Page } from 'playwright';
import { ScrapeResult } from '../types';
import {
  BRAND_IN_NAME,
  containsWord,
  CORE_NOUN_INDEX,
  GENERIC_CORE_NOUNS,
  mentionsNoun,
  mentionsTerm,
  nounWithSpellings,
  parseStorefrontSize,
  PRODUCT_EXCLUSION_WORDS,
  REQUIRED_NOUNS,
  scalePriceToPack,
  separatePieceCount,
} from './product-nouns';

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
 * Is this a search-results page rather than a single product's page?
 *
 * A search page lists many products, and the JSON-LD on it describes one of
 * them at a time — Chaldal's grid embeds a `Product` block per card, and the
 * first one read is whichever card the page happened to render first. That
 * is not the product we asked for, and the price it carries belongs to a
 * different pack size. So the page-level JSON strategies are only trusted
 * on a product's own page.
 *
 * Both the URL that was asked for and the URL the page ended up at are
 * checked. A search page that redirects — to a sign-in wall, to a canonical
 * product page, to a "did you mean" variant — would otherwise be read as a
 * product page, and the page-wide scan would then attribute a neighbour's
 * price to the product we asked for.
 */
function isSearchResultsPage(...urls: string[]): boolean {
  for (const url of urls) {
    if (!url) continue;
    if (/\/(search|products\/(?:search|category|listing))\b/i.test(url)) return true;
    if (/[?&](q|query|search|keyword|searchText)\b/i.test(url)) return true;
  }
  return false;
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
  coreNouns: string[] = [],
  otherProductNouns: string[] = [],
  packLabelToken = '',
  requiredNouns: string[] = [],
  brandInName: string[] = [],
  productExclusions: string[] = [],
): Promise<{ result: ScrapeResult | null; cardsSeen: number }> {
  if (keywords.length === 0) return { result: null, cardsSeen: 0 };

  const payload = await page.evaluate(
    ({ searchTerms, brands, packToken, packLabel }) => {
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
        rawTitle: string;
        priceText: string;
        mrpText: string | null;
        outOfStock: boolean;
        score: number;
        packMatched: boolean;
        rateUnit: string | null;
        rateQty: number;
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
        const rawTitle = (titleEl?.textContent ?? '').trim();
        const title = rawTitle.toLowerCase();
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
        // ("5kg", "5 kg", "5-kg"), so both sides are normalised before
        // comparison.
        //
        // Every size is reduced to one unit per dimension — grams for
        // weight, millilitres for volume, pieces for counts — so that a
        // catalogue pack of "0.5 ml" still matches a shelf label of
        // "500 ml", and "1 kg" matches "1000 gm". A fractional quantity is
        // scaled up into the base unit; a whole one is taken as-is.
        //
        // The normalisation is written out inline rather than calling a
        // module-level helper: this function body is serialised and run
        // inside the browser, where the Node scope does not exist. It is
        // also written without a named helper of its own, because esbuild
        // (with `keepNames`) wraps those in a `__name` helper that does not
        // exist in the page context.
        let packScore = 0;
        let packMatched = false;
        if (packToken) {
          // The unit is not required to end on a word boundary: the shop
          // runs its numbers together — "±50 gm700 gm" has no space
          // between the two sizes — and a plain "\b" would find nothing.
          // The longer spellings come first so that "gms" is not read as
          // "g", and a following "s" is ruled out so that "gm" is not
          // read from "gms".
          const PACK_RE =
            /(\d+(?:\.\d+)?)\s*(kgs|kg|gms|gm|g|ltr|litre|liters|l|ml|dozen|doz|pcs|pc|pack|tube|can|box|bottle)/gi;
          const wanted: string[] = [];
          const haystack: string[] = [];
          // The pack *label* names the real size — "340 g pack" — while the
          // pack *size* names only the container ("1 pack"). The label is
          // read first because it is the size a shopper means; the
          // container size only counts as a fallback, and a container word
          // on its own ("pack", "packet") is not a size at all.
          const labelFirst = packLabel && /\d/.test(packLabel);
          const sizeTokens = labelFirst ? [packLabel, packToken] : [packToken, packLabel];
          let wm: RegExpExecArray | null;
          for (const token of sizeTokens) {
            if (!token) continue;
            PACK_RE.lastIndex = 0;
            while ((wm = PACK_RE.exec(token)) !== null) {
              const qty = Number(wm[1]);
              if (!isFinite(qty)) continue;
              const unit = wm[2].toLowerCase();
              if (unit.startsWith('kg')) wanted.push(`${qty * 1000}g`);
              else if (unit.startsWith('g')) wanted.push(`${qty % 1 === 0 ? qty : qty * 1000}g`);
              else if (unit.startsWith('ml')) wanted.push(`${qty % 1 === 0 ? qty : qty * 1000}ml`);
              else if (unit === 'l' || unit.startsWith('ltr') || unit.startsWith('litre')) wanted.push(`${qty * 1000}ml`);
              else if (unit === 'pcs' || unit === 'pc') wanted.push(`${qty}pcs`);
              else if (unit === 'dozen' || unit === 'doz') wanted.push(`${qty === 1 ? 12 : qty}pcs`);
              // A container word is not a size. "1 pack" says nothing about
              // how much is in the pack, so it can never satisfy a card
              // that states its own weight — it only ever gets to be a
              // weak match of last resort.
              else if (/^(pack|packe?t|tube|can|box|bottle)$/.test(unit)) wanted.push(`${qty}${unit}`);
            }
            // A count of pieces may be named with a container word: the
            // catalogue's "8 pack (496 g)" is eight packets that weigh 496 g
            // between them, and the shop's card says "8px63g 504gm" — so
            // the count is a size the card can be matched on.
            PACK_RE.lastIndex = 0;
            const COUNT_LABEL_RE = /(\d+)\s*(?:packs?|pcs?|pieces?|bundles?)\b/gi;
            let cl: RegExpExecArray | null;
            while ((cl = COUNT_LABEL_RE.exec(token)) !== null) {
              const qty = Number(cl[1]);
              if (!isFinite(qty) || qty <= 0) continue;
              if (wanted.indexOf(`${qty}pcs`) === -1) wanted.push(`${qty}pcs`);
            }
          }
          PACK_RE.lastIndex = 0;
          // The card's own text is read as well as its title and image slug:
          // a fish card states its price as "Per 1kg" on a line of its own,
          // and that line is the size the customer is being quoted for.
          // A tolerance is not a second size. The shop writes a pack's
          // legal weight as "397(±)3gm" — three hundred and ninety-seven
          // grams, give or take three — and a plain scan reads the "3gm"
          // as a three-gram pack, so the card no longer looks like the
          // 397 g can the catalogue asks for. The tolerance is folded into
          // the size it belongs to before anything is read.
          //
          // The tolerance is written two ways, and both have to be read:
          // "397(±)3gm" puts the marker inside the brackets and the amount
          // outside, and "397(±3)gm" puts the amount inside. Either way the
          // tolerance and its number go, leaving the weight behind.
          //
          // The fold is written out inline rather than as a helper of its
          // own, because this body is serialised and run inside the
          // browser, where esbuild's `__name` wrapper does not exist.
          const cardText = `${slug} ${title} ${(card.textContent ?? '').toLowerCase()}`
            .replace(/\(\s*[±]\s*\)\s*\d+(?:\.\d+)?/g, '')
            .replace(/\(\s*[±]\s*\d+(?:\.\d+)?\s*\)/g, '');
          // The weight *bands* are read from the visible text only. The
          // image slug spells a band as separate words — "50 gm 1 1 kg" —
          // and reading it as a size would turn the band's upper end into
          // a one-kilo pack that the card never claims.
          const bandText = `${title} ${(card.textContent ?? '').toLowerCase()}`
            .replace(/\(\s*[±]\s*\)\s*\d+(?:\.\d+)?/g, '')
            .replace(/\(\s*[±]\s*\d+(?:\.\d+)?\s*\)/g, '');
          const bandHaystack: string[] = [];
          // A multi-pack states its piece count with the count run into the
          // piece weight: "8px63g 504gm" is eight pieces of 63 g, 504 g in
          // total, and "16px62g 992G" is sixteen of them. The count is what
          // tells the two apart — both name a Maggi pack and both name a
          // weight — so it has to be read, or a sixteen-pack passes for the
          // eight-pack the catalogue asks for.
          const COUNT_RE = /(\d+)\s*(?:px|pcs|pc|p)\s*(?=\d)|(?<=\d)\s*x\s*(\d+)\s*(?:p\b|pc\b)/gi;
          let cn: RegExpExecArray | null;
          while ((cn = COUNT_RE.exec(cardText)) !== null) {
            const qty = Number(cn[1] ?? cn[2]);
            if (!isFinite(qty) || qty <= 0) continue;
            haystack.push(`${qty}pcs`);
          }
          let cm: RegExpExecArray | null;
          while ((cm = PACK_RE.exec(cardText)) !== null) {
            const qty = Number(cm[1]);
            if (!isFinite(qty)) continue;
            const unit = cm[2].toLowerCase();
            let size = `${qty}${unit}`;
            if (unit.startsWith('kg')) size = `${qty * 1000}g`;
            else if (unit.startsWith('g')) {
              size = qty % 1 === 0 ? `${qty}g` : `${qty * 1000}g`;
            } else if (unit.startsWith('ml')) {
              size = qty % 1 === 0 ? `${qty}ml` : `${qty * 1000}ml`;
            } else if (
              unit === 'l' ||
              unit.startsWith('ltr') ||
              unit.startsWith('litre')
            ) {
              size = `${qty * 1000}ml`;
            } else if (unit === 'pcs' || unit === 'pc') {
              size = `${qty}pcs`;
            } else if (unit === 'dozen' || unit === 'doz') {
              size = qty === 1 ? '12pcs' : `${qty}pcs`;
            }
            haystack.push(size);
            if (bandText.indexOf(cm[0]) !== -1) bandHaystack.push(size);
          }

          // A fresh fish card names a weight *range* — "Rui Fresh Local
          // Cultured (1-1.499 kg)" means the fish weighs somewhere between
          // one and one and a half kilos, and it is quoted per kilo. The
          // wanted size falls inside such a range, so the range counts as
          // a match.
          //
          // The unit is not required to end on a word boundary: the shop
          // runs the numbers together — "±50 gm700 gm" is a card whose
          // two elements have no space between them — and a plain "\b"
          // would find nothing there.
          const RANGE_RE =
            /(\d+(?:\.\d+)?)\s*(?:-\s*(\d+(?:\.\d+)?)\s*)?(kgs|kg|gms|gm|g)/gi;
          let rm: RegExpExecArray | null;
          const ranges: Array<{ lo: number; hi: number; unit: string }> = [];
          while ((rm = RANGE_RE.exec(bandText)) !== null) {
            const lo = Number(rm[1]);
            const hi = rm[2] ? Number(rm[2]) : lo;
            if (!isFinite(lo) || !isFinite(hi)) continue;
            const unit = rm[3].toLowerCase();
            const scale = unit.startsWith('kg') ? 1000 : 1;
            ranges.push({ lo: lo * scale, hi: hi * scale, unit: unit.startsWith('kg') ? 'g' : 'g' });
          }

          // Chaldal writes the same range with the two ends separated
          // rather than by a dash: "Whole Hilsha Fish ± 50 gm 1.1 kg" is a
          // fish weighing between fifty grams and one-and-a-tenth kilos.
          // The two ends sometimes run into each other with no space at
          // all — "±50 gm700 gm" — so the second weight may follow the
          // first unit directly.
          //
          // The "±" is what marks the first weight as the *edge* of a
          // band, and it has to be there for the pair to be read as one.
          // Two weights side by side without it are two separate weights:
          // "8px63g 504gm" is a pack whose pieces weigh 63 g each and
          // 504 g together, not a band from 63 g to 504 g. Read as a band
          // it would let a pack of a completely different weight pass for
          // the one the catalogue asks for.
          //
          // A trailing word boundary cannot be used: the card runs its
          // words together, so the second unit is followed by "next" as in
          // "700 gmnext day". What matters is only that the unit is not
          // itself cut short, so a following "s" is what is ruled out.
          const SPAN_RE =
            /±\s*(\d+(?:\.\d+)?)\s*(kgs|kg|gms|gm|g)(?!s)\s*[^a-z0-9]{0,12}(\d+(?:\.\d+)?)\s*(kgs|kg|gms|gm|g)(?!s)/gi;
          let sm: RegExpExecArray | null;
          while ((sm = SPAN_RE.exec(bandText)) !== null) {
            const first = Number(sm[1]);
            const second = Number(sm[3]);
            if (!isFinite(first) || !isFinite(second)) continue;
            const firstScale = sm[2].toLowerCase().startsWith('kg') ? 1000 : 1;
            const secondScale = sm[4].toLowerCase().startsWith('kg') ? 1000 : 1;
            const lo = first * firstScale;
            const hi = second * secondScale;
            if (hi <= lo) continue;
            ranges.push({ lo, hi, unit: 'g' });
          }

          if (wanted.length > 0) {
            let hit = false;
            let bestPack = 0;
            // A match on a container word — "1 box", "1 can" — says nothing
            // about how much is in the container, so it is not evidence that
            // the card's size was checked. Only a real size (a weight, a
            // volume or a count) verifies the pack. The tissue box is the
            // product that depends on this: its label ("120 x 2 ply box")
            // names no size at all, so the only thing to match is the
            // container, and treating that as verified would widen the
            // price band on the strength of a word.
            let sizeVerified = false;
            for (const w of wanted) {
              // The visible text is searched first. The image slug spells a
              // weight band as separate words — "50 gm 1 1 kg" — and
              // reading "1 kg" out of that would claim a one-kilo pack the
              // card never offers.
              if (bandHaystack.indexOf(w) !== -1) {
                hit = true;
                sizeVerified = /^(\d+(?:\.\d+)?)(g|ml|pcs)$/.test(w);
                bestPack = Math.max(bestPack, 30);
                break;
              }
              // The wanted size falls inside a range the card states.
              const m = w.match(/^(\d+(?:\.\d+)?)(g|ml|pcs)$/);
              if (m) {
                const qty = Number(m[1]);
                const unit = m[2];
                let tightest: number | null = null;
                let tightestHi = 0;
                for (const range of ranges) {
                  if (range.unit !== unit) continue;
                  if (qty < range.lo || qty > range.hi) continue;
                  // The band whose top end is nearest the wanted size is
                  // the better fit: a one-kilo fish in a 50 gm-1.1 kg band
                  // is a smaller fish than the same fish in a 50 gm-1.2 kg
                  // band, and the first is what a shopper asking for a
                  // kilo means.
                  if (tightest === null || range.hi < tightestHi) {
                    tightest = range.hi - range.lo;
                    tightestHi = range.hi;
                  }
                }
                if (tightest !== null) {
                  hit = true;
                  sizeVerified = true;
                  // The band whose top end is nearest the wanted size is the
                  // better fit. The shop's hilsha comes in 50 gm-1.1 kg and
                  // 50 gm-1.2 kg bands, and a one-kilo fish is nearer the
                  // first, so it is the one a shopper means. The bonus is
                  // small enough that it can only reorder cards whose names
                  // match equally well.
                  let bandPack = 30;
                  if (tightestHi > 0 && qty > 0) {
                    bandPack += Math.round(Math.min(1, qty / tightestHi) * 20);
                  }
                  bestPack = Math.max(bestPack, bandPack);
                }
              }
              // The image slug is the last resort: it is a mangled record of
              // the product's own name, but it does carry the size when
              // nothing else does.
              if (!hit && haystack.indexOf(w) !== -1) {
                hit = true;
                sizeVerified = /^(\d+(?:\.\d+)?)(g|ml|pcs)$/.test(w);
                bestPack = Math.max(bestPack, 30);
              }
              if (hit) break;
            }
            if (hit) {
              packScore = bestPack;
              packMatched = sizeVerified;
            } else if (/\d+(kg|g|l|ml|pcs|dozen)/.test(haystack.join(' '))) {
              // The card states a pack size, and it is not ours. Comparing
              // a 150 g pack with a 2 kg product would report a wildly
              // wrong price, so the card is skipped outright rather than
              // merely penalised.
              continue;
            }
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

        // A card that quotes a *rate* rather than a pack price says so in
        // its own price line: "৳60 Per 1kg" is sixty taka a kilo, not
        // sixty taka for the pack. The unit is read from the price
        // container's text so that the price can be scaled onto the pack
        // the catalogue wants.
        //
        // The shop writes the unit with a count or without one: "৳60 Per
        // 1kg" names the weight, and "৳10 Per Piece" names a single piece
        // without stating "1". A count that is missing means one.
        const priceContainerText = (priceEl.textContent ?? '')
          .replace(BENGALI_DIGITS, (d) => BN_MAP[d] ?? d)
          .replace(/৳/g, ' ')
          .replace(/,/g, '');
        const rateMatch = priceContainerText.match(
          /per\s*(\d+(?:\.\d+)?)?\s*(kgs|kg|gms|gm|g|pcs|pc|piece|pieces|ltr|litre|l|ml)\b/i,
        );
        const rateUnit = rateMatch ? rateMatch[2].toLowerCase() : null;
        const rateQty = !rateMatch ? 0 : rateMatch[1] ? Number(rateMatch[1]) : 1;

        results.push({
          title,
          rawTitle,
          priceText: selling[0].value,
          mrpText:
            struck.length > 0 && struck[0].value !== selling[0].value
              ? struck[0].value
              : null,
          outOfStock: isOutOfStock,
          packMatched,
          // The unit the price is quoted per, and how much of it. "Piece"
          // means the price is already for the whole pack.
          rateUnit,
          rateQty,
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
      // The number of cards the page held is reported alongside them, so
      // that "the page had products but none of them was ours" can be told
      // apart from "the page never rendered a grid at all". The second says
      // the store is broken; the first says the store does not stock us.
      return { results, cardsSeen: cards.length };
    },
    {
      // Brand names stay in the term list but are scored at a reduced
      // weight inside the page, so they can separate cards that name the
      // same product without ever outranking a real product-name match.
      searchTerms: keywords.map((k) => k.toLowerCase().trim()).filter((k) => k.length > 1),
      brands: brandTerms.map((b) => b.toLowerCase().trim()).filter((b) => b.length > 1),
      packToken: packSizeToken,
      packLabel: packLabelToken,
    },
  );

  // The noun gates are applied here, in Node, rather than inside the page.
  // The rule that tells a run-together name ("MusurDal") apart from a term
  // buried inside a longer word ("chini" inside "chinigura") needs the
  // title's capitalisation, and the page's own copy of the rule would have
  // to be a named helper — which esbuild wraps in a `__name` helper that
  // does not exist in the page context.
  const gated = payload.results.filter((card) => {
    const name = card.rawTitle || card.title;

    // The core noun is the gate: a card that is not the same *kind* of
    // thing is rejected however well the rest of the name matches.
    // "Radhuni Fish Curry Masala" is a masala that says "fish", not a
    // fish; "Rui-Alu-Begun Saver Combo" is a bundle of three things, not
    // a rui.
    if (coreNouns.length > 0) {
      if (!coreNouns.some((noun) => mentionsNoun(name, noun))) return false;

      // A card that names our noun *and* another product's noun is a
      // combination of two products, not ours: "Rui-Alu-Begun Saver Combo
      // Pack" is a bundle, and "Cp Chicken Chilli Nuggets" is a chicken
      // snack that happens to say "chilli".
      //
      // The storefront's own spelling counts here too, so that a card
      // naming the product we want is not rejected for using the shop's
      // word for it.
      if (
        otherProductNouns.length > 0 &&
        otherProductNouns.some((noun) => mentionsNoun(name, noun))
      ) {
        return false;
      }
    }

    // Some products are a compound of two things — "soybean oil" is oil
    // made of soybeans, and "rice bran oil" is oil made of rice bran.
    // Their core noun is the shared word ("oil"), so an item of a
    // different oil passes the core-noun gate. The distinguishing noun
    // has to be named as well, or a bottle of canola oil is reported as
    // the price of soybean oil.
    //
    // The storefront's own spelling counts too: the catalogue says "dal"
    // and the shelf says "Musur Dal" or "Red Lentil", and a check that
    // insisted on the catalogue's word alone would rule out the very card
    // that is the product we want.
    if (requiredNouns.length > 0) {
      if (!requiredNouns.some((noun) => mentionsNoun(name, noun))) return false;
    }

    // A product whose name carries the brand has to be that brand: the
    // shops stock Godrej Hit in the same 475 ml bottle as ACI Aerosol,
    // and the two have different prices.
    if (brandInName.length > 0) {
      if (!brandInName.some((brand) => mentionsTerm(name, brand))) return false;
    }

    // A word that is part of another product's own name rules a card out
    // only for the products it actually distinguishes: "paste" is tomato
    // paste to a shopper looking for tomatoes and toothpaste to one
    // looking for a tube.
    for (const word of productExclusions) {
      if (containsWord(name, word)) return false;
    }

    // A card that quotes a promotional bundle is quoting the price of more
    // than one pack. "Maggi Masala Noodles 496gm (Buy2 Get248gm Free)" is
    // two packs and a gift at twice the price of one, and the size it
    // names is the size of a single pack — so the size check passes and
    // the price would be published at double.
    //
    // The test is written out inline rather than as a helper of its own,
    // because this body is serialised and run inside the browser, where
    // esbuild's `__name` wrapper does not exist.
    //
    // The shop capitalises the first word — "Buy2 Get248gm Free" — so the
    // match has to ignore case.
    //
    // The gift may be named before the word "free" — "2 pack free" — so
    // the count and the container word have to be allowed between.
    if (
      /buy\s*\d/i.test(name) ||
      /get\s*\d+\s*\w*\s*free/i.test(name) ||
      /\b\d+\s*free\b/i.test(name) ||
      /free\s*pack/i.test(name) ||
      /\b\d+\s*(?:pack|packs|pcs|pieces?|bottle|bottles|kg|gm|g)\s+free\b/i.test(
        name,
      )
    ) {
      return false;
    }

    return true;
  });

  const best = gated[0];
  if (!best) return { result: null, cardsSeen: payload.cardsSeen };

  const quotedPrice = parsePrice(best.priceText);
  if (quotedPrice === null) return { result: null, cardsSeen: payload.cardsSeen };

  const quotedMrp = best.mrpText ? parsePrice(best.mrpText) : null;

  /**
   * A card that quotes a rate rather than a pack price.
   *
   * Shwapno sells loose rice and vegetables by weight: the card reads
   * "BR 28 Rice Loose Kg — ৳60 Per 1kg" with a weight selector beside it.
   * The ৳60 is a kilo's price, and the catalogue asks for a five-kilo bag,
   * so the rate has to be multiplied by five before it can be compared
   * with anything. Reporting the ৳60 as the price of a five-kilo bag is how
   * a bag of rice ends up listed at a fifth of the going rate.
   *
   * A card that says "Per Piece" is quoting the price of one piece. That is
   * the price of the whole pack when the catalogue wants a bundle of
   * pieces, and the price of a single piece when the catalogue wants a
   * count of separate ones — a hali of four lemons, sold at ৳10 each.
   */
  const pieceCount = wantedPieceCount(packLabelToken);
  const rateSize = rateToSize(best.rateUnit, best.rateQty, pieceCount);
  const wantedSize = wantedPackSize(packSizeToken, packLabelToken);

  const price = scalePriceToPack(quotedPrice, rateSize, wantedSize);
  const mrp = quotedMrp === null ? null : scalePriceToPack(quotedMrp, rateSize, wantedSize);

  return {
    result: {
      price,
      claimedMrp: mrp !== null && mrp > price ? mrp : null,
      inStock: !best.outOfStock,
      url: page.url(),
      scrapedAt: new Date().toISOString(),
      // The card's own pack size was checked and matched. This is stronger
      // evidence than the price band, so a card that names the right product
      // at the right size is trusted even when its price sits outside the
      // band — a one-kilo hilsha really does cost more than the half-kilo
      // fish the reference prices were taken from.
      packVerified: best.packMatched,
    },
    cardsSeen: payload.cardsSeen,
  };
}

/**
 * The size a card's price is quoted per, read from its own price line.
 *
 * "Per 1kg" is a weight, "Per 500gm" is a smaller weight, and "Per Piece"
 * is a price for one piece.
 *
 * A piece is not always a size that can be scaled. When the catalogue
 * wants a *bundle* of pieces — three bars of soap, a dozen eggs — the shop
 * quotes the price of the bundle, and a "per piece" line on such a card is
 * already the price of the whole pack. But when the catalogue wants a
 * count of *individual* pieces — a hali of four lemons — the shop quotes
 * the price of one lemon, and the count has to be multiplied in.
 *
 * Which of the two it is cannot be told from the card alone, so the
 * catalogue's own pack decides: `wantedPieceCount` is set only when the
 * catalogue is asking for a number of separate pieces.
 */
function rateToSize(
  unit: string | null | undefined,
  qty: number,
  wantedPieceCount: number,
): { qty: number; unit: string } | null {
  if (!unit || !Number.isFinite(qty) || qty <= 0) return null;
  const size = parseStorefrontSize(`${qty}${unit}`);
  if (!size) return null;
  // A price quoted "per piece" is the price of the whole pack, unless the
  // catalogue is asking for a number of separate pieces.
  if (size.unit === 'pcs' && wantedPieceCount <= 0) return null;
  return size;
}

/**
 * The pack the catalogue is asking for, in the same units the prices are
 * compared in.
 *
 * The pack label is read first, because the label names the real size
 * ("397 g can", "250 g pack") while the pack size may name only the
 * container ("1 can"). A label that carries no size at all leaves the pack
 * size to answer.
 */
function wantedPackSize(
  packSize: string,
  packLabel?: string,
): { qty: number; unit: string } {
  const fromLabel = parseStorefrontSize(packLabel);
  if (fromLabel) return fromLabel;
  const fromSize = parseStorefrontSize(packSize);
  if (fromSize) return fromSize;
  return { qty: 0, unit: '' };
}

/**
 * The number of separate pieces the catalogue is asking for, if it is
 * asking for a count of pieces at all.
 *
 * "4 pcs (1 hali)" is four individual lemons, and a shop that quotes ৳10
 * per piece has quoted the price of one lemon — the count has to be
 * multiplied in, or the hali is listed at a quarter of its price.
 *
 * A label that counts pieces of a *bundle* — "3 pcs bundle" of soap, "12
 * pcs (1 doz)" of eggs — is not the same thing. Those are sold as a pack,
 * and the shop's price is already for the whole pack. The difference is
 * the word "bundle" or the word "doz", which says the pieces are sold
 * together.
 */
function wantedPieceCount(packLabel?: string): number {
  return separatePieceCount(packLabel);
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
    //
    // The pair is read from the price node's *siblings*, never from the
    // parent's whole text. A product card's info container holds the
    // delivery time, the title, the pack size and the price all together,
    // so reading the parent as one string turns "Delivery 1-2 hours
    // Olympic Energy Plus Biscuit 350gm 45 Per Piece" into a price of 1
    // (from "1-2") and an MRP of 350 (from the pack size). Only an
    // element that is itself a price can contribute an MRP here.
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
      // The sibling must be a price element of its own.
      const siblings = Array.from(parent.children).filter(
        (child) =>
          child !== el &&
          (child.matches('[class*="price"], [class*="Price"]') ||
            child.querySelector('[class*="price"], [class*="Price"]') !== null),
      );
      if (siblings.length === 0) continue;

      const own = (el.textContent ?? '')
        .replace(BENGALI_DIGITS, (d) => BN_MAP[d] ?? d)
        .replace(/৳/g, '')
        .replace(/,/g, '')
        .trim();
      const ownNum = own.match(/(\d+(?:\.\d+)?)/);
      if (!ownNum) continue;

      const siblingTexts: string[] = [];
      for (const sibling of siblings) {
        const text = (sibling.textContent ?? '')
          .replace(BENGALI_DIGITS, (d) => BN_MAP[d] ?? d)
          .replace(/৳/g, '')
          .replace(/,/g, '')
          .trim();
        const m = text.match(/(\d+(?:\.\d+)?)/);
        if (m) siblingTexts.push(m[1]);
      }
      if (siblingTexts.length === 0) continue;

      const selling = Number(ownNum[1]);
      const others = siblingTexts
        .map(Number)
        .filter((n) => Number.isFinite(n) && n > selling);
      if (others.length === 0) continue;

      candidates.push({
        text: String(selling),
        mrp: String(Math.max(...others)),
        struck: false,
      });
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
 * A wider acceptance band, for a price whose pack size was checked against
 * the product's own.
 *
 * The reference prices for a product are a snapshot, and a shop may sell the
 * same thing in a different size — a fish by weight rather than by the
 * kilogram the catalogue asks for. Such a price can be several times the
 * reference, so the band is opened up. It is not removed: a price far below
 * the reference is still a mis-read.
 */
export function widenBand(band: PriceBand | null): PriceBand | null {
  if (!band) return null;
  return {
    min: Math.max(1, Math.floor(band.min / 2)),
    max: Math.ceil(band.max * 4) + 200,
  };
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
  //
  // The band never rules out a price that is already among the references:
  // a reference price is, by definition, a price the product is known to
  // cost, so excluding it would reject a correct scrape. A kilo of garlic
  // is quoted at ৳45 by the wholesale-style store and at ৳235 by the
  // grocery apps, and the band has to admit both.
  //
  // The shops do not always quote the same unit. Meena Bazar sells garlic
  // and chillies by the kilogram while the grocery apps quote a one-kilo
  // bag, so the references for those products mix a per-kilo price with a
  // per-bag one. The lowest reference is therefore the true floor, and the
  // average is not a safe floor at all.
  const min = Math.max(1, Math.floor(low * 0.9), Math.floor(reference / 6));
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
  /**
   * The full pack label, e.g. "397 g can". The unit base alone can be a
   * container — "1 can", "1 jar", "1 tube" — and says nothing about the
   * weight, so the label is what carries the size the store prints.
   */
  packLabel?: string;
  /**
   * The nouns that say what the product *is*, as opposed to the qualifiers
   * that describe it. An item that mentions none of these is a different
   * product, however many of the keywords it happens to share.
   */
  coreNouns?: string[];
  /** The catalogue id of the product being matched. */
  productId?: string;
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
  const coreNouns = match.coreNouns ?? [];
  const productId = match.productId ?? '';

  // The nouns that name a different product. A card that mentions one of
  // them alongside our own noun is a combination of two products, not ours.
  const otherProductNouns: string[] = [];
  for (const [noun, owners] of CORE_NOUN_INDEX) {
    if (coreNouns.includes(noun)) continue;
    if (GENERIC_CORE_NOUNS.has(noun)) continue;
    // A noun that is part of one of our own nouns is not another
    // product's noun: "rice bran oil" says "rice", but so does "rice bran".
    const ownNouns = [...coreNouns, ...(REQUIRED_NOUNS[productId] ?? [])];
    if (ownNouns.some((own) => own.includes(noun) && own !== noun)) continue;
    let allOther = true;
    for (const owner of owners) {
      if (owner === productId) {
        allOther = false;
        break;
      }
    }
    if (allOther) otherProductNouns.push(noun);
  }

  // On a search page the page-level JSON describes whichever product the
  // grid rendered first, not the one we asked for, so those strategies are
  // skipped and the per-card extraction below is the only one that can
  // tell the products apart.
  const isSearchPage = isSearchResultsPage(page.url(), url);

  /**
   * Every strategy reports the same shape: the price it found, if any, and
   * how many product cards the page held. The card count is what tells a
   * store that does not stock the product apart from a store whose grid
   * never rendered.
   */
  type StrategyOutcome = {
    result: ScrapeResult | null;
    cardsSeen: number;
  };
  const strategies: Array<[string, () => Promise<StrategyOutcome>]> = [
    ...(isSearchPage
      ? []
      : ([
          [
            'ld+json',
            async () => ({ result: await extractFromLdJson(page), cardsSeen: 0 }),
          ],
          [
            'embedded-json',
            async () => ({ result: await extractFromEmbeddedJson(page), cardsSeen: 0 }),
          ],
        ] as Array<[string, () => Promise<StrategyOutcome>]>)),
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
                coreNouns,
                otherProductNouns,
                match.packLabel ?? '',
                (REQUIRED_NOUNS[match.productId ?? ''] ?? []).flatMap(nounWithSpellings),
                BRAND_IN_NAME[match.productId ?? ''] ?? [],
                PRODUCT_EXCLUSION_WORDS[match.productId ?? ''] ?? [],
              ),
          ],
        ] as Array<[string, () => Promise<StrategyOutcome>]>)
      : []),
    // The page-wide scan reads whichever price appears first, and on a
    // search grid that is a product we did not ask for — Chaldal's header
    // renders a cart badge using the same `price` class as a real product.
    // So on a search page the per-card strategy above is the only one that
    // can attribute a price to the right product.
    ...(isSearchPage
      ? []
      : ([
          ['dom', async () => ({ result: await extractFromDom(page), cardsSeen: 0 })],
        ] as Array<[string, () => Promise<StrategyOutcome>]>)),
  ];

  const errors: string[] = [];
  // How many product cards the page held. A page that rendered a grid of
  // products but none of them was ours says the store does not stock this
  // product; a page that rendered no grid at all says the store is broken.
  // The two have to be told apart, because only the first may retire a
  // stored price.
  let cardsSeen = 0;
  for (const [name, run] of strategies) {
    try {
      const { result, cardsSeen: seen } = await run();
      if (seen > cardsSeen) cardsSeen = seen;
      if (result && result.price !== null) {
        // A card whose own pack size was checked and matched is trusted
        // over a wider range. The band is built from reference prices, and
        // those may have been taken for a different size of the same
        // product: the hilsha's reference price is the half-kilo fish at
        // ৳1,190, while the one-kilo fish the catalogue asks for really
        // does cost ৳3,990. The card has already been checked for the
        // product's name and its core noun, so the pack check is stronger
        // evidence than the band — but the band is not abandoned, because
        // a card that names the right product at the right size and still
        // costs a fifth of the reference price is a mis-read, not a
        // different pack size.
        if (!isPricePlausible(result.price, result.packVerified ? widenBand(band) : band)) {
          errors.push(
            `${name}: price ${result.price} outside plausible range ${band?.min}–${band?.max}`,
          );
          continue;
        }
        return { ...result, url: result.url || url, cardsSeen };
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
    cardsSeen,
  };
}
