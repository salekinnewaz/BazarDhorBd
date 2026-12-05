/**
 * Generates `server/url-map.json` from the bundled product catalog.
 *
 * Run with:  npx tsx server/generate-url-map.ts
 *
 * Store URLs are intentionally left empty — a direct product page URL has to be
 * pasted in by a human. Until then the scrapers log `unmapped` and the
 * sync preserves the previous price rather than inventing one.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Product } from '../src/types';
import { INITIAL_PRODUCTS } from '../src/data/products';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * TCB commodity names differ from retail product names, so map explicitly.
 *
 * The first entry of each list is the spelling as it appears in the TCB
 * bulletin. The PDF's text layer displaces the vowel sign of a conjunct to
 * the end of the word ("রসুন" comes out as "রসু ি") and writes some names
 * differently altogether ("চিনি" appears as "সিঁ য়াি"), so the bulletin
 * spelling has to be listed for the match to succeed. The readable name
 * follows as a fallback for bulletins that spell it the usual way.
 *
 * A commodity that the bulletin does not carry simply never matches, and the
 * sync keeps the previous rate for it — which is the correct outcome.
 */
const TCB_KEYWORD_OVERRIDES: Record<string, string[]> = {
  // The bulletin lists several grades of rice, so each product is pointed at
  // the grade it actually is. Pointing all three aromatic rices at one row
  // would report the price of polao rice as the price of Miniket.
  'miniket-rice-5kg': ['চাল িরু (সমসিল্য কট )', 'চাল'],
  'nazirshail-rice-5kg': ['চাল িরু (িাসির)', 'চাল'],
  'chinigura-polao-1kg': ['চাল সু গন্ধ ী (প ালাও)', 'চাল'],
  'br28-rice-5kg': ['চাল (মাঝারী )(আটাশ)', 'চাল'],
  'soybean-oil-5l': ['সয়াবিন তেল', 'তেল'],
  'soybean-oil-1l': ['সয়াবিন তেল', 'তেল'],
  'mustard-oil-1l': ['সরিষার তেল', 'তেল'],
  'rice-bran-oil-5l': ['ধানের তেল', 'তেল'],
  'aarong-ghee-400g': ['দারু সচসি', 'ঘি'],
  'atta-2kg': ['আটা (প্ াল্য কট )', 'আটা'],
  'maida-1kg': ['ময়দা (প ালা)', 'ময়দা'],
  'suji-500g': ['সুজি'],
  'deshi-moshur-dal-1kg': ['মশু র ডাল', 'ডাল'],
  'mug-dal-1kg': ['গ ডাল', 'ডাল'],
  'chola-boot-1kg': ['প ালা', 'ডাল'],
  'refined-sugar-1kg': ['সিঁ য়াি', 'চিনি'],
  'aci-pure-salt-1kg': ['লবর্', 'লবণ'],
  'brown-eggs-12pcs': ['সডম (ফামব)', 'ডিম'],
  'duck-eggs-12pcs': ['সডম (ফামব)', 'ডিম'],
  'broiler-chicken-1kg': ['রগী (ব্র য়লার)', 'মুরগি'],
  'sonali-chicken-1kg': ['রগী (পদশী)', 'মুরগি'],
  'beef-regular-1kg': ['গরু', 'গরুর মাংস'],
  'mutton-khashi-1kg': ['গ ডাল', 'খাসির মাংস'],
  'rui-fish-1kg': ['রুই', 'রুই মাছ'],
  'pangas-fish-1kg': ['পাঙ্গাস', 'পাঙ্গাস মাছ'],
  'tilapia-fish-1kg': ['প জু র', 'তিলাপিয়া মাছ'],
  'ilish-fish-1kg': ['ইসলশ', 'ইলিশ মাছ'],
  'deshi-onion-1kg': ['পলবু', 'পেঁয়াজ'],
  'potato-diamond-1kg': ['আলু (পু রািি)', 'আলু'],
  'deshi-garlic-1kg': ['রসু ি', 'রসুন'],
  'green-chili-250g': ['কাঁ চামসরচ', 'মরিচ'],
  'ginger-1kg': ['আদা (পদশী)', 'আদা'],
  'tomato-1kg': ['টমেটো'],
  'cucumber-1kg': ['শিা', 'শসা'],
  'eggplant-begun-1kg': ['পবগু ি', 'বেগুন'],
  'lemon-hali': ['পিি ািা', 'লেবু'],
  'turmeric-powder-200g': ['হলু দ', 'হলুদ'],
  'chili-powder-200g': ['কিা মসরচ', 'মরিচ গুঁড়া'],
  'cumin-jira-100g': ['জিরা'],
  'milk-powder-500g': ['পেসডাং কল্য ব', 'দুধ'],
  'aarong-liquid-milk-1l': ['াম অল্য য়ল (লু ি)', 'দুধ'],
  'condensed-milk-397g': ['পেসডাং কল্য ব', 'দুধ'],
  'aarong-butter-200g': ['সচসি', 'মাখন'],
  'ispahani-tea-400g': ['চা পাতা', 'চা'],
  'detergent-powder-1kg': ['ডিটারজেন্ট'],
  'vim-dishwash-500ml': ['ডিশওয়াশ'],
  'harpic-toilet-500ml': ['হারপিক'],
  'savlon-antiseptic-500ml': ['স্যাভলন'],
  'lifebuoy-soap-3pack': ['সাবান'],
  'pepsodent-200g': ['দাঁতের পাস্টা'],
  'bashundhara-tissue-box': ['টিস্যু'],
  'aci-aerosol-475ml': ['ডিওডোরেন্ট'],
  'maggi-noodles-8pack': ['নুডলস', 'ম্যাগি'],
  'nescafe-coffee-100g': ['কফি'],
  'energy-biscuit-pack': ['বিস্কুট'],
  'chira-1kg': ['চিড়া'],
};

function tcbKeywordsFor(product: Product): string[] {
  const override = TCB_KEYWORD_OVERRIDES[product.id];
  if (override) return override;

  // Default: try the English and Bangla product names as keyword candidates.
  const candidates = [product.nameEn, product.nameBn]
    .map((value) => value.replace(/\s*\d+(\.\d+)?\s*(kg|g|l|pcs|pc|ml)\b.*$/i, '').trim())
    .filter(Boolean);
  return candidates.length > 0 ? candidates : [product.nameEn];
}

const urlMap: Record<string, { tcbKeywords: string[]; stores: Record<string, string> }> = {};

for (const product of INITIAL_PRODUCTS) {
  urlMap[product.id] = {
    tcbKeywords: tcbKeywordsFor(product),
    stores: {
      chaldal: '',
      shwapno: '',
      meenabazar: '',
    },
  };
}

const target = path.resolve(__dirname, 'url-map.json');
fs.writeFileSync(target, `${JSON.stringify(urlMap, null, 2)}\n`, 'utf-8');
console.log(`Wrote ${Object.keys(urlMap).length} entries to ${target}`);
