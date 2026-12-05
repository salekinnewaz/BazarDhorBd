import { CrowdPriceReport, DhakaAreaId, Language, Product } from '../types';
import { formatDecimal, formatNumber, formatTaka } from './i18n';
import { getLocalBazarRange, getLowestOnlineOffer } from './optimizer';
import { SITE_HOST } from './seo';

/**
 * "আজকের দর কার্ড" — the shareable price card.
 *
 * A shopper who finds a good price wants to tell someone about it. The card
 * turns a price comparison into a picture they can post in a Facebook group
 * or send on WhatsApp, which is how the app spreads.
 *
 * The card is drawn on a 1200x630 canvas — the Open Graph image ratio, which
 * is what Facebook, WhatsApp and X all crop to.
 */

export const PRICE_CARD_WIDTH = 1200;
export const PRICE_CARD_HEIGHT = 630;

/** The font the card is drawn in. */
const CARD_FONT = "'Hind Siliguri', system-ui, sans-serif";

/** The monospaced face used for the price figures. */
const CARD_MONO_FONT = "'IBM Plex Mono', ui-monospace, monospace";

/** The brand's greens, matching the app's palette. */
const COLORS = {
  ink: '#0F1715',
  body: '#334155',
  muted: '#64748B',
  emeraldDark: '#065F46',
  emerald: '#047857',
  emeraldLight: '#D1FAE5',
  emeraldPale: '#ECFDF5',
  rose: '#BE123C',
  roseLight: '#FFE4E6',
  slate: '#64748B',
  slateLight: '#F1F5F9',
  line: '#DDE6E2',
  paper: '#FFFFFF',
  wash: '#F6F8F7',
};

export interface PriceCardData {
  /** The product's name in the chosen language. */
  productName: string;
  /** The pack size — "৫ কেজি বস্তা". */
  packLabel: string;
  /** The brand, for context. */
  brand: string;
  /** Today's date, already localised. */
  dateLabel: string;
  /** The selected area's name. */
  areaLabel: string;
  /** The TCB government's reference band. */
  tcbMin: number;
  tcbMax: number;
  /** The local kacha bazar's band for the selected area. */
  localMin: number;
  localMax: number;
  /** The name of the kacha bazar the local band came from. */
  localBazarLabel: string;
  /** The cheapest online offer and the store it came from. */
  onlinePrice: number;
  onlineStoreLabel: string;
  /** The 7-day change, in percent. */
  weeklyChangePercent: number;
  /** The unit price, already divided down. */
  perUnitPrice: number;
  perUnitLabel: string;
}

/**
 * Gather everything the card needs from the product.
 *
 * The card compares three prices — the government's rate, the local bazar's
 * rate, and the cheapest online offer — because those are the three numbers
 * a shopper actually argues with a vendor about.
 */
export function buildPriceCardData(
  product: Product,
  lang: Language,
  areaId: DhakaAreaId,
  crowdReports: CrowdPriceReport[],
  dateLabel: string,
): PriceCardData {
  const lowest = getLowestOnlineOffer(product);
  const localRange = getLocalBazarRange(product, areaId, crowdReports);
  const areaLabel = areaId;

  return {
    productName: lang === 'bn' ? product.nameBn : product.nameEn,
    packLabel: lang === 'bn' ? product.packLabelBn : product.packLabelEn,
    brand: lang === 'bn' ? product.brandBn : product.brandEn,
    dateLabel,
    areaLabel,
    tcbMin: product.tcbRange.min,
    tcbMax: product.tcbRange.max,
    localMin: localRange.min,
    localMax: localRange.max,
    localBazarLabel:
      lang === 'bn' ? localRange.bazarLabelBn : localRange.bazarLabelEn,
    onlinePrice: lowest.price,
    onlineStoreLabel: lowest.platformId,
    weeklyChangePercent: product.weeklyChangePercent,
    perUnitPrice: 0,
    perUnitLabel: lang === 'bn' ? product.perUnitLabelBn : product.perUnitLabelEn,
  };
}

/** Round the corners of a rectangle. */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/** Draw text, shrinking the size until it fits the given width. */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight = '600',
  family = CARD_FONT,
): number {
  let size = startSize;
  ctx.font = `${weight} ${size}px ${family}`;
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size -= 1;
    ctx.font = `${weight} ${size}px ${family}`;
  }
  return size;
}

/**
 * Render the price card onto a canvas.
 *
 * The caller is responsible for awaiting `document.fonts.ready` first — the
 * Bengali glyphs are only shaped correctly once Hind Siliguri has loaded,
 * and a canvas draws with whatever font is available at draw time.
 */
export function renderPriceCard(
  canvas: HTMLCanvasElement,
  data: PriceCardData,
  lang: Language,
  areaName: string,
  onlineStoreName: string,
): HTMLCanvasElement {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas context unavailable');

  canvas.width = PRICE_CARD_WIDTH;
  canvas.height = PRICE_CARD_HEIGHT;

  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  /* ---------------- Background ---------------- */

  ctx.fillStyle = COLORS.wash;
  ctx.fillRect(0, 0, PRICE_CARD_WIDTH, PRICE_CARD_HEIGHT);

  // A soft emerald wash in the corner, so the card is recognisable at a
  // glance in a crowded feed.
  const glow = ctx.createRadialGradient(
    PRICE_CARD_WIDTH,
    -80,
    40,
    PRICE_CARD_WIDTH,
    -80,
    620,
  );
  glow.addColorStop(0, 'rgba(16, 185, 129, 0.18)');
  glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, PRICE_CARD_WIDTH, PRICE_CARD_HEIGHT);

  /* ---------------- Header band ---------------- */

  const HEADER_H = 128;
  const header = ctx.createLinearGradient(0, 0, PRICE_CARD_WIDTH, HEADER_H);
  header.addColorStop(0, '#065F46');
  header.addColorStop(0.6, '#047857');
  header.addColorStop(1, '#059669');
  ctx.fillStyle = header;
  ctx.fillRect(0, 0, PRICE_CARD_WIDTH, HEADER_H);

  // Brand mark
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  roundRect(ctx, 48, 30, 62, 62, 18);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 38px ${CARD_FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('৳', 79, 72);
  ctx.textAlign = 'left';

  // Brand name
  ctx.fillStyle = '#D1FAE5';
  ctx.font = `600 26px ${CARD_FONT}`;
  ctx.fillText(lang === 'bn' ? 'বাজারদর বিডি' : 'BazarDor BD', 126, 54);

  // The card's own title
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 30px ${CARD_FONT}`;
  const title = lang === 'bn' ? 'আজকের দর কার্ড' : "Today's Price Card";
  ctx.fillText(title, 126, 94);

  // Date and area, right-aligned
  ctx.textAlign = 'right';
  ctx.fillStyle = '#A7F3D0';
  ctx.font = `500 22px ${CARD_FONT}`;
  ctx.fillText(data.dateLabel, PRICE_CARD_WIDTH - 48, 58);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 26px ${CARD_FONT}`;
  ctx.fillText(areaName, PRICE_CARD_WIDTH - 48, 92);
  ctx.textAlign = 'left';

  /* ---------------- Product title ---------------- */

  const titleY = HEADER_H + 62;
  ctx.fillStyle = COLORS.ink;
  const nameSize = fitText(
    ctx,
    data.productName,
    PRICE_CARD_WIDTH - 320,
    46,
    26,
    '700',
  );
  ctx.font = `700 ${nameSize}px ${CARD_FONT}`;
  ctx.fillText(data.productName, 48, titleY);

  ctx.fillStyle = COLORS.muted;
  ctx.font = `400 21px ${CARD_FONT}`;
  const packSize = fitText(
    ctx,
    `${data.brand} · ${data.packLabel}`,
    PRICE_CARD_WIDTH - 320,
    21,
    15,
    '400',
  );
  ctx.font = `400 ${packSize}px ${CARD_FONT}`;
  ctx.fillText(`${data.brand} · ${data.packLabel}`, 48, titleY + 32);

  /* ---------------- 7-day trend badge ---------------- */

  const isDrop = data.weeklyChangePercent < 0;
  const isHike = data.weeklyChangePercent > 0;
  const badgeText = isDrop
    ? `▼ ${formatDecimal(Math.abs(data.weeklyChangePercent), lang)}%`
    : isHike
      ? `▲ ${formatDecimal(Math.abs(data.weeklyChangePercent), lang)}%`
      : `— ${formatDecimal(Math.abs(data.weeklyChangePercent), lang)}%`;
  const badgeLabel =
    lang === 'bn'
      ? isDrop
        ? '৭ দিনে কমেছে'
        : isHike
          ? '৭ দিনে বেড়েছে'
          : '৭ দিনে অপরিবর্তিত'
      : isDrop
        ? 'Down over 7 days'
        : isHike
          ? 'Up over 7 days'
          : 'Flat over 7 days';

  ctx.font = `600 18px ${CARD_FONT}`;
  const badgeW = Math.max(
    ctx.measureText(badgeText).width + 34,
    ctx.measureText(badgeLabel).width + 34,
  );
  const badgeX = PRICE_CARD_WIDTH - 48 - badgeW;
  const badgeY = HEADER_H + 26;

  ctx.fillStyle = isHike ? COLORS.roseLight : COLORS.emeraldLight;
  roundRect(ctx, badgeX, badgeY, badgeW, 62, 14);
  ctx.fill();

  ctx.fillStyle = isHike ? COLORS.rose : COLORS.emeraldDark;
  ctx.font = `700 21px ${CARD_FONT}`;
  ctx.fillText(badgeText, badgeX + 17, badgeY + 27);
  ctx.fillStyle = COLORS.body;
  ctx.font = `500 15px ${CARD_FONT}`;
  ctx.fillText(badgeLabel, badgeX + 17, badgeY + 49);

  /* ---------------- The three comparison boxes ---------------- */

  const BOX_TOP = 262;
  const BOX_H = 210;
  const BOX_GAP = 20;
  const BOX_W = (PRICE_CARD_WIDTH - 96 - BOX_GAP * 2) / 3;
  const BOX_X0 = 48;

  const boxes = [
    {
      label: lang === 'bn' ? 'টিসিবি সরকারি দর' : 'TCB Govt Rate',
      value: `${formatTaka(data.tcbMin, lang)}–${formatNumber(data.tcbMax, lang)}`,
      caption: lang === 'bn' ? 'সরকারি রেফারেন্স দর' : 'Official reference rate',
      accent: COLORS.slate,
      tint: COLORS.slateLight,
      tintInk: COLORS.slate,
      highlight: false,
    },
    {
      label: lang === 'bn' ? 'স্থানীয় কাঁচাবাজার' : 'Local Kacha Bazar',
      value: `${formatTaka(data.localMin, lang)}–${formatNumber(data.localMax, lang)}`,
      caption: data.localBazarLabel,
      accent: '#B45309',
      tint: '#FEF3C7',
      tintInk: '#92400E',
      highlight: false,
    },
    {
      label: lang === 'bn' ? 'সর্বনিম্ন অনলাইন স্টোর' : 'Lowest Online Store',
      value: formatTaka(data.onlinePrice, lang),
      caption: onlineStoreName,
      accent: COLORS.emeraldDark,
      tint: COLORS.emeraldPale,
      tintInk: COLORS.emeraldDark,
      highlight: true,
    },
  ];

  boxes.forEach((box, index) => {
    const x = BOX_X0 + index * (BOX_W + BOX_GAP);

    ctx.fillStyle = COLORS.paper;
    roundRect(ctx, x, BOX_TOP, BOX_W, BOX_H, 18);
    ctx.fill();

    // The highlighted box gets a ring so the eye lands on the best price.
    ctx.strokeStyle = box.highlight ? COLORS.emerald : COLORS.line;
    ctx.lineWidth = box.highlight ? 3 : 1.5;
    roundRect(ctx, x, BOX_TOP, BOX_W, BOX_H, 18);
    ctx.stroke();

    // A coloured cap along the top of the box.
    ctx.fillStyle = box.accent;
    roundRect(ctx, x, BOX_TOP, BOX_W, 7, 4);
    ctx.fill();

    ctx.fillStyle = COLORS.muted;
    ctx.font = `600 18px ${CARD_FONT}`;
    ctx.fillText(box.label, x + 22, BOX_TOP + 46);

    ctx.fillStyle = box.tintInk;
    const valueSize = fitText(
      ctx,
      box.value,
      BOX_W - 44,
      38,
      22,
      '700',
      CARD_MONO_FONT,
    );
    ctx.font = `700 ${valueSize}px ${CARD_MONO_FONT}`;
    ctx.fillText(box.value, x + 22, BOX_TOP + 108);

    // The caption sits in a soft pill so it reads as a label, not a price.
    ctx.font = `500 16px ${CARD_FONT}`;
    const capW = Math.min(ctx.measureText(box.caption).width + 22, BOX_W - 44);
    ctx.fillStyle = box.tint;
    roundRect(ctx, x + 22, BOX_TOP + 132, capW, 32, 9);
    ctx.fill();

    ctx.fillStyle = box.tintInk;
    ctx.font = `500 15px ${CARD_FONT}`;
    ctx.fillText(
      box.caption,
      x + 22 + 11,
      BOX_TOP + 154,
    );
  });

  /* ---------------- Footer ---------------- */

  const FOOTER_Y = PRICE_CARD_HEIGHT - 62;
  ctx.strokeStyle = COLORS.line;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(48, FOOTER_Y - 26);
  ctx.lineTo(PRICE_CARD_WIDTH - 48, FOOTER_Y - 26);
  ctx.stroke();

  ctx.fillStyle = COLORS.emeraldDark;
  ctx.font = `700 26px ${CARD_FONT}`;
  ctx.fillText(SITE_HOST, 48, FOOTER_Y + 8);

  ctx.textAlign = 'right';
  ctx.fillStyle = COLORS.body;
  ctx.font = `500 18px ${CARD_FONT}`;
  ctx.fillText(
    lang === 'bn'
      ? 'বাজার করার আগে দাম যাচাই করুন'
      : 'Check the price before you shop',
    PRICE_CARD_WIDTH - 48,
    FOOTER_Y + 8,
  );
  ctx.textAlign = 'left';

  return canvas;
}

/**
 * Turn the canvas into a PNG blob.
 *
 * `toBlob` is used rather than `toDataURL` because a data URL inflates the
 * payload by a third, and the Web Share API wants a `File` anyway.
 */
export function canvasToBlob(
  canvas: HTMLCanvasElement,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('canvas could not be encoded to PNG'));
    }, 'image/png');
  });
}

/** A filename for the downloaded card. */
export function priceCardFileName(
  product: Product,
  dateLabel: string,
): string {
  const slug = product.id.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const date = dateLabel.replace(/[^0-9]+/g, '-');
  return `bazar-dor-${slug}-${date}.png`;
}
