# BazarDor BD (বাজারদর বিডি)

Bangladesh grocery and local kacha bazar price comparator, TCB daily rate
dashboard, and smart bazar list cost optimizer across Chaldal, Shwapno,
MeenaClick, Daraz Mart and Pandamart.

**Fully self-contained — no API keys, no AI services.** Live prices are scraped
directly from the storefronts with Playwright, and the official TCB daily rate
sheet is parsed from the published PDF.

---

## Run Locally

**Prerequisites:** Node.js 20+

```bash
npm install
npx playwright install chromium   # one-time, for the scrapers
npm run dev:all                    # frontend :5173 + backend :3001
```

Then open <http://localhost:5173>.

`npm run dev:all` starts both processes together via `concurrently`. You can
also run them separately:

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server (frontend only, on `:5173`) |
| `npm run dev:server` | Local Node backend with file watching (on `:3001`) |
| `npm run dev:all` | Both of the above together |
| `npm run sync` | Full Playwright sync across every mapped product |
| `npm run sync:test` | Quick sync of the first 5 products |
| `npm run sync:audit` | Fast diagnostic: URL coverage, stale stores, TCB gaps, outliers |
| `npm run build` | Production build into `dist/` + static SEO pre-render |
| `npm run build:seo` | Re-run only the static SEO pre-renderer |
| `npm run card:daily` | Regenerate the social share card PNG |
| `npm run icons:pwa` | Regenerate the PWA icons from the SVG template |
| `npm run lint` | TypeScript type check |

The frontend proxies `/api/*` to `http://localhost:3001`, so there are no CORS
issues and no API keys to configure.

---

## Architecture

```
src/                    React frontend (Vite)
  data/                 Bundled seed catalog — the source of truth on first boot
  services/
    marketService.ts    Data access layer: backend → static snapshot → seed
    supabase.ts         Lazily-loaded Supabase client for crowd reports
  components/           UI (comparison modal, TCB dashboard, cart, reports)
  components/
    FaqAccordion.tsx    Bangla + Banglish FAQ, generated from live prices
    SeoLandingView.tsx  The /price, /bazar, /compare, /ramadan landing views
    OfflineIndicator.tsx  The "you are offline" pill
  hooks/useSeoRoute.ts  History API routing + document metadata
  utils/
    seo.ts              Routes, slugs, canonical URLs, per-route metadata
    faq.ts              The FAQ generators (questions + answers from data)
    structuredData.ts   JSON-LD: Product, AggregateOffer, FAQPage, Breadcrumb

server/                 Local Node backend (Express, port 3001)
  index.ts              REST API
  db.ts                 Persistent JSON store with atomic writes
  sync.ts               Sync engine + CLI
  audit-sync.ts         Fast diagnostic: URL coverage, stale stores, outliers
  supabase-reports.ts   Pulls crowd reports and merges them into the snapshot
  generate-daily-card.ts  Renders the social share card from the snapshot
  url-map.json          Product ID → store URLs + TCB keywords
  scrapers/
    browser.ts          Shared headless Chromium launcher
    extract.ts          ld+json → embedded JSON → DOM extraction
    chaldal.ts / shwapno.ts / meenabazar.ts
    tcb.ts              Deterministic TCB PDF parser (no LLM)
  data/store.json      Runtime store, seeded from src/data/products.ts

scripts/
  prerender-seo.ts      Writes the static SEO pages, sitemap.xml, robots.txt
  generate-icons.ts     Renders the PWA icons through a real browser

public/
  data/prices.json      Static snapshot written after each sync (tracked)
  cards/today-bazar-dor.png  The daily social card (tracked)
  sw.js                 Service worker: network-first data, cache-first assets
  manifest.webmanifest  PWA manifest
  _headers              Cloudflare Pages cache and security headers
  _redirects            Cloudflare Pages SPA fallback

supabase/
  schema.sql            The kacha_bazar_reports table, index and RLS policies
  _redirects            Cloudflare Pages SPA fallback
```

### Data flow

1. On boot the backend seeds `server/data/store.json` from `src/data/products.ts`.
2. The frontend calls `GET /api/prices`; if the backend is offline it falls back
   to `/data/prices.json`, then to the bundled seed data — so the app always works.
3. `POST /api/sync/:productId` scrapes that product's mapped store URLs and
   updates the store plus `public/data/prices.json`.
4. `POST /api/sync` runs the same process across every mapped product.

---

## SEO: static pre-rendering

`npm run build` runs Vite and then `scripts/prerender-seo.ts`, which writes
real static HTML for every product, area and landing route:

| Route | Page |
|---|---|
| `/price/<product-slug>` | One per product (56) — live prices + Bangla/Banglish FAQ |
| `/bazar/<area-slug>` | One per Dhaka area (8) — local market prices |
| `/compare/chaldal-vs-shwapno` | Store-to-store comparison |
| `/ramadan-bazar-dor` | Curated seasonal essentials |

Each page carries its own `<title>`, description, Open Graph tags, canonical
URL and JSON-LD (`Product` + `AggregateOffer` + `FAQPage` + `BreadcrumbList`).
A readable static summary is injected into the shell so crawlers that do not
run JavaScript still see live prices. `dist/sitemap.xml` and `dist/robots.txt`
are generated alongside, with `<lastmod>` taken from the snapshot's last sync.

These pages are real files, so Cloudflare Pages serves them directly;
`public/_redirects` only covers paths that have no file.

---

## Offline-first PWA

`public/sw.js` splits caching by how bad it would be to be wrong:

- `/data/prices.json` is **network-first** — a stale price is a lie, so the
  network is tried first and the cache is only a fallback.
- Static assets are **cache-first** — they do not change between deploys.
- `/api/*` is never cached.

The app is installable, and a pill appears when the connection drops so the
shopper knows they are looking at the last saved snapshot.

---

## Automated daily deployment

`.github/workflows/sync-prices.yml` runs twice a day (03:00 and 08:00 UTC =
9:00 AM and 2:00 PM Dhaka), plus on demand:

1. Scraper runs and writes `public/data/prices.json` and the social card.
2. If anything changed, the workflow commits and pushes back to `main`.
3. Cloudflare Pages rebuilds on the push — the site goes live.

The whole pipeline costs nothing: GitHub Actions on the free tier plus a
static host. A failed sync opens an issue instead of failing silently; the
site keeps serving the last good snapshot either way.

---

## Deploying to Cloudflare Pages

The site is a pure static build — there is no server to run.

| Setting | Value |
|---|---|
| Build command | `npm run build` |
| Output directory | `dist` |
| Node version | 20 |
| `SITE_URL` | your origin, e.g. `https://damkoto.pages.dev` |

The build needs no browser. `vite build` only bundles `src/`, and the
pre-renderer is a plain Node script — so `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`
builds cleanly in a CI container with no Chromium installed.

`SITE_URL` is what makes the origin swappable: set it to the `.pages.dev`
host to launch, change it to a custom domain later and rebuild. The
canonical URLs, the Open Graph tags, the sitemap and the social card all
follow it. It falls back to `VITE_SITE_URL`, then to the browser's own
origin, then to `https://damkoto.pages.dev`.

`public/_headers` sets the cache rules — immutable for fingerprinted assets,
five minutes with revalidation for the prices and the card, and `no-cache`
for the service worker so it can never go stale. `public/_redirects` falls
back unknown paths to the app shell; the pre-rendered pages are real files,
so Pages serves them directly and the rewrite never touches them.

---

## Crowd-sourced kacha bazar reports (optional)

A shopper can report the price they paid. Those reports normally land in
the local backend, but on the deployed site there is no backend — so
Supabase is the shared store, and the nightly sync folds it back into the
static snapshot.

1. Create a project at supabase.com.
2. Run `supabase/schema.sql` in the SQL editor.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (browser) and
   `SUPABASE_URL` + `SUPABASE_ANON_KEY` (GitHub Actions secrets).

The anon key is a public key by design — the RLS policies in the schema are
what protect the data: anyone may insert a report, anyone may read the last
14 days, and nobody may update or delete. A report cannot be edited because
a claim about a moment in time that can be changed in place is not
falsifiable.

A submission travels down a chain, each step a better place for it than the
next: the local backend (in development), then Supabase, then
`localStorage` — so a report is never lost, even with no network.

Page loads stay static: prices come from `/data/prices.json`, so a visitor
costs zero Supabase egress. The Supabase client is loaded lazily, only when
a report is actually submitted.

The sync merges the last seven days of reports into each area's price
range, discarding anything more than ±60% from the median — one shopper's
typo must not move a whole market's price.

Without the env vars, everything above is skipped cleanly and the site works
exactly as before.

---

## REST API

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | Status, last sync time, mapped product count |
| `GET /api/prices` | All products, latest store prices, 30-day history, crowd reports, `lastSyncedAt` |
| `POST /api/reports` | Validate and persist a kacha bazar report (flags ±60% outliers) |
| `POST /api/sync` | Full sync across mapped products (in-memory lock prevents overlap) |
| `POST /api/sync/:productId` | Sync a single product's mapped store URLs in real time |

---

## Adding live store URLs

Store product URLs must be pasted in by hand — each storefront's product page
structure differs and there is no public pricing API. Edit
`server/url-map.json`:

```json
{
  "miniket-rice-5kg": {
    "tcbKeywords": ["চাল", "সাধারণ চাল"],
    "stores": {
      "chaldal": "https://chaldal.com/product/...",
      "shwapno": "https://www.shwapno.com/product/...",
      "meenabazar": "https://meenabazaronline.com/product/..."
    }
  }
}
```

Until a URL is filled in the scraper records `"unmapped"` and the previous
price is preserved — it never invents a price. Regenerate the map (keeping any
URLs you have already added) with:

```bash
npx tsx server/generate-url-map.ts
```

### Safety guards

- A price of `0`, `NaN` or `null` is **never** written over a valid price.
- A failed scrape keeps the previous price and marks that store `stale`.
- `history30d` is capped at 30 entries, keyed by date in the `Asia/Dhaka`
  timezone.
- The TCB step fails independently — if the site or PDF format changes, the
  previous TCB rates are retained and the rest of the sync continues.
