import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';
import { Product } from './types';

/**
 * The daily social infographic.
 *
 * A PNG rendered through a real browser rather than a canvas or an SVG
 * rasteriser, because Bengali is the hard part: যুক্তাক্ষর (conjunct
 * clusters) and the reph above them are shaped by the font's own layout
 * tables. A browser runs the same shaping engine that renders the app, so
 * the card's Bengali is as correct as the site's.
 *
 * The output is a 1080x1350 portrait card — the 4:5 ratio Instagram and
 * Facebook both crop to.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * The bare host shown in the card footer.
 *
 * The card is shared on social media and in WhatsApp groups, so it has to
 * point at wherever the site actually lives — the `.pages.dev` host today,
 * the custom domain tomorrow.
 */
const SITE_HOST = (
  process.env.SITE_URL ||
  process.env.VITE_SITE_URL ||
  'https://damkoto.pages.dev'
)
  .replace(/\/$/, '')
  .replace(/^https?:\/\//, '');

/** The public snapshot the sync pipeline writes. */
export const PRICES_PATH = path.resolve(__dirname, '../public/data/prices.json');

/** Where the finished card lands. */
export const CARD_PATH = path.resolve(
  __dirname,
  '../public/cards/today-bazar-dor.png',
);

/** Instagram/Facebook portrait. */
export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

/** How many bellwether items the card lists. */
const BELLWETHER_COUNT = 6;

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function toBnDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function formatTakaBn(amount: number): string {
  return `৳${toBnDigits(Math.round(amount).toLocaleString('en-IN'))}`;
}

const MONTHS_BN = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

/** Today's date in the Asia/Dhaka timezone, as Bangla. */
export function todayLabelBn(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  })
    .format(date)
    .split('-')
    .map(Number);

  const [year, month, day] = parts;
  return `${toBnDigits(day)} ${MONTHS_BN[month - 1]} ${toBnDigits(year)}`;
}

/** The cheapest online offer for a product, ignoring sold-out listings. */
function lowestOnlinePrice(product: Product): number | null {
  const inStock = product.platformPrices.filter(
    (p) => p.stock !== 'out_of_stock',
  );
  const pool = inStock.length > 0 ? inStock : product.platformPrices;
  if (pool.length === 0) return null;
  return Math.min(...pool.map((p) => p.price));
}

/**
 * The items the card leads with.
 *
 * "Bellwether" here means the staples people actually shop for every week —
 * rice, oil, lentils, eggs, onion, milk. They are picked by category so the
 * card never shows six different cuts of the same thing, and they are the
 * items a reader recognises, which is what makes a price card worth sharing.
 */
const BELLWETHER_CATEGORIES = [
  'rice-lentils',
  'oil',
  'protein',
  'veggies-spices',
  'dairy-essentials',
  'household',
];

function pickBellwethers(products: Product[]): Product[] {
  const chosen: Product[] = [];
  const usedCategories = new Set<string>();

  // One per category first, so the card spans the whole basket.
  for (const category of BELLWETHER_CATEGORIES) {
    const candidate = products
      .filter((p) => p.category === category)
      .sort((a, b) => {
        // Within a category, the cheaper staple leads — it is the one a
        // reader is most likely to buy and most likely to check.
        const priceA = lowestOnlinePrice(a) ?? Infinity;
        const priceB = lowestOnlinePrice(b) ?? Infinity;
        return priceA - priceB;
      })[0];
    if (candidate) {
      chosen.push(candidate);
      usedCategories.add(category);
    }
  }

  // If a category had nothing, fill any gap with the best remaining items.
  if (chosen.length < BELLWETHER_COUNT) {
    const rest = products
      .filter((p) => !usedCategories.has(p.category))
      .sort((a, b) => (lowestOnlinePrice(a) ?? 0) - (lowestOnlinePrice(b) ?? 0));
    for (const product of rest) {
      if (chosen.length >= BELLWETHER_COUNT) break;
      chosen.push(product);
    }
  }

  return chosen.slice(0, BELLWETHER_COUNT);
}

/** The item whose price fell the most over the week. */
function biggestDrop(products: Product[]): Product | null {
  const withPrices = products.filter(
    (p) => p.weeklyChangePercent < 0 && lowestOnlinePrice(p) !== null,
  );
  if (withPrices.length === 0) return null;
  return withPrices.sort(
    (a, b) => a.weeklyChangePercent - b.weeklyChangePercent,
  )[0];
}

/** Escape a value for safe interpolation into the HTML template. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * The card's HTML.
 *
 * Everything is inline so the page needs no external stylesheet, and the
 * font is pulled from Google Fonts exactly as the app does — the browser
 * then shapes the Bengali with Hind Siliguri's real conjunct tables.
 */
export function buildCardHtml(input: {
  dateLabelBn: string;
  items: {
    nameBn: string;
    packLabelBn: string;
    price: number;
    changePercent: number;
  }[];
  drop: {
    nameBn: string;
    packLabelBn: string;
    price: number;
    changePercent: number;
  } | null;
}): string {
  const itemRows = input.items
    .map((item) => {
      const isUp = item.changePercent > 0;
      const isDown = item.changePercent < 0;
      const pillClass = isUp ? 'pill-up' : isDown ? 'pill-down' : 'pill-flat';
      const arrow = isUp ? '▲' : isDown ? '▼' : '—';
      const magnitude = Math.abs(item.changePercent).toFixed(1);

      return `
        <div class="row">
          <div class="row-name">
            <span class="name">${escapeHtml(item.nameBn)}</span>
            <span class="pack">${escapeHtml(item.packLabelBn)}</span>
          </div>
          <div class="row-price">${formatTakaBn(item.price)}</div>
          <div class="pill ${pillClass}">${arrow} ${magnitude}%</div>
        </div>`;
    })
    .join('');

  const dropBlock = input.drop
    ? `
        <div class="drop-box">
          <div class="drop-label">আজকের সবচেয়ে বড় দাম পতন</div>
          <div class="drop-row">
            <div>
              <div class="drop-name">${escapeHtml(input.drop.nameBn)}</div>
              <div class="drop-pack">${escapeHtml(input.drop.packLabelBn)}</div>
            </div>
            <div class="drop-price">
              <div class="drop-amount">${formatTakaBn(input.drop.price)}</div>
              <div class="drop-pct">▼ ${Math.abs(input.drop.changePercent).toFixed(1)}%</div>
            </div>
          </div>
        </div>`
    : '';

  return `<!doctype html>
<html lang="bn">
<head>
<meta charset="utf-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link
  href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&display=swap"
  rel="stylesheet"
/>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${CARD_WIDTH}px; height: ${CARD_HEIGHT}px; }
  body {
    font-family: 'Hind Siliguri', system-ui, sans-serif;
    background: #F6F8F7;
    color: #0F1715;
    -webkit-font-smoothing: antialiased;
  }
  .card {
    width: ${CARD_WIDTH}px;
    height: ${CARD_HEIGHT}px;
    display: flex;
    flex-direction: column;
    background:
      radial-gradient(1200px 600px at 100% -10%, rgba(16, 185, 129, 0.16), transparent 60%),
      linear-gradient(180deg, #FFFFFF 0%, #F1F5F3 100%);
  }
  .header {
    padding: 44px 60px 34px;
    background: linear-gradient(135deg, #065F46 0%, #047857 55%, #059669 100%);
    color: #FFFFFF;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 22px;
  }
  .brand-mark {
    width: 52px; height: 52px;
    border-radius: 15px;
    background: rgba(255,255,255,0.18);
    display: flex; align-items: center; justify-content: center;
    font-size: 30px; font-weight: 700;
  }
  .brand-text {
    font-size: 25px; font-weight: 600; letter-spacing: 0.2px;
    color: #D1FAE5;
  }
  .title {
    font-size: 52px; font-weight: 700; line-height: 1.16;
    letter-spacing: -0.5px;
  }
  .subtitle {
    margin-top: 10px;
    font-size: 27px; font-weight: 500;
    color: #A7F3D0;
  }
  .body {
    flex: 1;
    padding: 32px 60px 0;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .section-label {
    font-size: 23px; font-weight: 600; color: #047857;
    letter-spacing: 0.4px;
  }
  .rows {
    background: #FFFFFF;
    border-radius: 22px;
    border: 1px solid #DDE6E2;
    overflow: hidden;
    box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 17px 26px;
    border-bottom: 1px solid #EDF2F0;
  }
  .row:last-child { border-bottom: none; }
  .row-name { flex: 1; min-width: 0; }
  .name {
    display: block;
    font-size: 28px; font-weight: 600; line-height: 1.22;
    color: #0F1715;
  }
  .pack {
    display: block;
    font-size: 20px; font-weight: 400; color: #64748B;
    margin-top: 2px;
  }
  .row-price {
    font-size: 31px; font-weight: 700; color: #065F46;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .pill {
    min-width: 116px;
    text-align: center;
    padding: 8px 13px;
    border-radius: 999px;
    font-size: 21px; font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .pill-up { background: #FFE4E6; color: #BE123C; }
  .pill-down { background: #D1FAE5; color: #065F46; }
  .pill-flat { background: #F1F5F9; color: #64748B; }
  .drop-box {
    background: linear-gradient(135deg, #ECFDF5 0%, #D1FAE5 100%);
    border: 2px solid #6EE7B7;
    border-radius: 22px;
    padding: 20px 28px;
  }
  .drop-label {
    font-size: 23px; font-weight: 700; color: #065F46;
    margin-bottom: 10px;
  }
  .drop-row {
    display: flex; align-items: center; justify-content: space-between; gap: 20px;
  }
  .drop-name { font-size: 29px; font-weight: 700; color: #064E3B; }
  .drop-pack { font-size: 20px; color: #047857; margin-top: 2px; }
  .drop-price { text-align: right; }
  .drop-amount {
    font-size: 34px; font-weight: 700; color: #065F46;
    font-variant-numeric: tabular-nums;
  }
  .drop-pct {
    font-size: 22px; font-weight: 700; color: #047857;
    margin-top: 2px;
  }
  .footer {
    margin-top: auto;
    padding: 26px 60px 34px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    border-top: 1px solid #DDE6E2;
  }
  .footer-brand {
    font-size: 32px; font-weight: 700; color: #065F46;
  }
  .footer-tag {
    font-size: 21px; color: #475569; text-align: right; line-height: 1.35;
  }
</style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="brand">
        <div class="brand-mark">৳</div>
        <div class="brand-text">বাজারদর বিডি</div>
      </div>
      <div class="title">ঢাকা বাজারদর আপডেট</div>
      <div class="subtitle">${escapeHtml(input.dateLabelBn)}</div>
    </div>

    <div class="body">
      <div class="section-label">আজকের প্রধান পণ্যের দাম</div>
      <div class="rows">${itemRows}</div>
      ${dropBlock}
    </div>

    <div class="footer">
      <div class="footer-brand">${SITE_HOST}</div>
      <div class="footer-tag">বাজার করার আগে দাম যাচাই করুন<br />ঢাকার কাঁচাবাজার ও অনলাইন স্টোরের তুলনা</div>
    </div>
  </div>
</body>
</html>`;
}

interface Snapshot {
  lastSyncAt: string | null;
  products: Product[];
}

export interface CardResult {
  outputPath: string;
  itemCount: number;
  dropName: string | null;
  dateLabelBn: string;
}

/**
 * Render the daily card.
 *
 * The font is awaited before the screenshot: without it Chromium captures
 * the fallback face, and Bengali conjuncts come out wrong.
 */
export async function generateDailyCard(
  options: { pricesPath?: string; outputPath?: string; date?: Date } = {},
): Promise<CardResult> {
  const pricesPath = options.pricesPath ?? PRICES_PATH;
  const outputPath = options.outputPath ?? CARD_PATH;

  if (!fs.existsSync(pricesPath)) {
    throw new Error(`prices snapshot not found at ${pricesPath}`);
  }

  const snapshot = JSON.parse(
    fs.readFileSync(pricesPath, 'utf-8'),
  ) as Snapshot;

  const products = snapshot.products ?? [];
  if (products.length === 0) {
    throw new Error(`no products in ${pricesPath} — run the sync first`);
  }

  const bellwethers = pickBellwethers(products);
  const drop = biggestDrop(products);
  const dateLabelBn = todayLabelBn(options.date);

  const items = bellwethers
    .map((product) => {
      const price = lowestOnlinePrice(product);
      if (price === null) return null;
      return {
        nameBn: product.nameBn,
        packLabelBn: product.packLabelBn,
        price,
        changePercent: product.weeklyChangePercent ?? 0,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const dropItem = drop
    ? {
        nameBn: drop.nameBn,
        packLabelBn: drop.packLabelBn,
        price: lowestOnlinePrice(drop) ?? 0,
        changePercent: drop.weeklyChangePercent,
      }
    : null;

  const html = buildCardHtml({ dateLabelBn, items, drop: dropItem });

  const browser = await chromium.launch({
    headless: true,
    args: ['--disable-blink-features=AutomationControlled', '--no-sandbox'],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: CARD_WIDTH, height: CARD_HEIGHT },
      deviceScaleFactor: 1,
      locale: 'bn-BD',
      timezoneId: 'Asia/Dhaka',
    });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'networkidle' });

    // The Bengali glyphs are only shaped correctly once Hind Siliguri has
    // actually loaded — screenshotting before that captures the fallback.
    await page.evaluate(async () => {
      await document.fonts.ready;
      await document.fonts.load("700 40px 'Hind Siliguri'");
      await document.fonts.load("600 30px 'Hind Siliguri'");
      await document.fonts.load("400 24px 'Hind Siliguri'");
      await document.fonts.ready;
    });

    /**
     * The card must fit its frame exactly. A card that overflows is a card
     * with a cropped footer and a half-visible highlight box — worse than
     * no card at all, because it looks finished. Rather than let the
     * screenshot clip it silently, measure and fail loudly.
     */
    const fit = await page.evaluate(() => {
      const card = document.querySelector('.card');
      const body = document.body;
      return {
        cardHeight: card?.scrollHeight ?? 0,
        bodyScrollHeight: body.scrollHeight,
        viewportHeight: window.innerHeight,
      };
    });

    if (fit.cardHeight > CARD_HEIGHT || fit.bodyScrollHeight > CARD_HEIGHT) {
      throw new Error(
        `card content overflows the ${CARD_WIDTH}x${CARD_HEIGHT} frame ` +
          `(card ${fit.cardHeight}px, body ${fit.bodyScrollHeight}px) — ` +
          `tighten the template or reduce the item count`,
      );
    }

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    await page.screenshot({
      path: outputPath,
      type: 'png',
      clip: { x: 0, y: 0, width: CARD_WIDTH, height: CARD_HEIGHT },
    });
  } finally {
    await browser.close();
  }

  return {
    outputPath,
    itemCount: items.length,
    dropName: dropItem?.nameBn ?? null,
    dateLabelBn,
  };
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  try {
    const result = await generateDailyCard();
    console.log(
      `[card] Wrote ${result.outputPath} (${result.itemCount} items, drop: ${result.dropName ?? 'n/a'})`,
    );
  } catch (err) {
    console.error(`[card] Failed: ${(err as Error).message}`);
    process.exit(1);
  }
}
