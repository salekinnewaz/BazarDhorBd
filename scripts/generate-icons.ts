/**
 * Renders the PWA icons.
 *
 * The icon has to be a PNG for Android and Windows, and the ৳ glyph has to
 * be shaped by a real text engine — an SVG rasteriser without a Bengali
 * font would draw a tofu box. So the icons are rendered in the same
 * Playwright Chromium the scrapers use.
 *
 * The SVGs in `public/icons/` are the source of truth; this script produces
 * the PNGs from them.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ICONS_DIR = path.resolve(HERE, '../public/icons');

const SIZES = [
  { name: 'icon-192.png', size: 192, maskable: false },
  { name: 'icon-512.png', size: 512, maskable: false },
  { name: 'icon-maskable-512.png', size: 512, maskable: true },
];

async function main() {
  fs.mkdirSync(ICONS_DIR, { recursive: true });

  const browser = await chromium.launch();
  const page = await browser.newPage();

  for (const { name, size, maskable } of SIZES) {
    // A maskable icon is cropped to a circle by the launcher, so the mark
    // is scaled down to sit inside the safe zone.
    const scale = maskable ? 0.62 : 0.78;
    const fontSize = Math.round(size * (maskable ? 0.42 : 0.52));

    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<!doctype html>
<html><head>
<link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@700&display=swap" rel="stylesheet">
<style>
  html, body { margin: 0; padding: 0; width: ${size}px; height: ${size}px; }
  .icon {
    width: ${size}px; height: ${size}px;
    background: linear-gradient(135deg, #065F46 0%, #047857 60%, #059669 100%);
    border-radius: ${maskable ? '0' : Math.round(size * 0.22)}px;
    display: flex; align-items: center; justify-content: center;
    overflow: hidden;
  }
  .mark {
    font-family: 'Hind Siliguri', system-ui, sans-serif;
    font-weight: 700; font-size: ${fontSize}px; color: #fff;
    line-height: 1; transform: scale(${scale});
    display: block;
  }
</style></head>
<body><div class="icon"><span class="mark">৳</span></div></body></html>`);

    await page.evaluate(async () => {
      await document.fonts.ready;
      await document.fonts.load("700 200px 'Hind Siliguri'");
      await document.fonts.ready;
    });
    await page.waitForTimeout(300);

    const buffer = await page.screenshot({ omitBackground: false });
    fs.writeFileSync(path.join(ICONS_DIR, name), buffer);
    console.log(`[icons] wrote ${name} (${size}x${size}, ${buffer.length} bytes)`);
  }

  await browser.close();
}

main().catch((err) => {
  console.error('[icons] failed', err);
  process.exit(1);
});
