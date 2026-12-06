/**
 * Guard the Meena Bazar product matcher.
 *
 * The store puts neighbouring products on one page, so the matcher has to
 * tell them apart. The catalogue's seed prices were captured by hand, and
 * two of them were captured from the wrong shelf:
 *
 *   br28-rice-5kg     -> ACI PURE FORTIFIED JEERASHAIL RICE 5KG
 *                         (cumin-flavoured rice, not BR-28)
 *   soybean-oil-1l   -> AKIJ ESSENTIAL MUSTARD OIL 1LTR
 *                         (mustard oil, not soybean oil)
 *
 * Both would publish a price and a link to an unrelated product, which is
 * worse than publishing nothing. The matcher has to reject them.
 *
 * The match objects are built the same way `sync.ts` builds them, from the
 * real catalogue, so the guard cannot drift away from what the sync does.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { scoreProduct } from '../server/scrapers/meenabazar';
import { meenaBazarCoreNouns } from '../server/scrapers/meenabazar';
import { declaredPackSizes } from '../server/scrapers/meenabazar';
import { pickMeenaBazarCandidate } from '../server/scrapers/meenabazar';
import { packSizeToken, splitBrandTerms, brandTermsOnly } from '../server/sync';
import { isDefinitiveMiss } from '../server/sync';
import {
  parsePieceCount,
  scalePriceToPack,
  separatePieceCount,
  statesBundleOffer,
} from '../server/scrapers/product-nouns';
import { ProductMatch, extractProduct } from '../server/scrapers/extract';
import { applyStorePrice, retireStoreOffer } from '../server/db';
import { Product } from '../server/types';

interface CatalogueProduct {
  id: string;
  nameEn: string;
  nameBn: string;
  brandEn: string;
  brandBn: string;
  packLabelEn: string;
  searchKeywords: string[];
  unitQuantity: number;
  unitBaseEn: string;
}

const store = JSON.parse(
  readFileSync(resolve(process.cwd(), 'server/data/store.json'), 'utf8'),
) as { products: CatalogueProduct[] };

const byId = new Map(store.products.map((p) => [p.id, p]));

function matchFor(productId: string): ProductMatch {
  const product = byId.get(productId);
  if (!product) throw new Error(`no such product in the catalogue: ${productId}`);
  return {
    keywords: product.searchKeywords,
    brands: brandTermsOnly(
      splitBrandTerms(product.brandEn, product.brandBn),
      `${product.nameEn} ${product.nameBn}`,
    ),
    packSize: packSizeToken(product as never),
    packLabel: product.packLabelEn,
    coreNouns: meenaBazarCoreNouns(product.id, product.searchKeywords),
    productId: product.id,
  };
}

/**
 * A shelf entry as the Meena Bazar API returns it. `StockQuantity` is
 * deliberately left off so the score reflects the name and pack alone.
 */
function shelfItem(displayName: string, unit: string): Record<string, unknown> {
  return {
    ItemDisplayName: displayName,
    ItemName: displayName,
    ItemSlug: displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    ItemBrandName: '',
    Unit: unit,
    UnitSalesPrice: 100,
    DiscountSalesPrice: 100,
    ItemCode: 'x',
    StockQuantity: 1,
  };
}

interface Expectation {
  productId: string;
  shelf: string;
  unit: string;
  /** 'reject' — the shelf item is a different product and must score -1. */
  verdict: 'reject' | 'accept';
}

const CASES: Expectation[] = [
  // The two seed prices that were captured from the wrong shelf.
  {
    productId: 'br28-rice-5kg',
    shelf: 'ACI PURE FORTIFIED JEERASHAIL RICE 5KG',
    unit: '5kg',
    verdict: 'reject',
  },
  {
    productId: 'soybean-oil-1l',
    shelf: 'AKIJ ESSENTIAL MUSTARD OIL 1LTR',
    unit: '1ltr',
    verdict: 'reject',
  },

  // The shelf's own spelling of the same product. "BR 28" carries a space,
  // so a whole-word test for "br28" finds nothing in it.
  {
    productId: 'br28-rice-5kg',
    shelf: 'TEER BR 28 RICE LOOSE KG',
    unit: '1kg',
    verdict: 'accept',
  },

  // Neighbouring products that share the core noun.
  {
    productId: 'soybean-oil-1l',
    shelf: 'STARSHIP FORTIFIED SOYABEAN OIL PET 5LTR',
    unit: '5ltr',
    verdict: 'reject', // right oil, wrong pack
  },
  {
    productId: 'mustard-oil-1l',
    shelf: 'AKIJ ESSENTIAL MUSTARD OIL 1LTR',
    unit: '1ltr',
    verdict: 'accept',
  },
  {
    productId: 'rice-bran-oil-5l',
    shelf: 'ACI Nutrilife Rice Bran Oil 5ltr',
    unit: '5ltr',
    verdict: 'accept',
  },
  {
    productId: 'chinigura-polao-1kg',
    shelf: 'CHASHI Chinigura Aromatic Rice Pack 1kg',
    unit: '1kg',
    verdict: 'accept',
  },
  {
    productId: 'miniket-rice-5kg',
    shelf: 'TEER Premium Miniket Rice 5kg',
    unit: '5kg',
    verdict: 'accept',
  },

  // A pack's legal weight, written with its tolerance. "397(±)3gm" is
  // three hundred and ninety-seven grams, give or take three — one size,
  // not two. Read naively, the "3gm" looks like a three-gram pack and the
  // card stops matching the 397 g can the catalogue asks for.
  {
    productId: 'condensed-milk-397g',
    shelf: 'Danish Condensed Milk 397(±)3gm',
    unit: 'EACH',
    verdict: 'accept',
  },
  {
    productId: 'condensed-milk-397g',
    shelf: 'Danish Condensed Milk 397(±3)gm',
    unit: 'EACH',
    verdict: 'accept',
  },

  // A 100 g jar of coffee is a Nescafe jar, not any jar of coffee. The
  // shop shelves Moccona and Davidoff 100 g jars beside it, at three times
  // the price, and either would otherwise be published as the price of
  // the catalogue's product.
  {
    productId: 'nescafe-coffee-100g',
    shelf: 'Moccona Classic 8 Dark Roast Coffee Jar 100g',
    unit: 'EACH',
    verdict: 'reject',
  },
  {
    productId: 'nescafe-coffee-100g',
    shelf: 'Davidoff Rich Aroma Coffee -100gm',
    unit: 'EACH',
    verdict: 'reject',
  },
  {
    productId: 'nescafe-coffee-100g',
    shelf: 'Nescafe Classic Jar 25gm',
    unit: 'EACH',
    verdict: 'reject', // right brand, wrong jar
  },

  // Pepsodent sells brushes under the same name, and a brush is not a
  // 200 g tube.
  {
    productId: 'pepsodent-200g',
    shelf: 'Pepsodent Action 123 Medium T Brush',
    unit: 'EACH',
    verdict: 'reject',
  },
  {
    productId: 'pepsodent-200g',
    shelf: 'Pepsodent Max Cavity Protect Tooth Paste 200g',
    unit: 'EACH',
    verdict: 'accept',
  },

  // Turmeric is sold as a powder and as a root. "Kacha Holud" is the root,
  // sold loose by the hundred grams, and it is a fifth of the price of
  // the powder the catalogue asks for.
  {
    productId: 'turmeric-powder-200g',
    shelf: 'Kacha Holud [green Turmeric] Bulk',
    unit: '100g',
    verdict: 'reject',
  },
  {
    productId: 'turmeric-powder-200g',
    shelf: 'Aci Pure Turmeric Powder 200gm',
    unit: 'EACH',
    verdict: 'accept',
  },

  // A sixteen-pack of noodles is not an eight-pack. The shop writes the
  // count run into the piece weight — "16px62g 992G" is sixteen pieces of
  // 62 g — and both cards name a Maggi and name a weight, so only the
  // count tells them apart.
  {
    productId: 'maggi-noodles-8pack',
    shelf: 'MAGGI NOODLES MASALA16PX62G 992G',
    unit: 'EACH',
    verdict: 'reject',
  },
  {
    productId: 'maggi-noodles-8pack',
    shelf: 'Maggi Noodles Masala Blast 8px63g 504gm',
    unit: 'EACH',
    verdict: 'accept',
  },
  {
    productId: 'maggi-noodles-8pack',
    shelf: 'Maggi Masala  Noodles Family Pack -744gm',
    unit: 'EACH',
    verdict: 'reject', // wrong pack
  },

  // Maggi sells a dozen flavours under the one brand, at the same price
  // per pack and the same shape. The catalogue wants the masala one, and
  // nothing but the flavour word tells them apart.
  {
    productId: 'maggi-noodles-8pack',
    shelf: 'MAGGI HOT&SPICY BLAST NOODLES 50.5GX8P 404GM',
    unit: 'EACH',
    verdict: 'reject',
  },
  {
    productId: 'maggi-noodles-8pack',
    shelf: 'Maggi Noodles Chicken Fix 8px63g 504gm',
    unit: 'EACH',
    verdict: 'reject',
  },

  // A promotional card quotes more than one pack, so its price is not the
  // price of a single pack.
  {
    productId: 'maggi-noodles-8pack',
    shelf: 'Maggi Noodles Masala Blast 8px63g 504gm Buy2 Get248gm Free',
    unit: 'EACH',
    verdict: 'reject',
  },

  // A 400 g black tea is not any black tea. The shop shelves Halda Valley,
  // Lipton and Tapash tea at the same size, and one of them was published
  // as the price of Ispahani Mirzapore.
  {
    productId: 'ispahani-tea-400g',
    shelf: 'Halda Vallley Black Tea 400gm',
    unit: 'EACH',
    verdict: 'reject',
  },
  {
    productId: 'ispahani-tea-400g',
    shelf: 'ISPahani Mirzapore Black Tea 400g',
    unit: 'EACH',
    verdict: 'accept',
  },
];

let passed = 0;
let failed = 0;

function check(label: string, actual: unknown, expected: unknown): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    passed++;
    console.log(`  ok   ${label}`);
    return;
  }
  failed++;
  console.log(
    `  FAIL ${label}\n` +
      `         expected ${JSON.stringify(expected)}\n` +
      `         actual   ${JSON.stringify(actual)}`,
  );
}

console.log('');
console.log('  Meena Bazar product matching');
console.log('  ' + '─'.repeat(46));

for (const testCase of CASES) {
  const { score } = scoreProduct(
    shelfItem(testCase.shelf, testCase.unit) as never,
    matchFor(testCase.productId) as never,
  );
  const accepted = score > 0;
  const wantAccepted = testCase.verdict === 'accept';
  const ok = accepted === wantAccepted;

  if (ok) {
    passed++;
    console.log(`  ok   ${testCase.productId} <- ${testCase.shelf} (score ${score})`);
  } else {
    failed++;
    console.log(
      `  FAIL ${testCase.productId} <- ${testCase.shelf}\n` +
        `         expected to be ${testCase.verdict}, but the score was ${score}`,
    );
  }
}

console.log('');
console.log('  retiring a stale offer');
console.log('  ' + '─'.repeat(46));
// A store that was reached and offered products, none of them ours, is a
// definitive answer: the store does not stock the product, so the price we
// were holding belonged to something else and has to go.
check(
  'a store that answered with other products retires the offer',
  isDefinitiveMiss({ error: 'product-cards: no price found', cardsSeen: 20 }),
  true,
);

// A store that rendered no grid at all did not answer. Chaldal's search
// backend returns an empty page for every query, and retiring its prices
// would wipe the catalogue of Chaldal prices every time the backend
// hiccuped.
check(
  'a store that rendered no grid keeps the offer',
  isDefinitiveMiss({ error: 'product-cards: no price found', cardsSeen: 0 }),
  false,
);

// A store that could not be reached at all says nothing.
check(
  'an unreachable store keeps the offer',
  isDefinitiveMiss({ error: 'chaldal: Navigation timeout', cardsSeen: 0 }),
  false,
);

// An unmapped URL was never asked.
check(
  'an unmapped store keeps the offer',
  isDefinitiveMiss({ error: 'unmapped', cardsSeen: 0 }),
  false,
);

console.log('');
console.log('  a price quoted for one piece');
console.log('  ' + '─'.repeat(46));

// The shop sells lemons by the piece and says so in its unit field: "Each"
// means the price it quotes is for one lemon. The catalogue wants a hali —
// four of them — so the piece price has to be counted and scaled, or the
// hali is listed at a quarter of its price.
check(
  '"Each" is read as one piece',
  parsePieceCount('Each'),
  { qty: 1, unit: 'pcs' },
);
check(
  '"EACH" is read as one piece',
  parsePieceCount('EACH'),
  { qty: 1, unit: 'pcs' },
);
// A word that carries a number is not a bare piece count: "12pcs" is
// twelve pieces and `parseStorefrontSize` reads it as such.
check(
  '"12pcs" is not a bare piece count',
  parsePieceCount('12pcs'),
  null,
);
check(
  '"1kg" is not a bare piece count',
  parsePieceCount('1kg'),
  null,
);

// A count of pieces is not always a count of *separate* pieces. A hali of
// lemons is four loose pieces; a dozen of eggs and a three-piece bundle of
// soap are sold together, and the shop quotes the price of the whole pack.
check(
  'a hali of four lemons is four separate pieces',
  separatePieceCount('4 pcs (1 hali)'),
  4,
);
check(
  'a dozen of eggs is not separate pieces',
  separatePieceCount('12 pcs (1 doz)'),
  0,
);
check(
  'a bundle of soap is not separate pieces',
  separatePieceCount('3 pcs bundle'),
  0,
);
check(
  'a pack of weights is not a count of pieces',
  separatePieceCount('1 kg pack'),
  0,
);
check(
  'a label with no pieces counts none',
  separatePieceCount('397 g can'),
  0,
);

// The scaling has to be wired into the scrape, not just available: the
// shelf says "Each" and quotes ৳11 for one lemon, and the catalogue wants
// a hali of four, so the published price is ৳44 and not ৳11.
const lemonShelf = [
  {
    ...shelfItem('Lemon Local Pcs', 'Each'),
    DiscountSalesPrice: 11,
    UnitSalesPrice: 11,
  },
];
const lemonResult = pickMeenaBazarCandidate(
  lemonShelf as never,
  matchFor('lemon-hali') as never,
);
check(
  'a lemon quoted per piece is scaled onto the four-piece hali',
  lemonResult.result?.price,
  44,
);

// A dozen of eggs is sold together, so the shop's "EACH" unit means the
// dozen and not one egg. "Farm Fresh Paragon Brown Egg 12pcs" is ৳205 for
// the dozen, and the catalogue asks for a dozen, so the price is ৳205 —
// multiplying it by twelve would publish ৳2460.
const eggShelf = [
  {
    ...shelfItem('Farm Fresh Paragon Brown Egg 12pcs', 'EACH'),
    DiscountSalesPrice: 205,
    UnitSalesPrice: 205,
  },
];
const eggResult = pickMeenaBazarCandidate(
  eggShelf as never,
  matchFor('brown-eggs-12pcs') as never,
);
check(
  'a dozen of eggs is not multiplied by its own count',
  eggResult.result?.price,
  205,
);

console.log('');
console.log('  a promotional card');
console.log('  ' + '─'.repeat(46));

// A bundle card quotes the price of more than one pack, so its price is
// not the price of the single pack the catalogue asks for.
check(
  'a buy-two-get-one card is a bundle offer',
  statesBundleOffer('Maggi Noodles Masala Blast 8px63g 504gm Buy2 Get248gm Free'),
  true,
);
check(
  'a "2 pack free" card is a bundle offer',
  statesBundleOffer('Rice 5kg 2 pack free'),
  true,
);
check(
  'an ordinary card is not a bundle offer',
  statesBundleOffer('Maggi Noodles Masala Blast 8px63g 504gm'),
  false,
);
// A catalogue product whose own name says "family pack" is not a
// promotional bundle — it is the product.
check(
  'a family pack named in the catalogue is not a bundle offer',
  statesBundleOffer('Olympic Energy Plus Biscuit Family Pack'),
  false,
);

console.log('');
console.log('  a pack weight written with its tolerance');
console.log('  ' + '─'.repeat(46));
check(
  '"397(±)3gm" declares one 397 g pack',
  declaredPackSizes('Danish Condensed Milk 397(±)3gm'),
  [{ qty: 397, unit: 'g' }],
);
check(
  '"397(±3)gm" declares one 397 g pack',
  declaredPackSizes('Danish Condensed Milk 397(±3)gm'),
  [{ qty: 397, unit: 'g' }],
);
check(
  '"500(±5)g" declares one 500 g pack',
  declaredPackSizes('Rice 500(±5)g'),
  [{ qty: 500, unit: 'g' }],
);

console.log('');
console.log('  the shelf card as the browser sees it');
console.log('  ' + '─'.repeat(46));

/**
 * The card extractor runs inside the browser, so its behaviour cannot be
 * checked by calling a function — the code has to be handed a page and read
 * back what it made of it. The markup below is the shape Shwapno renders,
 * reduced to what the extractor reads.
 */
const CARD_MARKUP = `
  <ul>
    <li class="product-box">
      <div class="product-box-title">Danish Condensed Milk 397(&plusmn;)3gm</div>
      <div class="product-price"><span class="active-price">105</span></div>
    </li>
    <li class="product-box">
      <div class="product-box-title">No.1 Sweetened Condensed Milk 400gm</div>
      <div class="product-price"><span class="active-price">120</span></div>
    </li>
  </ul>
`;

/**
 * A multi-pack card. The shop writes the count run into the piece weight
 * — "8px63g 504gm" is eight pieces of 63 g, 504 g in total — and the
 * sixteen-pack that sits beside it looks just as much like the product.
 */
const PACK_MARKUP = `
  <ul>
    <li class="product-box">
      <div class="product-box-title">Maggi Noodles Masala Blast 8px63g 504gm</div>
      <div class="product-price"><span class="active-price">252</span></div>
    </li>
    <li class="product-box">
      <div class="product-box-title">MAGGI NOODLES MASALA16PX62G 992G</div>
      <div class="product-price"><span class="active-price">500</span></div>
    </li>
  </ul>
`;

/**
 * A card that quotes a price for one piece. This is the shape Shwapno
 * renders for fruit: "৳10 Per Piece" beside a title that names no count at
 * all. The catalogue wants four lemons, so the price of the one has to be
 * multiplied by four.
 */
const PIECE_MARKUP = `
  <ul>
    <li class="product-box">
      <div class="product-box-title">Kagzi (Lemon)</div>
      <div class="product-price">
        <span class="active-price">৳10</span>
        <span class="whitespace-nowrap text-[9px]">&nbsp; Per Piece</span>
      </div>
    </li>
  </ul>
`;

/**
 * A promotional card on its own. The bundle names the size of a *single*
 * pack, so the size check passes and only the promotion itself rules the
 * card out. It is alone on the page on purpose: put beside a plain card
 * it would lose the tie-break anyway, and the guard would prove nothing.
 */
const BUNDLE_MARKUP = `
  <ul>
    <li class="product-box">
      <div class="product-box-title">Maggi Noodles Masala Blast 8px63g 504gm Buy2 Get248gm Free</div>
      <div class="product-price"><span class="active-price">504</span></div>
    </li>
  </ul>
`;

async function domCardCheck(): Promise<void> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(
      `<html><body><ul>${CARD_MARKUP}</ul></body></html>`,
    );
    // The extractor only trusts a page whose URL looks like a search
    // results page, so the URL has to say so.
    await page.goto('data:text/html,<html><body></body></html>');
    await page.setContent(
      `<html><body><ul>${CARD_MARKUP}</ul></body></html>`,
    );

    const result = await extractProduct(
      page,
      'https://www.shwapno.com/search?q=condensed%20milk',
      null,
      matchFor('condensed-milk-397g'),
    );

    check(
      'the 397 g card is found despite its tolerance',
      result.price,
      105,
    );
    check(
      'the page is reported as having held a grid',
      result.cardsSeen,
      2,
    );

    // The sixteen-pack of noodles must not be published as the price of
    // the eight-pack the catalogue asks for.
    await page.setContent(
      `<html><body><ul>${PACK_MARKUP}</ul></body></html>`,
    );

    const packResult = await extractProduct(
      page,
      'https://www.shwapno.com/search?q=maggi%20noodles',
      null,
      matchFor('maggi-noodles-8pack'),
    );

    check(
      'the eight-pack is the one that is published',
      packResult.price,
      252,
    );

    // A bundle card quotes the price of two packs and a gift. It names the
    // size of a single pack, so only the promotion itself rules it out.
    await page.setContent(
      `<html><body><ul>${BUNDLE_MARKUP}</ul></body></html>`,
    );

    const bundleResult = await extractProduct(
      page,
      'https://www.shwapno.com/search?q=maggi%20noodles',
      null,
      matchFor('maggi-noodles-8pack'),
    );

    check(
      'the bundle card is not published as the price of one pack',
      bundleResult.price,
      null,
    );

    // A card that quotes the price of one piece, with the catalogue asking
    // for four of them.
    await page.setContent(
      `<html><body><ul>${PIECE_MARKUP}</ul></body></html>`,
    );

    const pieceResult = await extractProduct(
      page,
      'https://www.shwapno.com/search?q=kagzi%20lemon',
      null,
      matchFor('lemon-hali'),
    );

    check(
      'a price quoted per piece is scaled onto the catalogue\'s four lemons',
      pieceResult.price,
      40,
    );
  } finally {
    await browser.close();
  }
}

await domCardCheck();

console.log('');
console.log('  a retired offer comes back when the store stocks it again');
console.log('  ' + '─'.repeat(46));

/**
 * A retirement removes the store's offer, because the price we were holding
 * belonged to a different product. A store that later stocks the product
 * again must be able to say so — otherwise the retirement would be permanent
 * and the store's price would never come back.
 */
const product = {
  platformPrices: [
    {
      platformId: 'shwapno',
      price: 999,
      stock: 'in_stock',
      deliveryTimeEn: '2–3 hrs',
      deliveryTimeBn: '২–৩ ঘণ্টা',
      productUrl: 'https://www.shwapno.com/search?q=condensed%20milk',
      lastUpdatedMinsAgo: 0,
    },
  ],
} as unknown as Product;

check(
  'the stale offer is retired',
  retireStoreOffer(product, 'shwapno').retired,
  true,
);
check(
  'the retired offer is gone',
  product.platformPrices.length,
  0,
);

check(
  'a fresh scrape is accepted',
  applyStorePrice(product, 'shwapno', {
    price: 105,
    inStock: true,
    url: 'https://www.shwapno.com/search?q=condensed%20milk',
  }).applied,
  true,
);
check(
  'the offer is back, with the store\'s own price',
  product.platformPrices.map((p) => [p.platformId, p.price]),
  [['shwapno', 105]],
);
check(
  'the restored offer carries a delivery time',
  product.platformPrices[0].deliveryTimeEn,
  '2–3 hrs',
);
check(
  'the restored offer carries a Bengali delivery time',
  product.platformPrices[0].deliveryTimeBn,
  '২–৩ ঘণ্টা',
);
check(
  'a price of zero is never written',
  applyStorePrice(product, 'shwapno', {
    price: 0,
    inStock: true,
    url: 'https://www.shwapno.com/search?q=condensed%20milk',
  }).applied,
  false,
);

console.log('');
if (failed > 0) {
  console.error(
    `  ${failed} check(s) failed — a price would be published for the wrong product.\n`,
  );
  process.exit(1);
}
console.log(`  ${passed} checks passed.`);
console.log('');
