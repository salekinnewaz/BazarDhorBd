/**
 * The static SEO pre-renderer.
 *
 * A single-page app is invisible to a crawler that does not run its
 * JavaScript — which is a large share of the crawls that decide a ranking.
 * So after the Vite build, this script walks the price data and writes a
 * real `.html` file for every route the app can show.
 *
 * Each file is the built `index.html` with three things added:
 *
 *   1. The route's own `<title>`, description, Open Graph tags and
 *      canonical URL — so a search result shows the price page's name and
 *      not the app's home page name.
 *   2. JSON-LD structured data — `Product` + `AggregateOffer` + `FAQPage` —
 *      so Google can build the price strip and the FAQ dropdown.
 *   3. A readable summary of the page's actual content, injected into the
 *      body. This is the part that matters most: the prices in the HTML are
 *      the prices from the last sync, so a crawler sees today's numbers
 *      without waiting for the app to boot.
 *
 * Run with `npm run build:seo`, after `npm run build`.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { DHAKA_AREAS } from '../src/data/markets';
import { buildAreaFaq, buildProductFaq, FaqEntry } from '../src/utils/faq';
import { formatNumber, formatTaka } from '../src/utils/i18n';
import { getLowestOnlineOffer } from '../src/utils/optimizer';
import {
  areaMeta,
  areaSlug,
  compareMeta,
  homeMeta,
  productMeta,
  productSlug,
  ramadanMeta,
  SITE_NAME_BN,
} from '../src/utils/seo';
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildItemListJsonLd,
  buildProductJsonLd,
  buildWebSiteJsonLd,
} from '../src/utils/structuredData';
import { DhakaAreaId, Product } from '../src/types';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DIST = path.join(ROOT, 'dist');
const PRICES_PATH = path.join(ROOT, 'public', 'data', 'prices.json');

/**
 * The public origin used for canonical URLs, OG tags and the sitemap.
 *
 * `SITE_URL` wins over `VITE_SITE_URL` so a CI job can point the build at a
 * staging host without touching the variable the client bundle reads. The
 * default is the `.pages.dev` hostname, so a fresh clone builds something
 * deployable with no configuration at all — switching to a custom domain is
 * then a one-variable change and a rebuild.
 */
const ORIGIN = (
  process.env.SITE_URL ||
  process.env.VITE_SITE_URL ||
  process.env.SITE_ORIGIN ||
  'https://damkoto.pages.dev'
).replace(/\/$/, '');

interface Snapshot {
  lastSyncAt?: string;
  products: Product[];
}

/* ------------------------------------------------------------------ */
/* HTML helpers                                                        */
/* ------------------------------------------------------------------ */

/** Escape text for insertion into HTML. */
function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Strip the tags from a JSON-LD block's string values.
 *
 * Google's structured-data parser accepts the literal HTML, but escaping
 * the ampersands keeps the block valid JSON *and* readable in the source,
 * which matters when the page is read by a human debugging a ranking.
 */
function escapeJsonLd(schemas: Record<string, unknown>[]): string {
  return JSON.stringify(schemas, null, 2)
    .replace(/&/g, '\\u0026')
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e');
}

/**
 * Replace the `<head>` contents with the route's metadata.
 *
 * The built `index.html` carries the app's default tags; those are removed
 * so a stale description from the home page cannot survive onto a price
 * page.
 */
function injectHead(html: string, opts: {
  title: string;
  description: string;
  canonical: string;
  ogImage: string;
  schemas: Record<string, unknown>[];
}): string {
  let head = html;

  // Strip the tags the built shell ships with.
  head = head.replace(/<title>[\s\S]*?<\/title>/gi, '');
  head = head.replace(
    /<meta\s+name="description"[^>]*>/gi,
    '',
  );
  head = head.replace(/<meta\s+property="og:[^"]*"[^>]*>/gi, '');
  head = head.replace(/<meta\s+property="twitter:[^"]*"[^>]*>/gi, '');
  head = head.replace(/<link\s+rel="canonical"[^>]*>/gi, '');

  const tags = `
    <title>${esc(opts.title)}</title>
    <meta name="description" content="${esc(opts.description)}" />
    <meta property="og:title" content="${esc(opts.title)}" />
    <meta property="og:description" content="${esc(opts.description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="bn_BD" />
    <meta property="og:site_name" content="${esc(SITE_NAME_BN)}" />
    <meta property="og:url" content="${esc(opts.canonical)}" />
    <meta property="og:image" content="${esc(opts.ogImage)}" />
    <meta property="og:image:width" content="1080" />
    <meta property="og:image:height" content="1350" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(opts.title)}" />
    <meta name="twitter:description" content="${esc(opts.description)}" />
    <meta name="twitter:image" content="${esc(opts.ogImage)}" />
    <link rel="canonical" href="${esc(opts.canonical)}" />
    <script type="application/ld+json">
${escapeJsonLd(opts.schemas)}
    </script>`;

  head = head.replace('</head>', `${tags}\n  </head>`);
  return head;
}

/**
 * Inject the readable static summary into the body.
 *
 * The content sits in a `<div id="seo-static">` that the app's CSS hides
 * once React has mounted — a `.seo-static` rule is added to the stylesheet
 * by the script itself. Before the app boots, the div is what a crawler and
 * a shopper on a slow connection see.
 */
function injectBody(html: string, content: string, styles: string): string {
  const block = `
    <div id="seo-static" style="${styles}">
${content}
    </div>`;

  return html.replace('<div id="root"></div>', `<div id="root"></div>${block}`);
}

/* ------------------------------------------------------------------ */
/* Static content builders                                             */
/* ------------------------------------------------------------------ */

const PAGE_STYLES = [
  'max-width:720px;margin:0 auto;padding:24px 16px;font-family:system-ui,-apple-system,sans-serif;color:#0F1715;line-height:1.65;',
].join('');

const H1_STYLES =
  'font-size:26px;font-weight:800;margin:0 0 6px;line-height:1.3;color:#065F46;';
const H2_STYLES =
  'font-size:18px;font-weight:700;margin:28px 0 10px;color:#0F1715;';
const P_STYLES = 'margin:0 0 10px;color:#334155;font-size:15px;';
const MUTED_STYLES = 'color:#64748B;font-size:13px;margin:0 0 12px;';
const TABLE_STYLES =
  'width:100%;border-collapse:collapse;margin:0 0 16px;font-size:14px;';
const TH_STYLES =
  'text-align:left;padding:8px 10px;border-bottom:2px solid #DDE6E2;font-weight:600;color:#0F1715;';
const TD_STYLES =
  'padding:8px 10px;border-bottom:1px solid #EEF2F1;color:#334155;';
const PRICE_STYLES =
  'font-variant-numeric:tabular-nums;font-weight:700;color:#065F46;';

/** The FAQ block, as plain HTML. */
function faqHtml(entries: FaqEntry[]): string {
  if (entries.length === 0) return '';
  const items = entries
    .map(
      (entry) => `
        <div style="margin:0 0 14px;padding:12px 14px;border:1px solid #E2E8F0;border-radius:12px;background:#FFFFFF;">
          <h3 style="font-size:15px;font-weight:700;margin:0 0 6px;color:#0F1715;">${esc(entry.question)}</h3>
          <p style="font-size:13px;color:#64748B;margin:0 0 6px;font-style:italic;">${esc(entry.questionBanglish)}</p>
          <p style="margin:0;font-size:14px;color:#334155;">${esc(entry.answer)}</p>
          <p style="margin:6px 0 0;font-size:12px;color:#94A3B8;font-style:italic;">${esc(entry.answerBanglish)}</p>
        </div>`,
    )
    .join('');
  return `<h2 style="${H2_STYLES}">সাধারণ প্রশ্ন</h2>${items}`;
}

/** The per-store price table. */
function storeTableHtml(product: Product): string {
  const rows = product.platformPrices
    .map(
      (offer) => `
          <tr>
            <td style="${TD_STYLES}">${esc(offer.platformId)}</td>
            <td style="${TD_STYLES}${PRICE_STYLES}">${esc(formatTaka(offer.price, 'bn'))}</td>
            <td style="${TD_STYLES}">${esc(offer.deliveryTimeBn)}</td>
          </tr>`,
    )
    .join('');

  const local = product.localPricesByArea[0];
  const localRow = local
    ? `
          <tr>
            <td style="${TD_STYLES}">${esc(local.bazarNameBn)}</td>
            <td style="${TD_STYLES}${PRICE_STYLES}">${esc(formatTaka(local.min, 'bn'))}–${esc(formatTaka(local.max, 'bn'))}</td>
            <td style="${TD_STYLES}">${esc(local.updatedAtLabelBn)}</td>
          </tr>`
    : '';

  return `
    <h2 style="${H2_STYLES}">আজকে ${esc(product.nameBn)} কোথায় কত?</h2>
    <table style="${TABLE_STYLES}">
      <thead>
        <tr>
          <th style="${TH_STYLES}">যেখানে</th>
          <th style="${TH_STYLES}">দাম</th>
          <th style="${TH_STYLES}">ডেলিভারি</th>
        </tr>
      </thead>
      <tbody>${rows}${localRow}</tbody>
    </table>`;
}

/** The breadcrumb trail, as visible text. */
function breadcrumbHtml(trail: { name: string; path: string }[]): string {
  const items = trail
    .map((c, i) =>
      i === trail.length - 1
        ? `<span style="color:#0F1715;font-weight:600;">${esc(c.name)}</span>`
        : `<a href="${esc(c.path)}" style="color:#047857;text-decoration:none;">${esc(c.name)}</a> <span style="color:#94A3B8;">›</span>`,
    )
    .join(' ');
  return `<nav style="font-size:12px;color:#64748B;margin:0 0 14px;">${items}</nav>`;
}

/** The product page's static content. */
function productContent(product: Product, lastSyncAt: string | undefined): string {
  const cheapest = getLowestOnlineOffer(product);
  const priciest = [...product.platformPrices].sort((a, b) => b.price - a.price)[0];
  const local = product.localPricesByArea[0];
  const faq = buildProductFaq(product);

  const trend =
    product.weeklyChangePercent < 0
      ? `গত ৭ দিনে ${formatNumber(Math.abs(product.weeklyChangePercent), 'bn')}% কমেছে`
      : product.weeklyChangePercent > 0
        ? `গত ৭ দিনে ${formatNumber(product.weeklyChangePercent, 'bn')}% বেড়েছে`
        : 'গত ৭ দিনে দাম অপরিবর্তিত';

  return `
    ${breadcrumbHtml([
      { name: 'হোম', path: '/' },
      { name: 'দাম', path: '/' },
      { name: product.nameBn, path: `/price/${productSlug(product.id)}` },
    ])}
    <h1 style="${H1_STYLES}">${esc(product.nameBn)} দাম আজ</h1>
    <p style="${MUTED_STYLES}">${esc(product.brandBn)} • ${esc(product.packLabelBn)}</p>

    <div style="border:1px solid #DDE6E2;border-radius:16px;padding:18px;margin:0 0 18px;background:#ECFDF5;">
      <p style="margin:0 0 4px;font-size:13px;color:#047857;font-weight:600;">সবচেয়ে কম দাম</p>
      <p style="margin:0;font-size:34px;font-weight:800;color:#065F46;font-variant-numeric:tabular-nums;">${esc(formatTaka(cheapest.price, 'bn'))}</p>
      <p style="margin:8px 0 0;font-size:14px;color:#334155;">
        সবচেয়ে বেশি ${esc(formatTaka(priciest.price, 'bn'))} •
        টিসিবি সরকারি দর ${esc(formatTaka(product.tcbRange.min, 'bn'))}–${esc(formatTaka(product.tcbRange.max, 'bn'))}${
          local
            ? ` • কাঁচাবাজার ${esc(formatTaka(local.min, 'bn'))}–${esc(formatTaka(local.max, 'bn'))}`
            : ''
        }
      </p>
      <p style="margin:8px 0 0;font-size:13px;color:#047857;font-weight:600;">${esc(trend)}</p>
    </div>

    ${storeTableHtml(product)}
    ${faqHtml(faq)}

    <p style="${P_STYLES}margin-top:20px;padding-top:14px;border-top:1px solid #E2E8F0;font-size:13px;color:#64748B;">
      সব দাম প্রতিদিন সকাল ও দুপুরে আপডেট হয়।${lastSyncAt ? ` সর্বশেষ আপডেট: ${esc(new Date(lastSyncAt).toLocaleString('en-GB'))}` : ''}
      লাইভ বাজারদর ও নিজের লিস্ট বানান: <a href="https://damkoto.com" style="color:#047857;">damkoto.com</a>
    </p>`;
}

/** The area page's static content. */
function areaContent(
  area: { id: DhakaAreaId; nameBn: string; nameEn: string },
  products: Product[],
  lastSyncAt: string | undefined,
): string {
  const faq = buildAreaFaq(area.nameBn, area.nameEn, products);

  const rows = products
    .slice(0, 40)
    .map((product) => {
      const local = product.localPricesByArea.find((l) => l.areaId === area.id);
      const cheapest = getLowestOnlineOffer(product);
      return `
          <tr>
            <td style="${TD_STYLES}">${esc(product.nameBn)}<br /><span style="color:#94A3B8;font-size:12px;">${esc(product.packLabelBn)}</span></td>
            <td style="${TD_STYLES}${PRICE_STYLES}">${
              local
                ? `${esc(formatTaka(local.min, 'bn'))}–${esc(formatTaka(local.max, 'bn'))}`
                : esc(formatTaka(cheapest.price, 'bn'))
            }</td>
            <td style="${TD_STYLES}${PRICE_STYLES}">${esc(formatTaka(cheapest.price, 'bn'))}</td>
          </tr>`;
    })
    .join('');

  return `
    ${breadcrumbHtml([
      { name: 'হোম', path: '/' },
      { name: area.nameBn, path: `/bazar/${areaSlug(area.id)}` },
    ])}
    <h1 style="${H1_STYLES}">${esc(area.nameBn)} কাঁচাবাজারের আজকের দাম</h1>
    <p style="${MUTED_STYLES}">${esc(area.nameEn)} — ঢাকার কাঁচাবাজার ও অনলাইন স্টোরের দামের তুলনা</p>

    <h2 style="${H2_STYLES}">আজকের দাম তালিকা</h2>
    <table style="${TABLE_STYLES}">
      <thead>
        <tr>
          <th style="${TH_STYLES}">পণ্য</th>
          <th style="${TH_STYLES}">কাঁচাবাজার</th>
          <th style="${TH_STYLES}">সবচেয়ে কম অনলাইন</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    ${faqHtml(faq)}

    <p style="${P_STYLES}margin-top:20px;padding-top:14px;border-top:1px solid #E2E8F0;font-size:13px;color:#64748B;">
      সব দাম প্রতিদিন সকাল ও দুপুরে আপডেট হয়।${lastSyncAt ? ` সর্বশেষ আপডেট: ${esc(new Date(lastSyncAt).toLocaleString('en-GB'))}` : ''}
      লাইভ বাজারদর ও নিজের লিস্ট বানান: <a href="https://damkoto.com" style="color:#047857;">damkoto.com</a>
    </p>`;
}

/** The Chaldal-vs-Shwapno page's static content. */
function compareContent(products: Product[]): string {
  const rows = products
    .map((product) => {
      const c = product.platformPrices.find((o) => o.platformId === 'chaldal');
      const s = product.platformPrices.find((o) => o.platformId === 'shwapno');
      if (!c || !s) return '';
      const diff = s.price - c.price;
      const verdict =
        diff === 0
          ? 'একই দাম'
          : diff > 0
            ? `চালডাল সস্তা ${formatTaka(diff, 'bn')}`
            : `স্বপ্ন সস্তা ${formatTaka(Math.abs(diff), 'bn')}`;
      return `
          <tr>
            <td style="${TD_STYLES}">${esc(product.nameBn)}</td>
            <td style="${TD_STYLES}${PRICE_STYLES}">${esc(formatTaka(c.price, 'bn'))}</td>
            <td style="${TD_STYLES}${PRICE_STYLES}">${esc(formatTaka(s.price, 'bn'))}</td>
            <td style="${TD_STYLES}color:#047857;font-weight:600;">${esc(verdict)}</td>
          </tr>`;
    })
    .join('');

  return `
    ${breadcrumbHtml([
      { name: 'হোম', path: '/' },
      { name: 'চালডাল vs স্বপ্ন', path: '/compare/chaldal-vs-shwapno' },
    ])}
    <h1 style="${H1_STYLES}">চালডাল vs স্বপ্ন — কোনটিতে দাম কম?</h1>
    <p style="${MUTED_STYLES}">আজকের দাম অনুযায়ী পণ্য অনুযায়ী তুলনা।</p>

    <h2 style="${H2_STYLES}">পণ্য অনুযায়ী দামের পার্থক্য</h2>
    <table style="${TABLE_STYLES}">
      <thead>
        <tr>
          <th style="${TH_STYLES}">পণ্য</th>
          <th style="${TH_STYLES}">চালডাল</th>
          <th style="${TH_STYLES}">স্বপ্ন</th>
          <th style="${TH_STYLES}">যার সুবিধা</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <h2 style="${H2_STYLES}">সাধারণ প্রশ্ন</h2>
    <div style="margin:0 0 14px;padding:12px 14px;border:1px solid #E2E8F0;border-radius:12px;background:#FFFFFF;">
      <h3 style="font-size:15px;font-weight:700;margin:0 0 6px;">চালডাল নাকি স্বপ্ন — কোনটিতে বাজার করলে সাশ্রয়?</h3>
      <p style="margin:0;font-size:14px;color:#334155;">পণ্য অনুযায়ী দাম ও ডেলিভারি ফি ভিন্ন হয়, তাই সঠিক সিদ্ধান্তে পুরো বাজার লিস্টের হিসাব দেখুন। অ্যাপের বাজার লিস্ট অপটিমাইজার সেটি করে দেয়।</p>
    </div>
    <div style="margin:0 0 14px;padding:12px 14px;border:1px solid #E2E8F0;border-radius:12px;background:#FFFFFF;">
      <h3 style="font-size:15px;font-weight:700;margin:0 0 6px;">চালডাল ও স্বপ্নের ডেলিভারি ফি কত?</h3>
      <p style="margin:0;font-size:14px;color:#334155;">দুটো স্টোরেই নির্দিষ্ট টাকার বেশি অর্ডারে ডেলিভারি ফি ফ্রি। সঠিক ফি-সহ মোট খরচের জন্য অ্যাপের অপটিমাইজার ব্যবহার করুন।</p>
    </div>

    <p style="${P_STYLES}margin-top:20px;padding-top:14px;border-top:1px solid #E2E8F0;font-size:13px;color:#64748B;">
      লাইভ বাজারদর ও নিজের লিস্ট বানান: <a href="https://damkoto.com" style="color:#047857;">damkoto.com</a>
    </p>`;
}

/** The Ramadan page's static content. */
function ramadanContent(products: Product[]): string {
  const essentials = products.filter((p) =>
    ['rice-lentils', 'oil', 'protein', 'veggies-spices', 'dairy-essentials'].includes(
      p.category,
    ),
  );
  const faq = buildAreaFaq('রমজান বাজারদর', 'Ramadan Bazar Dor', essentials);

  const rows = essentials
    .map((product) => {
      const cheapest = getLowestOnlineOffer(product);
      return `
          <tr>
            <td style="${TD_STYLES}">${esc(product.nameBn)}<br /><span style="color:#94A3B8;font-size:12px;">${esc(product.packLabelBn)}</span></td>
            <td style="${TD_STYLES}${PRICE_STYLES}">${esc(formatTaka(cheapest.price, 'bn'))}</td>
            <td style="${TD_STYLES}">${esc(String(product.tcbRange.min))}–${esc(String(product.tcbRange.max))}</td>
          </tr>`;
    })
    .join('');

  return `
    ${breadcrumbHtml([
      { name: 'হোম', path: '/' },
      { name: 'রমজান বাজারদর', path: '/ramadan-bazar-dor' },
    ])}
    <h1 style="${H1_STYLES}">রমজান বাজারদর</h1>
    <p style="${MUTED_STYLES}">রমজানের বাজারের প্রয়োজনীয় খালিসা, চাল, ডাল, তেল, ডিম, মাংস ও শাকসবজির আজকের দাম।</p>

    <h2 style="${H2_STYLES}">রমজানের বাজারের প্রয়োজনীয় পণ্যের আজকের দাম</h2>
    <table style="${TABLE_STYLES}">
      <thead>
        <tr>
          <th style="${TH_STYLES}">পণ্য</th>
          <th style="${TH_STYLES}">সবচেয়ে কম অনলাইন দাম</th>
          <th style="${TH_STYLES}">টিসিবি দর</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    ${faqHtml(faq)}

    <p style="${P_STYLES}margin-top:20px;padding-top:14px;border-top:1px solid #E2E8F0;font-size:13px;color:#64748B;">
      লাইভ বাজারদর ও নিজের লিস্ট বানান: <a href="https://damkoto.com" style="color:#047857;">damkoto.com</a>
    </p>`;
}

/* ------------------------------------------------------------------ */
/* Page writing                                                        */
/* ------------------------------------------------------------------ */

/** Write a page to `dist/<route>/index.html`. */
function writePage(routePath: string, html: string): void {
  const dir = path.join(DIST, routePath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
}

/* ------------------------------------------------------------------ */
/* Sitemap & robots                                                    */
/* ------------------------------------------------------------------ */

/**
 * Build the sitemap.
 *
 * Every product, every area, the comparison page and the Ramadan page are
 * listed, plus the home page. `<lastmod>` comes from the sync timestamp, so
 * a crawler can tell a page whose prices changed today from one that did
 * not.
 */
function buildSitemap(
  products: Product[],
  areas: typeof DHAKA_AREAS,
  lastSyncAt: string | undefined,
): string {
  const lastmod = (lastSyncAt ?? new Date().toISOString()).slice(0, 10);
  const priority = (p: string) => `      <priority>${p}</priority>`;

  const urls: string[] = [];

  urls.push(`  <url>
    <loc>${ORIGIN}/</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>daily</changefreq>
${priority('1.0')}
  </url>`);

  for (const product of products) {
    urls.push(`  <url>
    <loc>${ORIGIN}/price/${productSlug(product.id)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>daily</changefreq>
${priority('0.8')}
  </url>`);
  }

  for (const area of areas) {
    if (area.id === 'all-dhaka') continue;
    urls.push(`  <url>
    <loc>${ORIGIN}/bazar/${areaSlug(area.id)}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>daily</changefreq>
${priority('0.8')}
  </url>`);
  }

  urls.push(`  <url>
    <loc>${ORIGIN}/compare/chaldal-vs-shwapno</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>daily</changefreq>
${priority('0.7')}
  </url>`);

  urls.push(`  <url>
    <loc>${ORIGIN}/ramadan-bazar-dor</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>weekly</changefreq>
${priority('0.7')}
  </url>`);

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
}

/** Build the robots file. */
function buildRobots(): string {
  return `User-agent: *
Allow: /

# The API is not worth indexing.
Disallow: /api/

Sitemap: ${ORIGIN}/sitemap.xml
`;
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

function main(): void {
  if (!fs.existsSync(DIST)) {
    console.error(
      '[seo] dist/ not found — run `npm run build` before `npm run build:seo`.',
    );
    process.exit(1);
  }

  const indexPath = path.join(DIST, 'index.html');
  if (!fs.existsSync(indexPath)) {
    console.error('[seo] dist/index.html not found.');
    process.exit(1);
  }

  const shell = fs.readFileSync(indexPath, 'utf8');

  let snapshot: Snapshot = { products: [] };
  if (fs.existsSync(PRICES_PATH)) {
    snapshot = JSON.parse(fs.readFileSync(PRICES_PATH, 'utf8')) as Snapshot;
  } else {
    console.warn('[seo] prices.json not found — writing pages without prices.');
  }

  const products = snapshot.products ?? [];
  const lastSyncAt = snapshot.lastSyncAt;
  const ogImage = `${ORIGIN}/cards/today-bazar-dor.png`;

  let written = 0;

  /* --- Home page --- */
  {
    const meta = homeMeta(ORIGIN);
    const html = injectHead(shell, {
      title: meta.title,
      description: meta.description,
      canonical: meta.canonical,
      ogImage: meta.ogImage,
      schemas: [buildWebSiteJsonLd(ORIGIN)],
    });
    fs.writeFileSync(indexPath, html, 'utf8');
    written += 1;
  }

  /* --- Product pages --- */
  for (const product of products) {
    const slug = productSlug(product.id);
    const prices = product.platformPrices.map((o) => o.price);
    const meta = productMeta(
      product,
      slug,
      Math.min(...prices),
      Math.max(...prices),
      ORIGIN,
    );

    const html = injectHead(shell, {
      title: meta.title,
      description: meta.description,
      canonical: meta.canonical,
      ogImage: meta.ogImage,
      schemas: [
        buildProductJsonLd(product, ORIGIN, slug),
        buildFaqJsonLd(buildProductFaq(product)),
        buildBreadcrumbJsonLd(ORIGIN, [
          { name: 'হোম', path: '/' },
          { name: 'দাম', path: '/' },
          { name: product.nameBn, path: `/price/${slug}` },
        ]),
      ],
    });

    const withBody = injectBody(
      html,
      productContent(product, lastSyncAt),
      PAGE_STYLES,
    );
    writePage(`price/${slug}`, withBody);
    written += 1;
  }

  /* --- Area pages --- */
  for (const area of DHAKA_AREAS) {
    if (area.id === 'all-dhaka') continue;
    const slug = areaSlug(area.id);
    const meta = areaMeta(area, slug, ORIGIN);
    const areaProducts = products.filter((p) =>
      p.localPricesByArea.some((l) => l.areaId === area.id),
    );

    const html = injectHead(shell, {
      title: meta.title,
      description: meta.description,
      canonical: meta.canonical,
      ogImage: meta.ogImage,
      schemas: [
        buildItemListJsonLd(areaProducts, ORIGIN),
        buildFaqJsonLd(buildAreaFaq(area.nameBn, area.nameEn, areaProducts)),
        buildBreadcrumbJsonLd(ORIGIN, [
          { name: 'হোম', path: '/' },
          { name: area.nameBn, path: `/bazar/${slug}` },
        ]),
      ],
    });

    const withBody = injectBody(
      html,
      areaContent(area, areaProducts, lastSyncAt),
      PAGE_STYLES,
    );
    writePage(`bazar/${slug}`, withBody);
    written += 1;
  }

  /* --- The Chaldal vs Shwapno comparison --- */
  {
    const meta = compareMeta('chaldal', 'shwapno', ORIGIN);
    const html = injectHead(shell, {
      title: meta.title,
      description: meta.description,
      canonical: meta.canonical,
      ogImage: meta.ogImage,
      schemas: [
        buildBreadcrumbJsonLd(ORIGIN, [
          { name: 'হোম', path: '/' },
          { name: 'চালডাল vs স্বপ্ন', path: '/compare/chaldal-vs-shwapno' },
        ]),
      ],
    });
    const withBody = injectBody(html, compareContent(products), PAGE_STYLES);
    writePage('compare/chaldal-vs-shwapno', withBody);
    written += 1;
  }

  /* --- The Ramadan landing page --- */
  {
    const meta = ramadanMeta(ORIGIN);
    const html = injectHead(shell, {
      title: meta.title,
      description: meta.description,
      canonical: meta.canonical,
      ogImage: meta.ogImage,
      schemas: [
        buildBreadcrumbJsonLd(ORIGIN, [
          { name: 'হোম', path: '/' },
          { name: 'রমজান বাজারদর', path: '/ramadan-bazar-dor' },
        ]),
      ],
    });
    const withBody = injectBody(html, ramadanContent(products), PAGE_STYLES);
    writePage('ramadan-bazar-dor', withBody);
    written += 1;
  }

  /* --- Sitemap & robots --- */
  fs.writeFileSync(
    path.join(DIST, 'sitemap.xml'),
    buildSitemap(products, DHAKA_AREAS, lastSyncAt),
    'utf8',
  );
  fs.writeFileSync(path.join(DIST, 'robots.txt'), buildRobots(), 'utf8');

  console.log(
    `[seo] Wrote ${written} pages (${products.length} products, ` +
      `${DHAKA_AREAS.length - 1} areas) + sitemap.xml + robots.txt`,
  );
  if (lastSyncAt) {
    console.log(`[seo] lastmod: ${lastSyncAt}`);
  }
}

main();
