import { BrowserContext } from 'playwright';
import { ScrapeResult } from '../types';
import { extractProduct, isPricePlausible, PriceBand, ProductMatch, widenBand } from './extract';
import {
  BRAND_IN_NAME,
  containsWord,
  CORE_NOUNS,
  mentionsNoun,
  mentionsTerm,
  namesAnotherProductAlongside,
  parsePieceCount,
  parseStorefrontSize,
  PRODUCT_EXCLUSION_WORDS,
  REQUIRED_NOUNS,
  scalePriceToPack,
  separatePieceCount,
  statesBundleOffer,
  STORE_SPELLINGS,
} from './product-nouns';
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
  MrpPrice?: number;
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
    if (!last || last === 'search') return '';

    // A product URL ends in the product's own slug — "FreshAttaPack2kg".
    // That is a slug, not a search phrase, and the API answers a slug with
    // nothing at all. Slugs are therefore turned back into words so the
    // caller can pick a query from them; a search URL's phrase is used as it
    // stands.
    const looksLikeSlug =
      last.includes('-') || /[A-Z]/.test(last) || /\d/.test(last);
    if (looksLikeSlug) return slugToWords(last);

    return decodeURIComponent(last).trim();
  } catch {
    // fall through
  }
  return '';
}

/**
 * Split a product slug into the words a shopper would search for.
 *
 * "STARSHIP-FORTIFIED-SOYABEAN-OIL-PET-5LTR" becomes
 * "starship fortified soyabean oil pet 5ltr" — close enough to the
 * storefront's own naming that a query built from it finds the product.
 */
export function slugToWords(slug: string): string {
  return decodeURIComponent(slug)
    .replace(/[-_+]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Words that name a category rather than a product.
 *
 * The API matches with OR semantics, so a query of "sugar" returns sugar
 * *free* sweets and a query of "oil" returns every oil on the shelf. These
 * words are the right noun for a shopper but the wrong query — the
 * distinctive part of the name ("soyabean", "brown", "fortified") is what
 * actually identifies the product.
 */
const GENERIC_QUERY_WORDS = new Set([
  'oil',
  'sugar',
  'rice',
  'dal',
  'daal',
  'lentil',
  'egg',
  'eggs',
  'chicken',
  'beef',
  'meat',
  'flour',
  'atta',
  'ata',
  'tea',
  'milk',
  'salt',
  'spice',
  'masala',
  'fish',
  'dim',
  'murgi',
  'mangsho',
  'pet',
  'pack',
  'fresh',
  'premium',
  'pure',
  'fortified',
  'deshi',
  'brown',
  'white',
  'chingri',
  'ginger',
  'tomato',
]);

/**
 * Turn a search term into the query the API understands.
 *
 * The API matches with OR semantics, so "pran miniket rice" returns every
 * Pran product in the catalogue. The most distinctive word of the phrase is
 * therefore a far better query than the whole phrase.
 *
 * A generic noun on its own is a bad query — "sugar" returns sugar-free
 * sweets — so when the phrase contains one, a more specific word from the
 * phrase is preferred.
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
    if (term.length >= 4 && !GENERIC_QUERY_WORDS.has(term.toLowerCase())) {
      return term;
    }
  }
  // No term in the URL, or the term is a bare category word — fall back to
  // the product's most distinctive keyword.
  const candidates = keywords
    .map((k) => k.trim())
    .filter((k) => k.length >= 4 && !GENERIC_QUERY_WORDS.has(k.toLowerCase()));
  if (candidates.length === 0) {
    // Everything the product knows by is generic; use the longest of them
    // rather than nothing at all.
    const fallback = keywords.map((k) => k.trim()).filter((k) => k.length >= 4);
    return fallback.sort((a, b) => b.length - a.length)[0] ?? '';
  }
  return candidates.slice().sort((a, b) => b.length - a.length)[0];
}

/**
 * The queries to try against the API for a product.
 *
 * Both vocabularies are used: the catalogue's own keywords (because the
 * product's identity lives there) and the storefront's spellings of them
 * (because the catalogue's words are often not the words on the shelf).
 * Generic nouns are only included as a last resort, and each query is
 * trimmed to its most distinctive word so the API's OR matching does not
 * pull in the whole category.
 */
export function meenaBazarQueries(
  searchTerm: string,
  keywords: string[],
  packSize = '',
  coreNouns: string[] = [],
  packLabel = '',
): string[] {
  const queries: string[] = [];

  const fromTerm = meenaBazarQueryTerm(searchTerm, keywords);
  if (fromTerm) queries.push(fromTerm);

  // The words that name the product, in the storefront's own spelling.
  // These are the queries most likely to return the shelf the product is
  // on, so they come first.
  const nouns = [
    ...coreNouns,
    ...keywords.map((k) => k.trim().toLowerCase()),
  ];
  const nounQueries: string[] = [];
  for (const noun of nouns) {
    if (!noun || noun.length < 3) continue;
    for (const spelling of STORE_SPELLINGS[noun] ?? [noun]) {
      nounQueries.push(spelling);
    }
  }
  queries.push(...nounQueries);

  // A query carrying the pack size reaches the right SKU directly: the
  // shelf holds a 500 g and a 1 kg pack of the same dal side by side, and
  // only the sized query separates them. The size is attached to this
  // product's own nouns, not to a fixed list of staples — asking for
  // "musur dal 250g" while looking for green chilli only turns up dal.
  //
  // A weight or a volume is the better query: the shop's search reads
  // "500gm" but not "8pcs", so a pack count is only used when the label
  // carries no weight at all.
  const sizes = meenaBazarPackSizes(packSize, packLabel);
  const size =
    sizes.find((s) => s.unit === 'g' || s.unit === 'ml') ??
    sizes.find((s) => s.unit === 'pcs');
  if (size && size.qty > 0 && size.unit) {
    const suffix = `${size.qty}${size.unit}`;
    for (const spelling of nounQueries.slice(0, 4)) {
      queries.push(`${spelling} ${suffix}`);
    }
  }

  // A bare category noun is a last resort: it does return products, but it
  // returns the whole category and the scoring has to sort them out.
  for (const keyword of keywords) {
    const key = keyword.trim().toLowerCase();
    if (key.length >= 4 && GENERIC_QUERY_WORDS.has(key)) queries.push(key);
  }

  return [...new Set(queries.map((q) => q.trim()).filter((q) => q.length >= 3))];
}

/**
 * Words in an item name that mean it is a different product entirely.
 *
 * Meena Bazar shelves a "sugar free" sweetener next to real sugar, a
 * "broiler chicken" cut next to a whole chicken, and "beef sausage" next to
 * raw beef. A term like "free", "sausage", "burger" or "sauce" appearing in
 * the name means the item is not the plain product we are looking for.
 *
 * A word that is part of another product's own name cannot be ruled out for
 * every product. "Paste" is tomato paste to a shopper looking for tomatoes
 * and it is *toothpaste* to one looking for a tube of Pepsodent; "noodles"
 * is a different product to a shopper looking for a pack of biscuits. Those
 * words are ruled out per product, in `PRODUCT_EXCLUSION_WORDS`.
 */
const EXCLUSION_WORDS = [
  'sugar free',
  'sugar-free',
  'sugarfree',
  'substitute',
  'sweetener',
  'stevia',
  'zero cal',
  'zero sugar',
  'burger',
  'sausage',
  'curry',
  'biryani',
  'sauce',
  'jamun',
  'juice',
  'drink',
  'momo',
  'pizza',
  'muffin',
  'pastry',
  'candy',
  'cake',
  'shampoo',
  'soap',
  'wash',
  'detergent',
  // Kitchen tools that happen to be named after a food: an egg cutter is
  // not a dozen eggs, and an egg tray is not an egg.
  'cutter',
  'tray',
  'holder',
  'mould',
  'mold',
  'container',
  'basket',
  'boiler',
  'jug',
  'knife',
  'grater',
  'ladle',
  'spatula',
  'whisk',
  'scoop',
  'clipper',
  // Fresh produce sold in a processed or packaged form: a tin of chopped
  // tomatoes is not a kilo of fresh tomatoes, and a jar of tomato paste is
  // not a tomato at all.
  'chopped',
  'sliced',
  'puree',
  'pureed',
  'ketchup',
  'pickled',
  'pickle',
  'canned',
  'frozen',
  'dried',
  'mixed',
  'salad',
  'ready to eat',
  'chips',
  'crisps',
  // Brand names on unrelated products.
  'facewash',
  'floor cleaner',
  'glass cleaner',
  'disinfect',
  'polish',
  'save',
  'loo',
  // Drinkware that shares a name with a food: a "coffee mug" is a cup, not
  // a mug of dal.
  'coffee mug',
  'mug emoji',
  'mug set',
  'mug glass',
  // Offal, which is not the cut of meat the catalogue is pricing.
  'paya',
  'brain',
  'liver',
  'head',
  'bone',
  'tripe',
  'kidney',
  'lung',
  'heart',
];

/**
 * Fresh produce that shares a shelf with a look-alike.
 *
 * The storefront sells "Onion Local Bulk" next to "Onion Leaf", and both
 * answer a search for onion. Only the noun we are actually after counts,
 * so when an item's name mentions more than one of these, the mention of a
 * vegetable other than the wanted one rules the item out.
 */
const PRODUCE_NOUNS = [
  'spring onion',
  'onion',
  'leaf',
  'leaves',
  'pata',
  'potato',
  'sweet potato',
  'garlic',
  'ginger',
  'tomato',
  'cucumber',
  'begun',
  'eggplant',
  'chilli',
  'chili',
  'green chili',
  'lemon',
  'lime',
  'carrot',
  'beet',
  'parsnip',
  'radish',
  'turnip',
  'cabbage',
  'cauliflower',
  'brinjal',
  'pumpkin',
  'gourd',
  'chola',
  'boot',
  'mint',
  'coriander',
  'spinach',
  'amaranth',
];

/**
 * Does the item's name mention a vegetable other than the one we want?
 *
 * "Spring Onion" is the spring onion, not the onion bulb, and "Onion Leaf
 * Bulk" is the leaf. The rule only applies when the name mentions two or
 * more produce nouns, so an item called simply "Onion Local Bulk" is left
 * alone.
 *
 * The storefront writes item names with the words run together
 * ("OnionLeafBulk"), so the slug — which keeps the words separate — is
 * checked as well. A plain substring test is enough there.
 */
function mentionsOtherProduce(
  displayName: string,
  slug: string,
  wantedNouns: string[],
): boolean {
  const present: string[] = [];
  for (const noun of PRODUCE_NOUNS) {
    const found =
      mentionsTerm(displayName, noun) ||
      mentionsTerm(slug, noun) ||
      displayName.toLowerCase().includes(noun);
    if (found) present.push(noun);
  }
  if (present.length === 0) return false;

  // A more specific name takes the place of the broader one it contains:
  // "spring onion" is one vegetable, not an onion and a spring onion, and
  // "leaf" and "leaves" are the same thing spelled two ways.
  const specific = present.filter(
    (noun) =>
      !present.some(
        (other) =>
          other !== noun &&
          other.length > noun.length &&
          other.includes(noun),
      ),
  );
  const names = specific.length > 0 ? specific : present;

  // The item is a vegetable we want only if the vegetable it names is the
  // one we are looking for. "Spring Onion" names a different vegetable from
  // the onion bulb, so it is ruled out.
  return names.some((noun) => !wantedNouns.some((wanted) => sameVegetable(noun, wanted)));
}

/**
 * Two names for the same vegetable.
 *
 * The catalogue calls the aubergine "begun"; the storefront calls it
 * "brinjal" and sometimes "eggplant". They are one vegetable, so an item
 * that names any of them is the one we are after.
 */
const VEGETABLE_SYNONYMS: Record<string, string> = {
  begun: 'eggplant',
  brinjal: 'eggplant',
  eggplant: 'eggplant',
  chilli: 'chilli',
  chili: 'chilli',
  'green chili': 'chilli',
  'green chilli': 'chilli',
  'kacha morich': 'chilli',
  potato: 'potato',
  'sweet potato': 'sweet potato',
  'spring onion': 'spring onion',
  onion: 'onion',
  leaf: 'leaf',
  leaves: 'leaf',
  pata: 'leaf',
  garlic: 'garlic',
  ginger: 'ginger',
  tomato: 'tomato',
  cucumber: 'cucumber',
  lemon: 'lemon',
  lime: 'lime',
};

/**
 * Are these two names the same vegetable?
 *
 * The comparison is exact on the words, not on containment: "spring onion"
 * contains the word "onion", but a spring onion is not an onion bulb, so
 * the narrower name does not satisfy the broader one. The one exception is
 * a singular/plural pair — a leaf and leaves are the same vegetable.
 */
function sameVegetable(a: string, b: string): boolean {
  if (a === b) return true;
  const singularA = a.replace(/s$/, '');
  const singularB = b.replace(/s$/, '');
  if (singularA === singularB) return true;
  const canonA = VEGETABLE_SYNONYMS[a] ?? VEGETABLE_SYNONYMS[singularA];
  const canonB = VEGETABLE_SYNONYMS[b] ?? VEGETABLE_SYNONYMS[singularB];
  return !!canonA && canonA === canonB;
}

/**
 * The pack sizes an item's name declares.
 *
 * The storefront writes a size as "5kg", "5 ltr", "12pcs", "500gm". The
 * catalogue writes the same thing as "5 kg", "12 doz". The units are
 * therefore normalised before they are compared, or a dozen eggs would look
 * like a different product from a 12-piece box.
 */
export function declaredPackSizes(text: string): Array<{ qty: number; unit: string }> {
  const out: Array<{ qty: number; unit: string }> = [];
  // The unit is not required to end on a word boundary: the storefront
  // runs its numbers together — "HilshaFish(1-1.199)KgPc" has no space
  // before the unit — and a plain "\b" would find nothing there. The
  // longer spellings come first so that "gms" is not read as "g".
  //
  // A tolerance is not a second size. The shop writes a pack's legal
  // weight as "397(±)3gm" — three hundred and ninety-seven grams, give or
  // take three — and a plain scan reads the "3gm" as a three-gram pack, so
  // the card no longer looks like the 397 g can the catalogue asks for.
  const re = /(\d+(?:\.\d+)?)\s*(kgs|kg|gms|gm|g|ltr|litre|liters|l|ml|dozen|doz|pcs|pc)/gi;
  const withoutTolerance = text
    .replace(/\(\s*[±]\s*\)\s*\d+(?:\.\d+)?/g, '')
    .replace(/\(\s*[±]\s*\d+(?:\.\d+)?\s*\)/g, '');

  // A multi-pack states its piece count with the count run into the piece
  // weight: "8px63g 504gm" is eight pieces of 63 g, 504 g in total, and
  // "16px62g 992G" is sixteen of them. The count is what tells the two
  // apart — both name a Maggi pack and both name a weight — so it has to
  // be read, or a sixteen-pack passes for the eight-pack the catalogue
  // asks for.
  const count =
    /(\d+)\s*(?:px|pcs|pc|p)\s*(?=\d)|(?<=\d)\s*x\s*(\d+)\s*(?:p\b|pc\b)/gi;
  let c: RegExpExecArray | null;
  while ((c = count.exec(withoutTolerance)) !== null) {
    const qty = Number(c[1] ?? c[2]);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    out.push({ qty, unit: 'pcs' });
  }

  let m: RegExpExecArray | null;
  while ((m = re.exec(withoutTolerance)) !== null) {
    const qty = Number(m[1]);
    if (!Number.isFinite(qty)) continue;
    const unit = normaliseUnit(m[2]);
    // Scale into the base unit of the dimension: kilograms to grams,
    // litres to millilitres. A fractional litre is scaled up too, so
    // "0.5 ml" (the catalogue's way of writing 500 ml) and "500 ml" both
    // come out as 500. A fractional *weight* is not scaled: "50.5 g" is
    // fifty and a half grams, and reading it as 50 500 g would compare it
    // with nothing.
    if (unit === 'g' && m[2].toLowerCase().startsWith('kg')) {
      out.push({ qty: qty * 1000, unit });
    } else if (unit === 'ml' && (m[2].toLowerCase() === 'l' || m[2].toLowerCase().startsWith('ltr') || m[2].toLowerCase().startsWith('litre') || m[2].toLowerCase().startsWith('liter'))) {
      out.push({ qty: qty * 1000, unit });
    } else if (unit === 'ml' && qty % 1 !== 0) {
      out.push({ qty: qty * 1000, unit });
    } else {
      out.push({ qty, unit });
    }
  }

  // The catalogue counts the pieces of a bundle and names the container
  // rather than the unit: "8 pack", "3 pcs bundle", "12 pcs (1 doz)". A
  // number in front of a container word is a piece count — unless the
  // number is already spoken for by a weight or a volume, as in
  // "1 kg pack", which is one kilo and not one piece.
  //
  // A bare "x" is not a container word here: "120 x 2 ply box" is a tissue
  // measured across two layers, not a box of 120 pieces.
  const claimed = new Set(out.map((d) => d.qty));
  const container =
    /(\d+)\s*(?:packs?|pcs?|pieces?|bundles?)\b/gi;
  let b: RegExpExecArray | null;
  while ((b = container.exec(withoutTolerance)) !== null) {
    const qty = Number(b[1]);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    if (claimed.has(qty)) continue;
    out.push({ qty, unit: 'pcs' });
    claimed.add(qty);
  }
  return out;
}

/**
 * The weight *ranges* a listing states.
 *
 * Fresh fish and vegetables are sold by weight, so a shelf label names the
 * band the item falls in rather than an exact weight: "HilshaFish(1-1.199)Kg"
 * is a fish between one and one-and-a-bit kilos, and it is the one-kilo
 * pack the catalogue asks for. A listing that states no range of its own
 * yields none.
 */
function declaredWeightRanges(
  text: string,
): Array<{ lo: number; hi: number; unit: string }> {
  const ranges: Array<{ lo: number; hi: number; unit: string }> = [];
  const re =
    /(\d+(?:\.\d+)?)\s*(?:-\s*(\d+(?:\.\d+)?)\s*)?(kgs|kg|gms|gm|g)/gi;
  // A tolerance is folded into the size it belongs to, so that "397(±)3gm"
  // is read as the 397 g pack it is rather than as a three-gram one.
  const withoutTolerance = text
    .replace(/\(\s*[±]\s*\)\s*\d+(?:\.\d+)?/g, '')
    .replace(/\(\s*[±]\s*\d+(?:\.\d+)?\s*\)/g, '');
  let m: RegExpExecArray | null;
  while ((m = re.exec(withoutTolerance)) !== null) {
    const lo = Number(m[1]);
    const hi = m[2] ? Number(m[2]) : lo;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) continue;
    const unit = normaliseUnit(m[3]);
    const scale = m[3].toLowerCase().startsWith('kg') ? 1000 : 1;
    ranges.push({ lo: lo * scale, hi: hi * scale, unit });
  }

  // Chaldal writes the two ends of a range side by side rather than with a
  // dash: "Whole Hilsha Fish ± 50 gm 1.1 kg" is a fish weighing between
  // fifty grams and one-and-a-tenth kilos. The two ends sometimes run into
  // each other with no space at all — "±50 gm700 gm" — so the second weight
  // may follow the first unit directly.
  //
  // The "±" is what marks the first weight as the *edge* of a band, and it
  // has to be there for the pair to be read as one. Two weights side by
  // side without it are two separate weights: "8px63g 504gm" is a
  // sixteen-pack whose pieces weigh 63 g each and 504 g together, not a
  // band from 63 g to 504 g. Reading it as a band would let a pack of a
  // completely different weight pass for the one the catalogue asks for.
  const span =
    /±\s*(\d+(?:\.\d+)?)\s*(kgs|kg|gms|gm|g)(?!s)\s*[^a-z0-9]{0,12}(\d+(?:\.\d+)?)\s*(kgs|kg|gms|gm|g)(?!s)/gi;
  let s: RegExpExecArray | null;
  while ((s = span.exec(text)) !== null) {
    const first = Number(s[1]);
    const second = Number(s[3]);
    if (!Number.isFinite(first) || !Number.isFinite(second)) continue;
    const firstScale = s[2].toLowerCase().startsWith('kg') ? 1000 : 1;
    const secondScale = s[4].toLowerCase().startsWith('kg') ? 1000 : 1;
    const lo = first * firstScale;
    const hi = second * secondScale;
    if (hi <= lo) continue;
    ranges.push({ lo, hi, unit: 'g' });
  }
  return ranges;
}

/**
 * Fold the storefront's and the catalogue's unit spellings together.
 *
 * Weight is reduced to grams and volume to millilitres, so a catalogue
 * pack of "0.5 ml" matches a shelf label of "500 ml" and "1 kg" matches
 * "1000 gm".
 */
function normaliseUnit(unit: string): string {
  const u = unit.toLowerCase();
  if (u.startsWith('kg')) return 'g';
  if (u.startsWith('g')) return 'g';
  if (u.startsWith('ml')) return 'ml';
  if (u === 'l' || u.startsWith('ltr') || u.startsWith('litre') || u.startsWith('liter')) {
    return 'ml';
  }
  if (u === 'pcs' || u === 'pc') return 'pcs';
  if (u === 'dozen' || u === 'doz') return 'dozen';
  return u;
}

/**
 * The pack sizes we are looking for, normalised the same way.
 *
 * The catalogue counts eggs in dozens ("12 doz" means a box of twelve) and
 * the storefront counts them in pieces ("12pcs"), so the dozen unit is
 * treated as a synonym for twelve pieces rather than as twelve dozen.
 *
 * The pack label is consulted as well, because the unit base on its own is
 * sometimes only a container — the catalogue's unit for a 397 g tin of
 * condensed milk is "can", which says nothing about the weight the store
 * prints on the shelf. The label ("397 g can") carries it.
 *
 * A label can name two sizes at once — "8 pack (496 g)" is eight packets
 * that weigh 496 g between them — and a shelf card may state either one:
 * the shop writes "8px63g 504gm" for one and "496gm" for the other. Both
 * are returned, and the card is the right one if it matches either.
 */
function meenaBazarPackSizes(
  packSize: string,
  packLabel = '',
): Array<{ qty: number; unit: string }> {
  const out: Array<{ qty: number; unit: string }> = [];
  const add = (d: { qty: number; unit: string }) => {
    if (d.unit === 'dozen') {
      out.push({ qty: 12, unit: 'pcs' });
      return;
    }
    if (d.unit === 'g' || d.unit === 'ml' || d.unit === 'pcs') out.push(d);
  };

  // The label names the real size ("250 g pack", "397 g can"), so it is
  // read first. The pack size answers only when the label carries no size
  // of its own.
  const fromLabel = declaredPackSizes(packLabel);
  for (const d of fromLabel) add(d);
  if (out.length > 0) return out;

  for (const d of declaredPackSizes(packSize)) add(d);
  if (out.length > 0) return out;

  const numbers = String(packSize ?? '').match(/\d+(?:\.\d+)?/);
  return [{ qty: numbers ? Number(numbers[0]) : 0, unit: '' }];
}

/**
 * Products the storefront sells by weight rather than in a fixed pack.
 *
 * Meena Bazar's fresh meat and fish are priced per kilo and their item
 * names carry no size at all — "Broiler Chicken Without Skin" is a
 * per-kilo product, not a one-kilo pack. Requiring a matching pack size
 * for these would rule out the only item on the shelf that is the
 * product, so the size is not checked for them.
 */
const SOLD_BY_WEIGHT = new Set([
  'broiler-chicken-1kg',
  'sonali-chicken-1kg',
  'beef-regular-1kg',
  'mutton-khashi-1kg',
  'rui-fish-1kg',
  'pangas-fish-1kg',
  'tilapia-fish-1kg',
  'ilish-fish-1kg',
  'deshi-onion-1kg',
  'potato-diamond-1kg',
  'deshi-garlic-1kg',
  'ginger-1kg',
  'tomato-1kg',
  'cucumber-1kg',
  'eggplant-begun-1kg',
  'green-chili-250g',
]);

/**
 * The nouns an item must mention to be considered at all.
 *
 * The core noun is derived from the product id, so it is stable and does
 * not depend on how the catalogue happens to word its keywords. When a
 * product is not listed above, its core noun is worked out from the
 * keyword list instead.
 */
export function meenaBazarCoreNouns(
  productId: string,
  keywords: string[],
): string[] {
  const explicit = CORE_NOUNS[productId];
  if (explicit) return explicit;

  // Fall back: the longest keyword that is not a qualifier. Qualifiers
  // like "fresh", "premium" and "deshi" describe the product but do not
  // identify it.
  const candidates = keywords
    .map((k) => k.trim().toLowerCase())
    .filter(
      (k) =>
        k.length >= 3 &&
        !GENERIC_QUERY_WORDS.has(k) &&
        !['fresh', 'premium', 'deshi', 'pure', 'fortified', 'lal'].includes(k),
    );
  return candidates.slice(0, 2);
}

/**
 * Products that are themselves a powder.
 *
 * For these the word "powder" describes the product rather than ruling it
 * out, so it is not treated as an exclusion.
 */
const PRODUCTS_THAT_ARE_POWDER = new Set([
  'milk-powder-500g',
  'turmeric-powder-200g',
  'chili-powder-200g',
  'detergent-powder-1kg',
  'nescafe-coffee-100g',
  'ispahani-tea-400g',
  'suji-500g',
  'maida-1kg',
  'atta-2kg',
]);

/**
 * Score an API product against the product we are looking for, using the same
 * signals the DOM extractor uses: distinctive keyword terms, brand names and
 * pack size.
 *
 * A score of -1 means the item is not our product at all. The returned
 * `packVerified` says whether the item's own stated pack size was checked
 * and matched, which is evidence stronger than the price band.
 */
export function scoreProduct(
  item: MeenaBazarProduct,
  match: ProductMatch,
): { score: number; packVerified: boolean } {
  const keywords = match.keywords ?? [];
  const brands = match.brands ?? [];
  const packSize = match.packSize ?? '';
  const packLabel = match.packLabel ?? '';
  const coreNouns = match.coreNouns ?? [];
  const productId = match.productId ?? '';

  // The name is kept in its original case as well, because the storefront
  // capitalises each word of a run-together name ("MusurDal") and that
  // capitalisation is what tells a run-together match apart from a term
  // that merely sits inside a longer word ("chini" inside "chinigura").
  const rawName = (item.ItemDisplayName ?? '').trim();
  const rawSlug = (item.ItemSlug ?? '').trim();
  const displayName = rawName.toLowerCase();
  const brandName = (item.ItemBrandName ?? '').toLowerCase();
  const slug = rawSlug.toLowerCase().replace(/-+/g, ' ');
  const haystack = `${displayName} ${slug}`;

  // The shelf label sometimes names the unit without a number — "TEER BR
  // 28 RICE LOOSE KG" is a kilo of rice — and the API states the pack
  // outright in its own `Unit` field. Both are the size the item is sold
  // in, so both are read as a declared size.
  const declaredUnit = parseStorefrontSize(item.Unit);
  const bareUnit = declaredUnit
    ? null
    : /\b(kgs|kg|gms|gm|ltr|litre|liters|ml)\b/i.test(haystack)
      ? /\b(kgs|kg)\b/i.test(haystack)
        ? { qty: 1000, unit: 'g' }
        : /\b(ltr|litre|liters)\b/i.test(haystack)
          ? { qty: 1000, unit: 'ml' }
          : { qty: 1, unit: 'ml' }
      : null;

  if (!displayName.trim()) return { score: -1, packVerified: false };

  // A "sugar free" sweetener is not sugar, and a beef sausage is not beef.
  // These sit on adjacent shelves with similar names, so the name is
  // checked for a word that rules the item out entirely.
  for (const word of EXCLUSION_WORDS) {
    if (containsWord(displayName, word)) return { score: -1, packVerified: false };
  }

  // A word that is part of another product's own name rules an item out
  // only for the products it actually distinguishes: "paste" is tomato
  // paste to a shopper looking for tomatoes and toothpaste to one looking
  // for a tube.
  for (const word of PRODUCT_EXCLUSION_WORDS[productId] ?? []) {
    if (containsWord(displayName, word)) return { score: -1, packVerified: false };
  }

  // A card that quotes a promotional bundle is quoting the price of more
  // than one pack. "Maggi Masala Noodles 496gm (Buy2 Get248gm Free)" is
  // two packs and a gift at ৳360, and the size it names is the size of
  // one of them — so the size check passes and the price would be
  // published at twice what a single pack costs.
  if (statesBundleOffer(displayName)) {
    return { score: -1, packVerified: false };
  }

  // "Powder" is a form rather than a product: chilli powder is not fresh
  // green chilli, but turmeric powder is exactly what we are looking for.
  // It therefore rules an item out only when the product we want is not
  // itself a powder.
  //
  // The storefront runs the words together ("Chilli Powder50gm"), so the
  // word is looked for as a plain substring rather than as a whole word.
  // It also abbreviates it — "Chilli Pow100gm" is a powder too.
  if (
    !PRODUCTS_THAT_ARE_POWDER.has(productId) &&
    (displayName.includes('powder') ||
      slug.includes('powder') ||
      /\bpow\b|\bpow[0-9]/i.test(displayName) ||
      /\bpow[0-9]/i.test(slug))
  ) {
    return { score: -1, packVerified: false };
  }

  // The core noun is the gate: an item that is not the same *kind* of
  // thing is rejected no matter how well the rest of the name matches.
  // Without this, "Fresh Chinigura Aromatic Rice 1kg" passes as refined
  // sugar on the strength of the word "fresh" alone.
  if (coreNouns.length > 0) {
    const mentionsCore = coreNouns.some(
      (noun) =>
        mentionsNoun(rawName, noun) || mentionsNoun(rawSlug, noun),
    );
    if (!mentionsCore) return { score: -1, packVerified: false };

    // A compound product has to name every part that distinguishes it: a
    // bottle of canola oil names "oil" but not "soyabean", and a coffee mug
    // names "mug" but not "dal". Each noun has to be there, spelled either
    // the catalogue's way or the storefront's own.
    const required = REQUIRED_NOUNS[productId] ?? [];
    for (const noun of required) {
      const spellings = [noun, ...(STORE_SPELLINGS[noun] ?? [])];
      const found = spellings.some(
        (spelling) =>
          mentionsTerm(rawName, spelling) || mentionsTerm(rawSlug, spelling),
      );
      if (!found) return { score: -1, packVerified: false };
    }
    // A product whose name carries the brand has to be that brand: the
    // shops stock Godrej Hit in the same 475 ml bottle as ACI Aerosol, and
    // the two have different prices.
    for (const brand of BRAND_IN_NAME[productId] ?? []) {
      if (!mentionsTerm(rawName, brand) && !mentionsTerm(rawSlug, brand)) {
        return { score: -1, packVerified: false };
      }
    }
    // Two vegetables in one name means one of them is the wrong one:
    // "Onion Leaf Bulk" is the leaf, not the onion bulb.
    if (mentionsOtherProduce(rawName, rawSlug, coreNouns)) return { score: -1, packVerified: false };
    // Naming our noun alongside another product's noun makes the item a
    // combination of two products, not ours.
    if (namesAnotherProductAlongside(`${rawName} ${rawSlug}`, coreNouns, productId)) {
      return { score: -1, packVerified: false };
    }
  }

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

    // A keyword also matches the storefront's own spelling of it, so
    // "moshur" is satisfied by "Musur" and "goru" by "Beef". Without this
    // the product the store actually sells never matches the catalogue's
    // word for it.
    const spellings = [term, ...(STORE_SPELLINGS[term] ?? [])];
    let best = 0;
    for (const spelling of spellings) {
      if (containsWord(displayName, spelling)) {
        best = Math.max(best, spelling.length * 2);
      } else if (containsWord(slug, spelling)) {
        best = Math.max(best, spelling.length);
      }
    }
    if (best > 0) {
      nameScore += best;
      matchedTerms += 1;
    }
  }
  if (nameScore === 0) return { score: -1, packVerified: false };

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
  let packVerified = false;
  if (packSize || packLabel) {
    // The catalogue may name more than one size — "8 pack (496 g)" is both
    // eight packets and 496 g — and the shelf card may state either one.
    // The card is the right one if it matches any of them.
    const wanted = meenaBazarPackSizes(packSize, packLabel);
    const declared = [
      ...declaredPackSizes(haystack),
      ...(declaredUnit ? [declaredUnit] : []),
      ...(bareUnit ? [bareUnit] : []),
    ];
    const sameSize = (d: { qty: number; unit: string }, w: { qty: number; unit: string }) =>
      d.qty === w.qty &&
      (d.unit === w.unit ||
        // A dozen and a piece-count describe the same quantity of eggs.
        (d.unit === 'dozen' && w.unit === 'pcs' && d.qty * 12 === w.qty) ||
        (d.unit === 'pcs' && w.unit === 'dozen' && d.qty === w.qty * 12));
    const matches = declared.some((d) => wanted.some((w) => sameSize(d, w)));

    // A card that states a piece count has to state the count the
    // catalogue asks for. "8px63g 504gm" is eight pieces and
    // "16px62g 992G" is sixteen; both are Maggi and both name a weight, so
    // without this the sixteen-pack would pass for the eight-pack on the
    // strength of its weight alone.
    const wantedCounts = wanted.filter((w) => w.unit === 'pcs');
    const declaredCounts = declared.filter((d) => d.unit === 'pcs');
    const wrongCount =
      wantedCounts.length > 0 &&
      declaredCounts.length > 0 &&
      !declaredCounts.some((d) => wantedCounts.some((w) => sameSize(d, w)));

    // Fresh fish and vegetables are sold by weight, so the shelf label
    // names the band the item falls in rather than an exact weight:
    // "HilshaFish(1-1.199)Kg" is the one-kilo hilsha. A wanted size that
    // falls inside a stated band is a match.
    //
    // The band whose top end is nearest the wanted size is the better fit:
    // a one-kilo fish in a 50 gm-1.1 kg band is a smaller fish than the
    // same fish in a 50 gm-1.2 kg band, and the first is what a shopper
    // asking for a kilo means.
    let tightest: number | null = null;
    let tightestHi = 0;
    let tightestQty = 0;
    for (const range of declaredWeightRanges(haystack)) {
      for (const w of wanted) {
        if (range.unit !== w.unit) continue;
        if (w.qty < range.lo || w.qty > range.hi) continue;
        if (tightest === null || range.hi < tightestHi) {
          tightest = range.hi - range.lo;
          tightestHi = range.hi;
          tightestQty = w.qty;
        }
      }
    }
    const inRange = tightest !== null;

    if (matches || (inRange && !wrongCount)) {
      packScore = 30;
      if (tightestHi > 0 && tightestQty > 0) {
        packScore += Math.round(Math.min(1, tightestQty / tightestHi) * 20);
      }
      packVerified = true;
    } else if (declared.length > 0) {
      // A loose item quoted by weight states the weight it is sold in, but
      // that weight is a *rate*, not a pack: "TEER BR 28 RICE LOOSE KG" is a
      // kilo of rice the shopper takes home in a five-kilo bag. The price
      // is scaled onto the wanted pack afterwards, so the item is accepted
      // and the size it states does not disqualify it.
      //
      // Only a loose item qualifies. "Flour 150 g" states a pack size, and
      // comparing a 150 g pack with a 2 kg product would report a wildly
      // wrong price, so such an item is rejected outright rather than
      // merely penalised.
      const soldLoose = /bulk|loose/i.test(haystack);
      const rateInSameDimension = declared.some(
        (d) =>
          wanted.some(
            (w) =>
              d.unit === w.unit &&
              w.qty > 0 &&
              d.qty > 0 &&
              // A per-kilo quote scaled up to the wanted pack. The shopper is
              // buying the wanted amount, so the rate is the same product.
              d.qty < w.qty,
          ),
      );
      if (!soldLoose || !rateInSameDimension) {
        return { score: -1, packVerified: false };
      }
    } else {
      // The item states no size at all.
      if (!SOLD_BY_WEIGHT.has(productId)) {
        // A bulk or loose item is a different thing from a 1 kg pack —
        // "Sugar White Bulk" is sold by weight, not as a kilo bag — so it
        // is ruled out rather than merely left unrewarded.
        // A plain substring test: the storefront's slugs run the words
        // together ("SugarWhiteBulk"), so there is no word boundary to
        // anchor to.
        if (/bulk|loose/i.test(haystack)) return { score: -1, packVerified: false };
      }
      // Otherwise the item states no size at all. It is not a wrong pick,
      // just an imprecise one, so it is neither rejected nor rewarded.
    }
  }

  // An in-stock item is worth more than a marginally better scoring but
  // unavailable one: the whole point of the scrape is a price the customer
  // can actually buy.
  const stockScore = (item.StockQuantity ?? 0) > 0 ? 50 : 0;

  return {
    score:
      nameScore * 100 + Math.min(brandScore, 40) + packScore + matchedTerms * 5 + stockScore,
    packVerified,
  };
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
 * Pick the best candidate from the shelf the API returned.
 *
 * This is the half of the scrape that does not need the network, so it can
 * be exercised on a shelf that was recorded rather than one that was
 * fetched: the guard in `scripts/check-meena-match.ts` uses it to check
 * the price scaling against the catalogue's pack.
 */
export function pickMeenaBazarCandidate(
  candidates: MeenaBazarProduct[],
  match: ProductMatch,
  band: PriceBand | null = null,
): { result: ScrapeResult | null; cardsSeen: number } {
  // The store answered, and what it offered is on the shelf. How many
  // products it offered is what tells a store that does not stock this
  // product apart from a store that is not answering at all, so the count
  // is carried out with the result even when nothing matched.
  const cardsSeen = candidates.length;
  if (candidates.length === 0) return { result: null, cardsSeen };

  // Every candidate is scored. The best-scoring one wins, because the
  // scoring is what identifies the product; the price band is only a
  // guard against an absurd number, not a way of choosing between two
  // items that both match the name.
  const scored: Array<{
    item: MeenaBazarProduct;
    score: number;
    price: number;
    packVerified: boolean;
  }> = [];

  // The pack the catalogue wants, so a price quoted for a smaller pack can
  // be scaled onto it. A product may name more than one size — "8 pack
  // (496 g)" — and the one that matters is the one in the same dimension
  // as the pack the shop is quoting for.
  const wantedSizes = meenaBazarPackSizes(match.packSize ?? '', match.packLabel ?? '');

  // The number of separate pieces the catalogue is asking for, if it is
  // asking for a count of pieces at all. A hali of four lemons is four
  // separate pieces; a dozen of eggs is one pack.
  const pieceCount = separatePieceCount(match.packLabel ?? '');

  for (const item of candidates) {
    const { score, packVerified } = scoreProduct(item, match);
    if (score <= 0) continue;
    const raw = item.DiscountSalesPrice ?? item.UnitSalesPrice ?? null;
    const quoted =
      typeof raw === 'number'
        ? raw
        : Number(String(raw ?? '').replace(TK_PRICE, '').replace(/,/g, ''));
    if (!Number.isFinite(quoted) || quoted <= 0) continue;

    // The storefront quotes the price of the pack it actually sells, and
    // the API states that pack in its own `Unit` field: "Onion Local Bulk
    // Regular" is a 500 g bag for ৳30.50, not a kilo for ৳30.50. The
    // price is scaled onto the catalogue's pack before it is compared with
    // anything, so that a kilo of onions is never listed at a quarter of
    // the going rate.
    //
    // A unit of "EACH" says the price is for one piece, and that has to be
    // multiplied in only when the catalogue is asking for separate pieces.
    // "Farm Fresh Paragon Brown Egg 12pcs" is sold as a dozen, and its
    // ৳205 is the price of the dozen; the catalogue's "12 pcs (1 doz)" is a
    // dozen too, so multiplying would publish ৳2460.
    const itemSize =
      parseStorefrontSize(item.Unit) ??
      (pieceCount > 0 ? parsePieceCount(item.Unit) : null) ??
      parseStorefrontSize(item.ItemDisplayName);
    const wanted =
      wantedSizes.find((s) => itemSize && s.unit === itemSize.unit) ??
      wantedSizes.find((s) => s.unit === 'g' || s.unit === 'ml') ??
      wantedSizes[0];
    const price = scalePriceToPack(quoted, itemSize, wanted);

    scored.push({ item, score, price, packVerified });
  }
  if (scored.length === 0) return { result: null, cardsSeen };

  scored.sort((a, b) => b.score - a.score);
  let best = scored[0];

  // The winner's price is checked against the product's plausible range.
  // If it is wildly off — a bulk item quoted per kilo against a catalogue
  // price for a kilo bag, say — the next candidate that both scores nearly
  // as well and sits inside the band is used instead. The score threshold
  // stops a weaker match displacing a better one over a small difference
  // in price.
  //
  // A candidate whose own pack size was checked and matched is judged
  // against a wider band: the band is built from reference prices that may
  // have been taken for a different size of the same product, so a fish
  // sold by weight can legitimately cost several times the reference. The
  // band is widened, not abandoned — a price far below the reference is
  // still a mis-read.
  const bandFor = (c: { packVerified: boolean }) =>
    c.packVerified ? widenBand(band) : band;

  if (band && !isPricePlausible(best.price, bandFor(best))) {
    const runnerUp = scored.find(
      (c) =>
        c.score >= best.score * 0.8 && isPricePlausible(c.price, bandFor(c)),
    );
    if (runnerUp) best = runnerUp;
  }

  const item = best.item;
  const rawSell = item.DiscountSalesPrice ?? item.UnitSalesPrice ?? null;
  const rawMrp = item.UnitSalesPrice ?? null;

  const quotedSell = typeof rawSell === 'number' ? rawSell : Number(String(rawSell ?? '').replace(TK_PRICE, '').replace(/,/g, ''));
  const quotedMrp = typeof rawMrp === 'number' ? rawMrp : Number(String(rawMrp ?? '').replace(TK_PRICE, '').replace(/,/g, ''));

  if (!Number.isFinite(quotedSell) || quotedSell <= 0) return { result: null, cardsSeen };

  // The winning candidate's price is scaled onto the catalogue's pack, on
  // the same terms as every other candidate: a 500 g bag of onions quoted
  // at ৳30.50 is a kilo at ৳61.
  const bestSize =
    parseStorefrontSize(item.Unit) ??
    (pieceCount > 0 ? parsePieceCount(item.Unit) : null) ??
    parseStorefrontSize(item.ItemDisplayName);
  const bestWanted =
    wantedSizes.find((s) => bestSize && s.unit === bestSize.unit) ??
    wantedSizes.find((s) => s.unit === 'g' || s.unit === 'ml') ??
    wantedSizes[0];
  const sell = scalePriceToPack(quotedSell, bestSize, bestWanted);
  const mrp = scalePriceToPack(quotedMrp, bestSize, bestWanted);

  if (!Number.isFinite(sell) || sell <= 0) return { result: null, cardsSeen };

  return {
    result: {
      price: sell,
      claimedMrp: Number.isFinite(mrp) && mrp > sell ? mrp : null,
      inStock: (item.StockQuantity ?? 0) > 0,
      url: `https://meenabazaronline.com/product/${item.ItemSlug ?? ''}`,
      scrapedAt: new Date().toISOString(),
      packVerified: best.packVerified,
      cardsSeen,
    },
    cardsSeen,
  };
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
  band: PriceBand | null = null,
): Promise<{ result: ScrapeResult | null; cardsSeen: number }> {
  const terms = [...new Set(queries.map((q) => q.trim()).filter((q) => q.length >= 3))];
  if (terms.length === 0) return { result: null, cardsSeen: 0 };

  const candidates: MeenaBazarProduct[] = [];
  const seen = new Set<string>();
  for (const term of terms.slice(0, 14)) {
    for (const item of await searchMeenaBazarApi(term)) {
      const key = `${item.ItemId ?? ''}:${item.ItemSlug ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push(item);
    }
  }

  return pickMeenaBazarCandidate(candidates, match, band);
}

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
  const queries = meenaBazarQueries(
    searchTerm,
    match.keywords,
    match.packSize,
    match.coreNouns ?? [],
    match.packLabel ?? '',
  );
  const apiResult = await queryMeenaBazarApi(queries, match, band);
  if (apiResult.result) {
    await politeDelay();
    return apiResult.result;
  }
  // The API answered and offered products, but none of them was ours. The
  // rendered page would show the same shelf, so there is nothing to be
  // gained by booting the app, and the answer is definitive: the store
  // does not stock this product.
  if (apiResult.cardsSeen > 0) {
    await politeDelay();
    return {
      price: null,
      inStock: false,
      url,
      scrapedAt: new Date().toISOString(),
      error: 'product-cards: no price found',
      cardsSeen: apiResult.cardsSeen,
    };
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
