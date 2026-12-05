import { chromium, Browser, BrowserContext, Page } from 'playwright';

const DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

export const NAVIGATION_TIMEOUT_MS = 20_000;

/** How many times a navigation is retried before the scrape gives up. */
export const NAVIGATION_ATTEMPTS = 3;

let browserPromise: Promise<Browser> | null = null;

/**
 * Shared headless Chromium instance. Reused across scrapes so we do not pay
 * the browser start-up cost for every product.
 */
export async function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = chromium.launch({
      headless: true,
      args: [
        '--disable-blink-features=AutomationControlled',
        '--disable-dev-shm-usage',
        '--no-sandbox',
      ],
    });
  }
  return browserPromise;
}

export async function closeBrowser(): Promise<void> {
  if (!browserPromise) return;
  try {
    const browser = await browserPromise;
    await browser.close();
  } catch {
    // ignore close failures
  }
  browserPromise = null;
}

export interface BrowserSession {
  context: BrowserContext;
  close: () => Promise<void>;
}

/**
 * Create a browser context tuned for scraping: desktop UA, Bangladeshi
 * locale, and heavy asset types blocked so pages load fast.
 */
export async function createSession(): Promise<BrowserSession> {
  const browser = await getBrowser();
  const context = await browser.newContext({
    userAgent: DESKTOP_USER_AGENT,
    locale: 'bn-BD',
    timezoneId: 'Asia/Dhaka',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    extraHTTPHeaders: {
      'Accept-Language': 'bn-BD,bn;q=0.9,en-US;q=0.8,en;q=0.7',
    },
  });

  // Block heavy resources — images, fonts, media and stylesheets rarely
  // affect price extraction but dominate page load time.
  await context.route('**/*', (route) => {
    const type = route.request().resourceType();
    if (type === 'image' || type === 'font' || type === 'media') {
      return route.abort();
    }
    return route.continue();
  });

  return {
    context,
    close: () => context.close(),
  };
}

/** Polite jitter between requests so we never hammer a storefront. */
export function politeDelay(): Promise<void> {
  const ms = 1500 + Math.random() * 1500;
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Navigate with a retry.
 *
 * Storefronts occasionally stall on `domcontentloaded` — a stalled CDN asset
 * is enough to blow the navigation budget. Since a failed navigation means no
 * price at all, it is worth trying again before giving up on the product.
 */
export async function gotoWithRetry(
  page: Page,
  url: string,
  attempts = NAVIGATION_ATTEMPTS,
): Promise<void> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: NAVIGATION_TIMEOUT_MS,
      });
      return;
    } catch (err) {
      lastError = err;
      if (attempt < attempts) {
        // Back off a little before retrying.
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`navigation failed for ${url}`);
}
