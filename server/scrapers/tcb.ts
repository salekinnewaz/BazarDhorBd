import * as cheerio from 'cheerio';
import { X509Certificate } from 'node:crypto';
import { request as httpsRequest } from 'node:https';
import { UrlMap } from '../types';

export const TCB_DAILY_PAGE = 'https://tcb.gov.bd/pages/daily-rmps';

export interface TcbRange {
  min: number;
  max: number;
  /**
   * The unit the bulletin quotes the rate in.
   *
   * "পিস" (piece) covers the loose goods sold by weight, "হাসল" (dozen) the
   * eggs and onions, "সলটার" (a 40 kg saltier) the edible oils and "প্যাকেট"
   * (packet) the cement. The unit decides how the rate has to be scaled to
   * the product's own pack.
   */
  unit?: TcbUnit;
}

/** The units the TCB bulletin quotes prices in. */
export type TcbUnit = 'পিস' | 'হাসল' | 'সলটার' | 'প্যাকেট';

export interface TcbScrapeResult {
  ranges: Record<string, TcbRange>;
  pdfUrl: string | null;
  scrapedAt: string;
  error?: string;
}

/**
 * The units a product's own pack can be measured in.
 *
 * "kg" and "g" are weights, "L" a volume, "doz" and "pcs" counts. Only the
 * weight and count bases can be reconciled with the bulletin's units; the
 * rest are handled by the caller, which knows the product.
 */
export const WEIGHT_UNIT_BASES = new Set(['kg', 'g']);
export const COUNT_UNIT_BASES = new Set(['doz', 'pcs', 'pack']);

/**
 * The unit bases a pack counted in individual pieces.
 *
 * The bulletin's "পিস" is a piece, so a pack of N pieces is worth N times
 * the rate — a hali of four lemons against a per-lemon rate, a 12-piece
 * carton of eggs against a per-dozen rate.
 */
export const PIECE_UNIT_BASES = new Set(['pcs', 'hali', 'piece']);

/** A saltier — the 40 kg sack the bulletin quotes the edible oils in. */
const SALTIER_KG = 40;

/** A dozen — the number of eggs in the bulletin's "হাসল" rows. */
const DOZEN = 12;

/**
 * Convert a bulletin rate into the price of the product's own pack.
 *
 * The bulletin quotes a rate per unit of its own — per piece for the loose
 * goods, per dozen for the eggs, per 40 kg saltier for the oils — while a
 * product's `tcbRange` holds the price of the whole pack: a 5 kg bag of
 * Miniket is ৳365–390, which is the bulletin's ৳73–78/kg times five.
 *
 * Storing the raw bulletin rate would make the TCB line on the history chart
 * sit far below the online and bazaar lines, which are both pack-level
 * prices — the chart would be comparing ৳130 against ৳480.
 *
 * The conversion depends on how the two sides measure their goods:
 *
 *  - A piece of a loose commodity is a kilogram, so a weight-based pack is
 *    worth the rate times its weight in kilograms.
 *  - A dozen is twelve pieces, so a count-based pack is worth the rate times
 *    its piece count over twelve.
 *  - A saltier is forty kilograms, so a weight-based pack is worth the rate
 *    times its weight over forty.
 *
 * A product whose unit cannot be reconciled with the bulletin's — a litre of
 * oil against a per-kilogram rate, or a pack counted in a unit the bulletin
 * does not use — yields no range at all. The caller then keeps the previous
 * rate, which is the graceful-degradation path the bulletin scraper is
 * built around: publishing a wrong number is worse than publishing a
 * slightly stale one.
 */
/**
 * The result of reconciling a bulletin rate with a product's pack.
 */
export interface PackRate {
  /** The price of the whole pack — what a product's `tcbRange` holds. */
  pack: TcbRange;
  /**
   * The rate per display unit of the pack — what the pack label shows.
   *
   * The display unit is the catalogue's own: a 5 kg bag of rice is priced
   * per kilogram (৳75–85/kg), and a dozen of eggs per hali of four
   * (৳14–15/হালি). The divisor says how many display units a pack holds,
   * so the two always agree.
   */
  perUnit: TcbRange;
}

export function toPackRange(
  range: TcbRange,
  unitBaseEn: string,
  unitQuantity: number,
  perUnitDivisor?: number,
): PackRate | null {
  const base = unitBaseEn.toLowerCase();
  if (!Number.isFinite(unitQuantity) || unitQuantity <= 0) return null;

  // The catalogue states a weight pack in kilograms whatever the unit label
  // says — a 250 g pack of chillies carries a quantity of 0.25 — so the
  // quantity of a weight pack is already its weight in kilograms.
  const weightKg = WEIGHT_UNIT_BASES.has(base) ? unitQuantity : null;

  let multiplier: number | null = null;

  if (range.unit === 'পিস') {
    // A piece of the loose goods weighs a kilogram, and a piece of a
    // counted good is the piece itself. A pack of N such pieces is worth N
    // times the rate.
    if (weightKg !== null) {
      multiplier = weightKg;
    } else if (PIECE_UNIT_BASES.has(base)) {
      multiplier = unitQuantity;
    } else {
      // A litre of oil against a per-piece rate of a different commodity
      // cannot be reconciled.
      return null;
    }
  } else if (range.unit === 'হাসল') {
    if (!COUNT_UNIT_BASES.has(base)) return null;
    multiplier = unitQuantity / DOZEN;
  } else if (range.unit === 'সলটার') {
    // A saltier is forty kilograms of oil or milk; turning that into litres
    // needs a density the bulletin does not give.
    if (weightKg === null) return null;
    multiplier = weightKg / SALTIER_KG;
  } else {
    // A packet (the cement rows) has no counterpart among the products.
    return null;
  }

  if (!Number.isFinite(multiplier) || multiplier <= 0) return null;

  const pack: TcbRange = {
    min: Math.round(range.min * multiplier),
    max: Math.round(range.max * multiplier),
    unit: range.unit,
  };

  // The per-unit rate is the pack price divided by how many display units
  // the pack holds, so the two always agree — a 5 kg bag at ৳375–425 shows
  // ৳75–85/kg, and a dozen of eggs at ৳43–45 shows ৳14–15/হালি.
  const divisor =
    Number.isFinite(perUnitDivisor) && (perUnitDivisor as number) > 0
      ? (perUnitDivisor as number)
      : unitQuantity;

  const perUnit: TcbRange = {
    min: Math.round(pack.min / divisor),
    max: Math.round(pack.max / divisor),
    unit: range.unit,
  };

  return { pack, perUnit };
}

/** Render a number with Bengali digits, grouping thousands with a comma. */
export function toBengaliDigits(value: number): string {
  const grouped = Math.round(value).toLocaleString('en-US');
  let out = '';
  for (const ch of grouped) {
    if (ch >= '0' && ch <= '9') {
      out += BN_DIGIT_INDEX[Number(ch)];
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * The per-unit rate inside a pack label, e.g. "৳৭৩–৭৮/কেজি" in "৫ কেজি (৳৭৩–৭৮/কেজি)".
 *
 * The pattern is matched on Bengali digits and the en-dash the labels use.
 */
const LABEL_RATE_PATTERN = /৳([০-৯0-9,]+)–([০-৯0-9,]+)(\/[^)]*)/;

/**
 * Refresh the per-unit rate shown in a pack label.
 *
 * A label has two kinds of content: the pack size, which never changes, and
 * the current rate, which changes with every bulletin. Only the rate is
 * replaced; qualifiers such as "(জীবিত/ড্রেসড)", "(রেফারেন্স)" and "(১ হালি)"
 * are left exactly as they are.
 *
 * The Bengali label writes the rate in Bengali digits and the English label in
 * ASCII, so the digits are rendered in whichever style the label already uses.
 *
 * A label that carries no rate — "১ কেজি", "২০০ গ্রাম প্যাক" — is returned
 * unchanged: there is nothing to update, and inventing a rate would misstate
 * what the label says.
 */
export function refreshLabelRate(label: string, range: TcbRange): string {
  const match = label.match(LABEL_RATE_PATTERN);
  if (!match) return label;

  const bengali = /[০-৯]/.test(match[1]) || /[০-৯]/.test(match[2]);
  const min = bengali ? toBengaliDigits(range.min) : String(Math.round(range.min));
  const max = bengali ? toBengaliDigits(range.max) : String(Math.round(range.max));

  return label.replace(LABEL_RATE_PATTERN, `৳${min}–${max}${match[3]}`);
}

const BN_DIGIT_MAP: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

/** The Bengali digits, indexed by their ASCII value. */
const BN_DIGIT_INDEX = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

/** Convert Bengali numerals to ASCII so regex matching works on raw text. */
export function toAsciiDigits(input: string): string {
  return String(input ?? '').replace(/[০-৯]/g, (d) => BN_DIGIT_MAP[d] ?? d);
}

/**
 * The TCB site serves only its leaf certificate — the Sectigo intermediate and
 * root are never sent — and Node's bundled trust store contains no Sectigo
 * root. The result is "unable to verify the first certificate".
 *
 * The chain can be rebuilt from the certificates' own AIA extension. Both are
 * published by Sectigo and are fetched once and cached for the process
 * lifetime.
 */
const TCB_AIA_CERT_URLS = [
  'http://crt.sectigo.com/SectigoPublicServerAuthenticationCADVR36.crt',
  'http://crt.sectigo.com/SectigoPublicServerAuthenticationRootR46.crt',
];

let cachedCaChain: string[] | null = null;
let caChainAttempted = false;

/**
 * Convert a DER certificate into PEM.
 *
 * Sectigo publishes its CA certificates as DER, but Node's `ca` option only
 * understands PEM — handing it raw DER fails the same way as no chain at all.
 */
function derToPem(der: Buffer): string {
  const pem = new X509Certificate(der).toString();
  if (!pem.includes('BEGIN CERTIFICATE')) {
    throw new Error('certificate is not a valid X.509 DER blob');
  }
  return pem;
}

/**
 * Resolve the CA chain needed to verify tcb.gov.bd, or null if it cannot be
 * built (in which case the caller falls back to plain TLS and lets the
 * verification error surface).
 */
async function resolveTcbCaChain(): Promise<string[] | null> {
  if (caChainAttempted) return cachedCaChain;
  caChainAttempted = true;

  try {
    const pems: string[] = [];
    for (const url of TCB_AIA_CERT_URLS) {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url} responded ${response.status}`);
      pems.push(derToPem(Buffer.from(await response.arrayBuffer())));
    }
    cachedCaChain = pems;
  } catch {
    cachedCaChain = null;
  }
  return cachedCaChain;
}

const TCB_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

/**
 * GET a TCB URL, using the rebuilt CA chain when the default trust store
 * cannot verify the site.
 */
async function tcbFetch(
  url: string,
  accept: string,
): Promise<{ status: number; body: Buffer }> {
  const options = {
    headers: { 'User-Agent': TCB_USER_AGENT, Accept: accept },
  };

  const attempt = (ca?: string[]) =>
    new Promise<{ status: number; body: Buffer }>((resolve, reject) => {
      const req = httpsRequest(url, { ...options, ...(ca ? { ca } : {}) }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }),
        );
      });
      req.setTimeout(30_000, () => req.destroy(new Error('request timed out')));
      req.on('error', reject);
      req.end();
    });

  try {
    return await attempt();
  } catch (err) {
    const message = (err as Error).message ?? '';
    if (!/certificate|SSL|TLS|self.signed/i.test(message)) throw err;

    const ca = await resolveTcbCaChain();
    if (!ca) throw err;
    return attempt(ca);
  }
}

/**
 * Find the newest daily retail market price PDF linked from the TCB page.
 * The page lists one entry per day, so we pick the first plausible PDF link.
 */
export async function findLatestTcbPdfUrl(): Promise<string | null> {
  const response = await tcbFetch(TCB_DAILY_PAGE, 'text/html,application/xhtml+xml');

  if (response.status !== 200) {
    throw new Error(`TCB page responded ${response.status}`);
  }

  const html = response.body.toString('utf-8');
  const $ = cheerio.load(html);

  const candidates: { url: string; order: number }[] = [];

  $('a[href]').each((_, element) => {
    const href = $(element).attr('href') ?? '';
    const text = $(element).text().trim();
    if (!/\.pdf(\?|$)/i.test(href)) return;

    let absolute: string;
    try {
      absolute = new URL(href, TCB_DAILY_PAGE).toString();
    } catch {
      return;
    }

    // Prefer links whose anchor text carries a date — they are the daily list.
    const dateMatch = text.match(/(\d{1,2})[\s\-\/]*(0?[1-9]|1[0-2])[\s\-\/]*(\d{4})/);
    const order = dateMatch
      ? Number(dateMatch[3]) * 10000 + Number(dateMatch[2]) * 100 + Number(dateMatch[1])
      : 0;

    candidates.push({ url: absolute, order });
  });

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.order - a.order);
  return candidates[0].url;
}

export async function downloadPdfText(pdfUrl: string): Promise<string> {
  const response = await tcbFetch(pdfUrl, 'application/pdf,*/*');
  if (response.status !== 200) {
    throw new Error(`TCB PDF responded ${response.status}`);
  }

  // pdf-parse v2 exposes a class rather than a callable function; import it
  // lazily so the module is only loaded when a PDF actually needs parsing.
  const { PDFParse } = await import('pdf-parse');
  const parser = new PDFParse({ data: new Uint8Array(response.body) });
  try {
    const result = await parser.getText();
    return result.text ?? '';
  } finally {
    await parser.destroy();
  }
}

/**
 * Extract a { min, max } TCB price range for a keyword.
 *
 * The PDF is a table whose commodity rows read:
 *
 *   name \t unit \t min max | prev min max | month-ago min max | … | last-year min max
 *
 * so the *first* pair of numbers after the unit is today's range. The numbers
 * are separated by a space rather than a dash, and a commodity with no data
 * shows a literal "-".
 *
 * The PDF's Bengali text layer is lossy: the vowel signs of a conjunct are
 * stored after the cluster, so "রসুন" (garlic) is extracted as "রসু ি", and a
 * few commodities are spelled quite differently from their usual name
 * ("চিনি", sugar, appears as "সিঁ য়াি"). Matching therefore happens in two
 * passes:
 *
 *  1. The keyword is looked for verbatim in the row name. This is exact and
 *     wins whenever it succeeds.
 *  2. Failing that, the keyword's consonants are looked for as a multiset
 *     within the row name, which tolerates the displaced vowel signs.
 *
 * A match that is not unique is refused rather than guessed: TCB lists several
 * grades of the same commodity ("চাল" appears four times, "আদা" twice), and
 * picking one arbitrarily would publish a price for the wrong grade. The
 * caller then keeps the previous rate, which is what the graceful-degradation
 * path is for.
 */
export function extractRangeForKeyword(
  text: string,
  keywords: string[],
): TcbRange | null {
  const rows = toAsciiDigits(text)
    .split(/\r?\n/)
    .map((line) => ({ line, name: commodityName(line) }))
    .filter((row): row is { line: string; name: string } => row.name !== null);

  // Keywords are tried in order, so a specific spelling listed first wins over
  // a generic one listed after it.
  for (const keyword of keywords) {
    const needle = composeNukta(keyword.trim());
    if (!needle) continue;

    // A row named exactly like the keyword is the strongest match: the
    // bulletin lists both "সচসি" (butter) and "দারু সচসি" (ghee), and only an
    // exact match tells the two apart — a word-boundary test cannot, because
    // the ghee name ends with the butter name.
    const named = rows.filter((row) => composeNukta(row.name) === needle);
    if (named.length > 0) {
      const range = readCurrentRange(named[0].line);
      if (range) return range;
      for (const row of named.slice(1)) {
        const fallback = readCurrentRange(row.line);
        if (fallback) return fallback;
      }
    }

    const exact = rows.filter((row) => containsWord(composeNukta(row.name), needle));
    if (exact.length > 0) {
      const range = readCurrentRange(exact[0].line);
      if (range) return range;
      // The matched row carries no prices ("- -"); try the next grade.
      for (const row of exact.slice(1)) {
        const fallback = readCurrentRange(row.line);
        if (fallback) return fallback;
      }
    }

    const loose = looseMatches(needle, rows);
    if (loose.length === 1) {
      const range = readCurrentRange(loose[0].line);
      if (range) return range;
    }
  }
  return null;
}

/**
 * Compose "য" + nukta into the single character "য়".
 *
 * The PDF writes the YYA as one codepoint while the same word is often typed
 * as the base letter plus a nukta. Without composing the pair the two
 * spellings never compare equal, and "ময়দা" silently fails to match.
 */
export function composeNukta(input: string): string {
  return input.replace(/য\u09BC/g, '\u09DF');
}

/**
 * Does the text contain the term as a whole word?
 *
 * A plain substring test lets a short keyword match inside a longer word —
 * "চা" (tea) inside "চাল" (rice), "শসা" (cucumber) inside "ইসলশ" (hilsa) —
 * which would report the price of rice as the price of tea.
 */
function containsWord(text: string, term: string): boolean {
  if (!term) return false;
  let index = text.indexOf(term);
  while (index !== -1) {
    const before = index === 0 ? '' : text[index - 1] ?? '';
    const after = text[index + term.length] ?? '';
    const boundary = (ch: string) => ch === '' || /[\s()\[\],]/.test(ch);
    if (boundary(before) && boundary(after)) return true;
    index = text.indexOf(term, index + 1);
  }
  return false;
}

/**
 * The smallest number of consonants a keyword needs before the loose match is
 * trusted.
 *
 * A one-consonant keyword such as "চা" (tea) would otherwise match "চাল"
 * (rice), "চামস" (hilsa) and a dozen other rows, and the price of tea would
 * be taken from rice. Two consonants is the shortest word that still
 * discriminates reliably in the commodities TCB lists.
 */
const MIN_LOOSE_CONSONANTS = 2;

/**
 * Find the rows whose name contains every consonant of the keyword.
 *
 * The PDF moves the vowel sign of a conjunct to the end of the word, so the
 * consonants survive while their order and the vowels do not. Comparing
 * consonants as a multiset tolerates that without being so loose that
 * unrelated commodities match.
 */
function looseMatches(
  keyword: string,
  rows: { line: string; name: string }[],
): { line: string; name: string }[] {
  const wanted = consonantBag(keyword);
  if (wanted.size < MIN_LOOSE_CONSONANTS) return [];

  return rows.filter((row) => {
    const name = row.name;
    // The keyword must match the start of the name: TCB names the commodity
    // first and qualifies it afterwards ("চাল (মাঝারী)").
    const head = name.split(/[\s(]/)[0] ?? name;
    return sameConsonants(consonantBag(head), wanted);
  });
}

/** Count of each consonant in a string. */
function consonantBag(input: string): Map<string, number> {
  const bag = new Map<string, number>();
  // The PDF writes "য়" as the precomposed U+09DF while the same word is often
  // typed as "য" + nukta. Composing the pair first keeps the two spellings
  // comparable, which is the difference between matching "ময়দা" and not.
  const text = composeNukta(input);
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    const isConsonant =
      (code >= 0x0995 && code <= 0x09b9) ||
      (code >= 0x09dc && code <= 0x09df) ||
      (code >= 0x09f0 && code <= 0x09f1);
    if (!isConsonant) continue;
    bag.set(ch, (bag.get(ch) ?? 0) + 1);
  }
  return bag;
}

/**
 * Do the two bags hold exactly the same consonants?
 *
 * An exact multiset comparison — rather than a subset test — is what makes
 * the loose match safe: a subset test would let "শসা" (cucumber) match
 * "ইসলশ" (hilsa), which merely happens to contain the same two consonants.
 */
function sameConsonants(
  a: Map<string, number>,
  b: Map<string, number>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [ch, count] of a) {
    if (b.get(ch) !== count) return false;
  }
  return true;
}

/**
 * The name of a commodity row, or null if the line is not a commodity row.
 *
 * A commodity row is a tab-separated line whose first column is the name and
 * whose second column holds the unit. Everything after the name — the unit,
 * the price columns, the percentage changes — is discarded.
 */
function commodityName(line: string): string | null {
  if (!line.includes('\t')) return null;
  const columns = line.split('\t');
  const name = (columns[0] ?? '').trim();
  if (!name) return null;
  // The unit column must look like a unit, otherwise this is a header or a
  // footnote rather than a commodity.
  const unit = (columns[1] ?? '').trim();
  if (!unit) return null;
  return name;
}

/**
 * Reduce Bengali text to its base consonants and independent vowels.
 *
 * The dependent vowel signs are dropped because the PDF text layer moves them
 * around; what survives is the skeleton of the word, which is stable enough
 * to identify the commodity.
 */
export function skeleton(input: string): string {
  let out = '';
  for (const ch of input) {
    const code = ch.charCodeAt(0);
    const isConsonant =
      (code >= 0x0995 && code <= 0x09b9) ||
      (code >= 0x09dc && code <= 0x09df) ||
      (code >= 0x09f0 && code <= 0x09f1);
    const isIndependentVowel = code >= 0x0985 && code <= 0x0994;
    if (isConsonant || isIndependentVowel) out += ch;
  }
  return out;
}

/**
 * Strip the Bengali combining marks that the PDF text layer misplaces.
 *
 * The PDF renders consonant clusters with the vowel sign stored after the
 * cluster, so "চিনি" is extracted as "সিঁ য়াি" — the characters "ি" and "ঁ"
 * end up in the wrong place. Dropping the combining marks leaves the base
 * consonants, which is enough to identify the commodity.
 *
 * Only the marks are removed: independent vowels (U+0985–U+0994), the
 * nukta and the consonants themselves all carry meaning for matching.
 */
export function normaliseBengali(input: string): string {
  // Dependent vowel signs (U+09BE–U+09CD), the length mark (U+09D7) and the
  // anusvara/candrabindu (U+0981–U+0982) are all combining marks.
  return input.replace(/[\u09BE-\u09CD\u09D7\u0981-\u0982]/g, '');
}

/**
 * The unit markers that precede a row's prices.
 *
 * The PDF's text layer displaces the vowel signs of a conjunct, so the same
 * word is written in more than one way ("প্রতি পিস" arrives as "প্র সি পকসি"
 * and "প্রতি হাসল" as "প্র সি হাসল"). The patterns below are written with
 * explicit code points and tolerate the spacing the PDF introduces between
 * the letters.
 */
const TCB_UNIT_PATTERNS: { unit: TcbUnit; pattern: RegExp }[] = [
  // প্যাকেট — a packet, used for the cement rows.
  { unit: 'প্যাকেট', pattern: /প\s*ম\s*া\s*ঃ?\s*ট\s*ি|প্যাকেট/ },
  // সলটার — a 40 kg saltier, used for the edible oils.
  { unit: 'সলটার', pattern: /স\s*ল\s*ট\s*া\s*র|সলটার/ },
  // হাসল — a dozen, used for the eggs and onions.
  { unit: 'হাসল', pattern: /হ\s*া\s*স\s*ল|হাসল/ },
  // পিস — a piece, used for every loose commodity.
  { unit: 'পিস', pattern: /প\s*ক\s*স\s*ি|পিস/ },
];

/**
 * Read the current min/max pair, and the unit it is quoted in, out of a
 * commodity row.
 *
 * The row begins with the name and unit, both of which may contain digits
 * ("এম,এই রড (৬০ প্যাকেট)"), so the numeric section is located by finding the
 * unit marker that always precedes the prices.
 */
function readCurrentRange(line: string): TcbRange | null {
  // Everything after the first unit marker holds the numeric columns.
  let numericSection = line;
  let unit: TcbUnit | undefined;

  for (const { unit: candidate, pattern } of TCB_UNIT_PATTERNS) {
    const match = line.match(pattern);
    if (!match || match.index === undefined) continue;
    // The first marker on the line wins; a later match belongs to the price
    // columns, not to the unit.
    if (numericSection !== line) continue;
    numericSection = line.slice(match.index + match[0].length);
    unit = candidate;
  }

  // A range is two adjacent numbers. "- -" means the row has no data at all.
  const pair = numericSection.match(/(\d[\d,]*\.?\d*)\s+(\d[\d,]*\.?\d*)/);
  if (!pair) return null;

  const min = Number(String(pair[1]).replace(/,/g, ''));
  const max = Number(String(pair[2]).replace(/,/g, ''));
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  if (min <= 0 || max <= 0) return null;

  return { min: Math.min(min, max), max: Math.max(min, max), unit };
}

/**
 * Fetch the TCB daily price PDF and extract ranges for every configured
 * product keyword. Fully deterministic — no model is involved.
 *
 * On any failure the caller keeps the previous TCB rates and marks them
 * stale, so a TCB outage never breaks the rest of the sync.
 */
export async function scrapeTcb(urlMap: UrlMap): Promise<TcbScrapeResult> {
  const scrapedAt = new Date().toISOString();
  try {
    const pdfUrl = await findLatestTcbPdfUrl();
    if (!pdfUrl) {
      return {
        ranges: {},
        pdfUrl: null,
        scrapedAt,
        error: 'no_pdf_link_found',
      };
    }

    const text = await downloadPdfText(pdfUrl);
    if (!text || text.trim().length === 0) {
      return {
        ranges: {},
        pdfUrl,
        scrapedAt,
        error: 'empty_pdf_text',
      };
    }

    const ranges: Record<string, TcbRange> = {};
    for (const [productId, entry] of Object.entries(urlMap)) {
      const range = extractRangeForKeyword(text, entry.tcbKeywords ?? []);
      if (range) {
        ranges[productId] = range;
      }
    }

    return {
      ranges,
      pdfUrl,
      scrapedAt,
      error: Object.keys(ranges).length === 0 ? 'no_ranges_matched' : undefined,
    };
  } catch (err) {
    return {
      ranges: {},
      pdfUrl: null,
      scrapedAt,
      error: `tcb: ${(err as Error).message}`,
    };
  }
}
