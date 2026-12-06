/**
 * The nouns that say what a product *is*, and the rules for telling one
 * product's noun from another's.
 *
 * Both the JSON-API scraper and the DOM scraper have to answer the same
 * question — is this listing the product we are looking for, or something
 * that merely shares a word with it? — so the vocabulary and the rules live
 * here rather than in one of the two.
 */

/**
 * The core noun of every product in the catalogue.
 *
 * The catalogue's keyword list mixes the product's identity ("miniket",
 * "soyabean", "moshur") with its qualifiers ("fresh", "deshi", "premium")
 * and with its units ("lal", "brown"). Scoring on the whole list lets a
 * single qualifier decide the match: "Fresh Chinigura Aromatic Rice 1kg"
 * scores a hit on "fresh" and was therefore reported as the price of
 * refined sugar.
 *
 * The core noun is the category word, and the storefront's spelling of it
 * is given alongside — Meena Bazar calls moshur dal "Musur Dal" or "Red
 * Lentil", and eggs are "Egg", never "Dim".
 */
export const CORE_NOUNS: Record<string, string[]> = {
  'miniket-rice-5kg': ['rice', 'chinigura', 'miniket'],
  'nazirshail-rice-5kg': ['rice', 'chinigura', 'nazirshail'],
  'chinigura-polao-1kg': ['rice', 'chinigura'],
  'br28-rice-5kg': ['rice', 'chinigura', 'br28'],
  'soybean-oil-5l': ['oil', 'soyabean'],
  'soybean-oil-1l': ['oil', 'soyabean'],
  'rice-bran-oil-5l': ['oil', 'rice bran'],
  'mustard-oil-1l': ['oil', 'mustard'],
  'atta-2kg': ['atta', 'flour'],
  'maida-1kg': ['maida', 'flour'],
  'deshi-moshur-dal-1kg': ['dal', 'lentil', 'musur'],
  'mug-dal-1kg': ['dal', 'mug', 'lentil'],
  'refined-sugar-1kg': ['sugar', 'chini'],
  'aci-pure-salt-1kg': ['salt'],
  'brown-eggs-12pcs': ['egg'],
  'duck-eggs-12pcs': ['egg'],
  'broiler-chicken-1kg': ['chicken'],
  'sonali-chicken-1kg': ['chicken'],
  'beef-regular-1kg': ['beef'],
  'mutton-khashi-1kg': ['mutton', 'khashi'],
  'rui-fish-1kg': ['fish', 'rui'],
  'pangas-fish-1kg': ['fish', 'pangas'],
  'tilapia-fish-1kg': ['fish', 'tilapia'],
  'ilish-fish-1kg': ['fish', 'ilish', 'hilsha'],
  'milk-powder-500g': ['milk', 'powder'],
  'aarong-liquid-milk-1l': ['milk'],
  'condensed-milk-397g': ['milk', 'condensed'],
  'aarong-butter-200g': ['butter'],
  'aarong-ghee-400g': ['ghee'],
  'ispahani-tea-400g': ['tea'],
  'detergent-powder-1kg': ['detergent'],
  'vim-dishwash-500ml': ['dishwash', 'vim'],
  'harpic-toilet-500ml': ['harpic', 'toilet'],
  'savlon-antiseptic-500ml': ['savlon', 'antiseptic'],
  'lifebuoy-soap-3pack': ['lifebuoy', 'soap'],
  'pepsodent-200g': ['pepsodent', 'toothpaste'],
  'bashundhara-tissue-box': ['tissue', 'bashundhara'],
  'aci-aerosol-475ml': ['aerosol', 'aci'],
  'maggi-noodles-8pack': ['noodles', 'maggi'],
  'nescafe-coffee-100g': ['coffee', 'nescafe'],
  'energy-biscuit-pack': ['biscuit', 'energy'],
  'turmeric-powder-200g': ['turmeric'],
  'chili-powder-200g': ['chilli', 'chili'],
  'cumin-jira-100g': ['cumin', 'jira'],
  'green-chili-250g': ['chilli', 'chili'],
  'deshi-onion-1kg': ['onion'],
  'potato-diamond-1kg': ['potato'],
  'deshi-garlic-1kg': ['garlic'],
  'lemon-hali': ['lemon'],
  'ginger-1kg': ['ginger'],
  'tomato-1kg': ['tomato'],
  'cucumber-1kg': ['cucumber'],
  'eggplant-begun-1kg': ['eggplant', 'begun'],
  'chola-boot-1kg': ['chola', 'boot'],
  'chira-1kg': ['chira', 'rice'],
  'suji-500g': ['suji'],
};

/**
 * The noun an item must name, on top of the core noun.
 *
 * Some catalogue products are a compound of two things — "soybean oil" is
 * oil made of soybeans, and "rice bran oil" is oil made of rice bran.
 * Their core noun is the shared word ("oil"), so an item of a different
 * oil would pass the core-noun gate. The distinguishing noun has to be
 * named as well, or a bottle of canola oil is reported as the price of
 * soybean oil.
 */
export const REQUIRED_NOUNS: Record<string, string[]> = {
  'soybean-oil-5l': ['soyabean'],
  'soybean-oil-1l': ['soyabean'],
  'rice-bran-oil-5l': ['rice bran'],
  'mustard-oil-1l': ['mustard'],
  'atta-2kg': ['atta'],
  'maida-1kg': ['maida'],
  'deshi-moshur-dal-1kg': ['dal'],
  'mug-dal-1kg': ['mug', 'dal'],
  'chinigura-polao-1kg': ['chinigura'],
  'nazirshail-rice-5kg': ['nazirshail'],
  'miniket-rice-5kg': ['miniket'],
  'br28-rice-5kg': ['br28'],
  'mutton-khashi-1kg': ['mutton'],
  'pangas-fish-1kg': ['pangas'],
  'tilapia-fish-1kg': ['tilapia'],
  'rui-fish-1kg': ['rui'],
  // A hilsha is a particular fish, not any fish: the shop shelves rui,
  // pangas and tilapia on the same page.
  'ilish-fish-1kg': ['ilish'],
  'chola-boot-1kg': ['chola'],
  // A duck egg is not a chicken egg: the store sells both, and the brown
  // egg carton would otherwise answer for both products.
  'duck-eggs-12pcs': ['duck'],
  // A sonali is a specific bird, not a broiler: the two sit on the same
  // shelf under different names.
  'sonali-chicken-1kg': ['sonali'],
  // Condensed milk is not milk powder or liquid milk.
  'condensed-milk-397g': ['condensed'],
  // A branded product has to name its kind as well as its brand. Pepsodent
  // sells brushes, paste and mouthwash under the same name, and a brush
  // would otherwise be reported as the price of a 200 g tube.
  'pepsodent-200g': ['toothpaste'],
  // Turmeric is sold as a powder and as a root. "Kacha Holud" is the root,
  // sold loose by the hundred grams, and it is a fifth of the price of
  // the powder the catalogue asks for.
  'turmeric-powder-200g': ['powder'],
  'chili-powder-200g': ['powder'],
  // The catalogue means the masala flavour, and Maggi sells a dozen
  // flavours under the one brand: Hot&Spicy Blast, Fried Chicken, Thai
  // Soup. They are the same price per pack and the same shape, so nothing
  // but the flavour word tells them apart — and the wrong flavour is
  // published as the price of the one the catalogue asks for.
  'maggi-noodles-8pack': ['masala'],
};

/**
 * Nouns that name a *form* or a *brand* rather than a kind of product.
 *
 * "Powder" says how a product is milled, not what it is, so "Aci Pure
 * Turmeric Powder" is turmeric powder and not a milk powder. "Aci" is a
 * brand that sells half the shop, so its presence says nothing about the
 * kind of product either. Only a noun that names a genuine product category
 * — rice, dal, fish, egg, tea — can turn an item into a combination of two
 * products.
 */
export const GENERIC_CORE_NOUNS = new Set([
  'powder',
  'flour',
  'aci',
  'vim',
  'harpic',
  'savlon',
  'lifebuoy',
  'pepsodent',
  'bashundhara',
  'nescafe',
  'maggi',
  'aerosol',
  'toilet',
  'antiseptic',
  'soap',
  'toothpaste',
  'tissue',
  'dishwash',
  'detergent',
]);

/**
 * Words that rule an item out only for the products they distinguish.
 *
 * Some words are part of two different products' names, so they cannot be
 * ruled out for the whole catalogue. "Paste" is tomato paste to a shopper
 * looking for tomatoes and *toothpaste* to one looking for a tube of
 * Pepsodent; "masala" is a different product from plain rice; "noodles" is
 * a different product from the pack of instant something else the shop
 * stocks beside it.
 *
 * A global exclusion list would have ruled out the very item we want, which
 * is how a real tube of toothpaste came to be reported as the price of a
 * Pepsodent brush.
 */
export const PRODUCT_EXCLUSION_WORDS: Record<string, string[]> = {
  'tomato-1kg': ['paste', 'ketchup', 'sauce'],
  'eggplant-begun-1kg': ['paste', 'ketchup', 'sauce', 'bhaja'],
  'chili-powder-200g': ['sauce', 'paste'],
  'turmeric-powder-200g': ['paste', 'ketchup', 'sauce'],
  'chola-boot-1kg': ['soup'],
  'br28-rice-5kg': ['masala', 'spice', 'curry', 'biryani'],
  'chinigura-polao-1kg': ['masala', 'spice', 'curry', 'biryani'],
  'miniket-rice-5kg': ['masala', 'spice', 'curry', 'biryani'],
  'nazirshail-rice-5kg': ['masala', 'spice', 'curry', 'biryani'],
  'refined-sugar-1kg': ['masala', 'spice', 'curry', 'biryani'],
  'energy-biscuit-pack': ['noodles'],
  'nescafe-coffee-100g': ['noodles', 'sachet'],
  'maggi-noodles-8pack': ['sachet', 'coffee'],
};

/**
 * Does the name state a *promotional bundle* rather than a single pack?
 *
 * A shop card that says "Buy 2 Get 248gm Free" is quoting the price of
 * two packs and a gift, not the price of one pack. The name may name the
 * single pack's own weight as well — "Maggi Masala Noodles 496gm (Buy2
 * Get248gm Free)" does — so the size check cannot rule it out on its own.
 *
 * Only a *promotion* counts. A product whose own name is a bundle — the
 * catalogue's "Olympic Energy Plus Biscuit Family Pack" and its "3 pcs
 * bundle" of soap — is a single pack of a certain size, and the words
 * "family pack" and "bundle" on their own say nothing about the price.
 *
 * The words are written run together by the shop ("Buy2", "Get248gm
 * Free"), so they are matched as a plain substring rather than as whole
 * words — and the shop capitalises the first word, so the match has to
 * ignore case.
 */
export function statesBundleOffer(text: string): boolean {
  return (
    /buy\s*\d/i.test(text) ||
    /get\s*\d+\s*\w*\s*free/i.test(text) ||
    /\b\d+\s*free\b/i.test(text) ||
    /free\s*pack/i.test(text) ||
    // The gift may be named before the word "free" — "2 pack free" — so
    // the count and the container word have to be allowed between.
    /\b\d+\s*(?:pack|packs|pcs|pieces?|bottle|bottles|kg|gm|g)\s+free\b/i.test(
      text,
    )
  );
}

/**
 * The core nouns of every product in the catalogue, mapped to the products
 * that own them.
 */
export const CORE_NOUN_INDEX: Map<string, Set<string>> = (() => {
  const index = new Map<string, Set<string>>();
  for (const [productId, nouns] of Object.entries(CORE_NOUNS)) {
    for (const noun of nouns) {
      let owners = index.get(noun);
      if (!owners) {
        owners = new Set<string>();
        index.set(noun, owners);
      }
      owners.add(productId);
    }
  }
  return index;
})();

/**
 * The storefront's own spelling of a catalogue word.
 *
 * The catalogue says "moshur" and the shops say "musur"; the catalogue says
 * "ilish" and the shops say "hilsha". A search built only from the
 * catalogue's words finds nothing, and a search built only from the
 * storefront's words finds nothing in the catalogue's vocabulary. Each
 * keyword therefore carries the storefront's own spelling alongside it, and
 * both are tried.
 */
export const STORE_SPELLINGS: Record<string, string[]> = {
  moshur: ['musur dal', 'musur', 'mashoor', 'red lentil', 'masoor'],
  masoor: ['musur dal', 'musur', 'mashoor', 'red lentil'],
  lentil: ['musur dal', 'musur', 'red lentil'],
  daal: ['dal', 'musur dal', 'musur'],
  dal: ['musur dal', 'musur', 'lentil'],
  // The storefront spells mug dal with a doubled "o".
  mug: ['mug dal', 'moogh dal', 'moogh', 'mug'],
  moong: ['moogh dal', 'mug dal', 'moogh'],
  'mug dal': ['mug dal', 'moogh dal'],
  chini: ['sugar', 'chini', 'white sugar', 'refined sugar'],
  sugar: ['sugar', 'chini'],
  dim: ['egg', 'eggs'],
  'lal dim': ['brown egg', 'egg'],
  'brown egg': ['brown egg', 'egg'],
  egg: ['egg', 'eggs'],
  eggs: ['egg', 'eggs'],
  goru: ['beef', 'boneless beef', 'beef bone'],
  'gorur mangsho': ['beef'],
  beef: ['beef'],
  murgi: ['broiler chicken', 'chicken', 'broiler'],
  broiler: ['broiler chicken', 'broiler', 'chicken'],
  chicken: ['chicken'],
  soyabean: ['soyabean', 'soybean'],
  soybean: ['soyabean', 'soybean'],
  rice: ['rice'],
  chal: ['rice'],
  chaal: ['rice'],
  miniket: ['miniket'],
  nazirshail: ['nazirshail'],
  // The shelf writes the grade with a space: "BR 28 Rice Loose Kg". A
  // whole-word test for "br28" finds nothing there, so the spaced form
  // has to count too.
  br28: ['br28', 'br 28'],
  chinigura: ['chinigura'],
  atta: ['atta', 'flour'],
  ata: ['atta', 'flour'],
  maida: ['maida', 'flour'],
  tea: ['tea'],
  milk: ['milk'],
  salt: ['salt'],
  // The shelf writes the paste as two words — "Tooth Paste" — where the
  // catalogue writes it as one. A brand check on "pepsodent" alone would
  // let a Pepsodent brush through, so the kind of thing has to be named
  // too, and it is spelled both ways on the shelf.
  toothpaste: ['toothpaste', 'tooth paste', 'tooth-paste'],
  'tooth paste': ['toothpaste', 'tooth paste', 'tooth-paste'],
  'green chili': ['green chili', 'green chilli', 'green chili local'],
  'green chilli': ['green chili', 'green chilli', 'green chili local'],
  chili: ['chilli', 'chili'],
  chilli: ['chilli', 'chili'],
  fish: ['fish'],
  ginger: ['ginger'],
  tomato: ['tomato'],
  // The shops spell hilsha three ways, and only one of them is the
  // catalogue's word.
  ilish: ['hilsha', 'hilsa', 'ilish'],
  hilsha: ['hilsha', 'ilish'],
  hilsa: ['hilsha', 'ilish'],
  // The shops shelve the pangas as "pangash".
  pangas: ['pangas', 'pangash'],
  pangash: ['pangash', 'pangas'],
  // The shops shelve the rui as "rui" and "rohi".
  rui: ['rui', 'rohi'],
  rohi: ['rohi', 'rui'],
};

/**
 * Rewrite a search URL to use the storefront's own spelling of a word.
 *
 * The catalogue calls the fish "ilish" and the shops shelve it as "hilsha".
 * A search for "ilish fish" on Shwapno returns only the 400-499 gm pack,
 * while a search for "hilsha fish" returns the 1 kg one — the two spellings
 * are indexed as different products. When the first search finds nothing, the
 * scraper retries with the spelling the shop actually uses.
 *
 * The query is only rewritten if the storefront's spelling is genuinely
 * different from the word already in the URL; a URL that already says
 * "hilsha" is left alone.
 */
export function rewriteQuerySpelling(
  url: string,
  keyword: string,
  spelling: string,
): string | null {
  const escapedKeyword = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const keywordPattern = new RegExp(
    `(^|[^a-z0-9])${escapedKeyword}([^a-z0-9]|$)`,
    'i',
  );
  if (!keywordPattern.test(url)) return null;

  // The spelling is written the way the URL already writes its words: the
  // catalogue's URLs spell a space as "%20", so a two-word spelling has to
  // be encoded the same way. Left as a raw space it would produce a URL
  // the browser cannot resolve.
  const encoded = spelling.replace(/\s+/g, '%20');

  // A spelling that is itself two words already carries the word that
  // follows the keyword in the URL: "musur dal" for the catalogue's
  // "moshur dal". Replacing only the first word would leave the query
  // saying "musur dal dal", which no shelf answers. So the trailing word
  // is replaced along with it.
  const spellingWords = spelling.toLowerCase().split(/\s+/).filter(Boolean);
  const trailingWord =
    spellingWords.length > 1 ? spellingWords[spellingWords.length - 1] : null;

  const pattern = trailingWord
    ? new RegExp(
        `(^|[^a-z0-9])${escapedKeyword}([^a-z0-9])${trailingWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`,
        'i',
      )
    : new RegExp(
        `(^|[^a-z0-9])${escapedKeyword}([^a-z0-9]|$)`,
        'i',
      );

  const rewritten = url.replace(
    pattern,
    trailingWord
      ? (_match, before: string, _sep: string, after: string) =>
          `${before}${encoded}${after}`
      : (_match, before: string, after: string) => `${before}${encoded}${after}`,
  );
  return rewritten === url ? null : rewritten;
}

/**
 * The alternative search URLs worth trying for a product.
 *
 * Each keyword that the storefront spells differently contributes one
 * alternative: "ilish fish" becomes "hilsha fish". The list is capped so a
 * product with many keywords does not turn into a crawl.
 */
export function alternativeSearchUrls(
  url: string,
  keywords: string[],
  limit = 3,
): string[] {
  const seen = new Set<string>([url]);
  const alternatives: string[] = [];

  for (const keyword of keywords) {
    const term = keyword.toLowerCase().trim();
    if (!term || term.length < 3) continue;
    const spellings = STORE_SPELLINGS[term];
    if (!spellings) continue;

    for (const spelling of spellings) {
      if (spelling.toLowerCase() === term) continue;
      const rewritten = rewriteQuerySpelling(url, term, spelling);
      if (!rewritten || seen.has(rewritten)) continue;
      seen.add(rewritten);
      alternatives.push(rewritten);
      if (alternatives.length >= limit) return alternatives;
    }
  }

  return alternatives;
}

/**
 * A noun together with the storefront's own spellings of it.
 *
 * The catalogue calls the fish "ilish" and the shops shelve it as "hilsha",
 * and the two are indexed as separate products. A check that insists on the
 * catalogue's word alone would rule out the one card that is the product we
 * want, so the word the shop actually prints has to count too.
 */
export function nounWithSpellings(noun: string): string[] {
  const term = noun.toLowerCase().trim();
  if (!term) return [];
  const spellings = STORE_SPELLINGS[term] ?? [];
  const all = [term, ...spellings.map((sp) => sp.toLowerCase().trim())];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const word of all) {
    if (!word || seen.has(word)) continue;
    seen.add(word);
    out.push(word);
  }
  return out;
}

/**
 * Does the name mention the noun, in the catalogue's spelling or in any of
 * the storefront's own?
 *
 * A check that insists on the catalogue's word alone would rule out the
 * very card that is the product we want: the catalogue calls the fish
 * "ilish" and the shelf labels it "hilsha", and it calls the dal "moshur"
 * and the shelf labels it "Musur Dal".
 */
export function mentionsNoun(text: string, noun: string): boolean {
  return nounWithSpellings(noun).some((spelling) => mentionsTerm(text, spelling));
}

/**
 * Scale a price quoted for one pack onto the pack the catalogue wants.
 *
 * A storefront quotes the price of the pack it actually sells. Meena Bazar
 * shelves "Onion Local Bulk Regular" as a 500 g bag for ৳30.50, and the
 * catalogue wants the price of a kilo — so the quoted ৳30.50 has to become
 * ৳61.00 before it can be compared with a kilo of onions anywhere else.
 * Storing the ৳30.50 as the price of a kilo is how a kilogram of onions ends
 * up listed at a third of the going rate.
 *
 * The size is read from the storefront's own `Unit` field ("500g", "250g",
 * "1kg") or from a size stated in the item's name. A price is only scaled
 * when the two sizes are in the same dimension — a weight scaled onto a
 * weight, a volume onto a volume — and never when the sizes already agree.
 *
 * The scale works in both directions, because both situations occur. A
 * kilo of chillies quoted at ৳380 a kilo is ৳95 for the 250 g the
 * catalogue asks for, and a 500 g bag of onions quoted at ৳30.50 is ৳61
 * for the kilo. Only a price quoted for a size in a *different* dimension
 * is left alone, because guessing at that arithmetic would be worse than
 * reporting what the shop actually said.
 */
export function scalePriceToPack(
  price: number,
  itemSize: { qty: number; unit: string } | null,
  wantedSize: { qty: number; unit: string },
): number {
  if (!itemSize || !Number.isFinite(price) || price <= 0) return price;
  if (!itemSize.qty || !itemSize.unit) return price;
  if (!wantedSize.qty || !wantedSize.unit) return price;
  if (itemSize.unit !== wantedSize.unit) return price;
  if (itemSize.qty === wantedSize.qty) return price;

  return price * (wantedSize.qty / itemSize.qty);
}

/**
 * Read a storefront's own size spelling into a quantity and a unit.
 *
 * The unit is reduced to one per dimension — grams for weight, millilitres
 * for volume, pieces for counts — so that "1kg" and "1000gm" are the same
 * size and a kilo can be compared with a 500 g bag.
 */
export function parseStorefrontSize(
  text: string | undefined | null,
): { qty: number; unit: string } | null {
  if (!text) return null;
  const match = String(text).match(
    /(\d+(?:\.\d+)?)\s*(kgs|kg|gms|gm|g|ltr|litre|liters|l|ml|dozen|doz|pieces|piece|pcs|pc)/i,
  );
  if (!match) return null;

  const qty = Number(match[1]);
  if (!Number.isFinite(qty) || qty <= 0) return null;

  const spelling = match[2].toLowerCase();
  let unit: string;
  let scale = 1;
  if (spelling.startsWith('kg') || spelling.startsWith('g')) {
    unit = 'g';
    scale = spelling.startsWith('kg') ? 1000 : 1;
  } else if (spelling.startsWith('ml') || spelling === 'l' || spelling.startsWith('ltr') || spelling.startsWith('litre') || spelling.startsWith('liter')) {
    unit = 'ml';
    scale = spelling === 'l' || spelling.startsWith('ltr') || spelling.startsWith('litre') || spelling.startsWith('liter') ? 1000 : 1;
  } else if (spelling.startsWith('doz')) {
    unit = 'pcs';
    scale = 12;
  } else {
    unit = 'pcs';
  }

  return { qty: qty * scale, unit };
}

/**
 * Read a storefront's "one piece" spelling.
 *
 * A shop that sells fruit by the piece says "EACH" or "PCS" in its unit
 * field, and the price it quotes is for that one piece. The catalogue may
 * want several of them — a hali of lemons is four — so the piece has to
 * be counted before the price can be scaled onto the catalogue's pack.
 *
 * A word that carries a number is not a bare piece count: "12pcs" is
 * twelve pieces, and `parseStorefrontSize` reads it as such.
 */
export function parsePieceCount(
  text: string | undefined | null,
): { qty: number; unit: string } | null {
  if (!text) return null;
  const trimmed = String(text).trim().toLowerCase();
  if (!/^(each|pcs|pc|piece|pieces|pkt|packet)s?$/.test(trimmed)) return null;
  return { qty: 1, unit: 'pcs' };
}

/**
 * The number of *separate* pieces the catalogue is asking for, if it is
 * asking for a count of pieces at all.
 *
 * A catalogue pack of "4 pcs (1 hali)" is four individual lemons: the shop
 * sells them one at a time, and the price it quotes for one has to be
 * multiplied by four.
 *
 * A pack of "12 pcs (1 doz)" is a dozen eggs sold together, and "3 pcs
 * bundle" is three bars of soap sold together. The shop quotes the price
 * of the whole pack for those, and multiplying it by the count would
 * publish twelve times the price of a dozen eggs.
 *
 * The word "bundle" and the word "doz" are what say so, and they are the
 * only difference between the two kinds of pack.
 */
export function separatePieceCount(packLabel?: string | null): number {
  if (!packLabel) return 0;
  const text = String(packLabel).toLowerCase();
  if (/\bbundle\b|\bdoz\b|\bdozen\b|\bbox\b/.test(text)) return 0;

  const count = /(\d+)\s*(?:pcs?|pieces?)\b/.exec(text);
  if (!count) return 0;
  const qty = Number(count[1]);
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  return qty;
}

/**
 * Products whose *name* carries the brand, and which therefore have to be
 * that brand.
 *
 * A catalogue entry like "ACI Aerosol Mosquito Spray 475ml" is not any
 * aerosol spray — the shops also stock Godrej Hit in the same 475 ml
 * bottle for a different price, and the two were being confused. When the
 * product's own name says which brand it is, an item of another brand is a
 * different product and is ruled out.
 *
 * "ACI Savlon / Dettol" is left out: the catalogue genuinely means either
 * brand there, so naming only one of them is still the right product.
 */
export const BRAND_IN_NAME: Record<string, string[]> = {
  'aci-aerosol-475ml': ['aci'],
  'aarong-butter-200g': ['aarong'],
  // A 100 g jar of coffee is a Nescafe jar, not any jar of coffee: the
  // shop shelves Moccona and Davidoff 100 g jars beside it, at three times
  // the price, and either would otherwise be reported as the price of the
  // catalogue's product.
  'nescafe-coffee-100g': ['nescafe'],
  // The catalogue means this specific paste, not toothpaste in general. The
  // shop sells Pepsodent brushes under the same brand, and a brush is not
  // a 200 g tube.
  'pepsodent-200g': ['pepsodent'],
  // The catalogue means Maggi, not instant noodles in general — the shop
  // stocks Chopstick and Sedaap noodles at a different price per pack.
  'maggi-noodles-8pack': ['maggi'],
  // The catalogue names the brand inside the product's own name, and "tea"
  // alone is not enough: the shop shelves Halda Valley, Lipton and Tapash
  // black tea at the same 400 g size, and any of them would be published as
  // the price of Ispahani Mirzapore.
  'ispahani-tea-400g': ['ispahani'],
};

/**
 * Does the text contain the term as a whole word?
 *
 * A plain substring test lets short keywords match inside longer words —
 * "chini" (sugar) matches "chinigura" (rice), which would report a bag of
 * rice as the price of sugar. Word boundaries keep the two apart.
 */
export function containsWord(text: string, term: string): boolean {
  if (!term) return false;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(text);
}

/**
 * Does the item name the term, allowing for the storefront's run-together
 * spelling?
 *
 * The storefront writes a lot of names with the words jammed together —
 * "AciNutrilifeRiceBranOil5ltr" is "Rice Bran Oil" — so a whole-word test
 * misses the term even though it is plainly there. A term is therefore also
 * looked for as its run-together form.
 *
 * The run-together form has to be careful about what follows it. A plain
 * substring test reads "chini" out of "chinigura" and reports a bag of
 * rice as the price of sugar — which is the very mistake the core-noun
 * gate exists to prevent. The storefront capitalises every word of a
 * run-together name ("MusurDal", "RiceBranOil"), so a capital letter after
 * the term means another word begins there, while a lower-case letter
 * means the term sits inside a longer word and is not the word we meant.
 *
 * A single trailing "s" is the one exception to that rule, because it is
 * a plural and not another word: the catalogue says "egg" and the shelf
 * says "Brown Eggs", and the two are the same product. The plural is
 * tried alongside the singular.
 */
export function mentionsTerm(text: string, term: string): boolean {
  if (containsWord(text, term)) return true;
  if (/s$/.test(term) && containsWord(text, term.slice(0, -1))) return true;

  const squashed = term.replace(/\s+/g, '').toLowerCase();
  if (squashed.length < 4) return false;

  const haystack = text.toLowerCase();
  let index = haystack.indexOf(squashed);
  while (index !== -1) {
    // The character after the term is read from the original text, so its
    // capitalisation is still intact.
    const next = text[index + squashed.length];
    if (next === undefined || !/[a-z]/.test(next)) return true;
    // A plural of the term — "Eggs" for "Egg" — is the same word, and the
    // "s" is a lower-case letter, so it is allowed here.
    if (next === 's') return true;
    index = haystack.indexOf(squashed, index + 1);
  }
  return false;
}

/**
 * Does the item name our noun together with a noun from another product?
 *
 * "Cp Chicken Chilli Nuggets" says "chilli", which is what we are looking
 * for, but it says "chicken" too, and that makes it a chicken snack. A
 * noun is another product's noun only when every product that owns it is a
 * different one — "green" is owned by no product, and "chicken" is owned
 * by the chicken products, neither of which is the chilli. A noun that
 * names a form or a brand rather than a kind of product never counts.
 */
export function namesAnotherProductAlongside(
  text: string,
  wantedNouns: string[],
  productId: string,
): boolean {
  // A noun that is part of one of our own nouns is not another product's
  // noun: "rice bran oil" says "rice", but so does "rice bran", and the
  // item is the rice-bran oil we asked for.
  const ownNouns = [...wantedNouns, ...(REQUIRED_NOUNS[productId] ?? [])];

  for (const [noun, owners] of CORE_NOUN_INDEX) {
    if (wantedNouns.includes(noun)) continue;
    if (GENERIC_CORE_NOUNS.has(noun)) continue;
    if (ownNouns.some((own) => own.includes(noun) && own !== noun)) continue;
    if (!mentionsTerm(text, noun)) continue;

    // Every product that owns this noun is a different product from the
    // one we are looking for, so the noun names another product.
    let allOtherProducts = true;
    for (const owner of owners) {
      if (owner === productId) {
        allOtherProducts = false;
        break;
      }
    }
    if (allOtherProducts) return true;
  }
  return false;
}
