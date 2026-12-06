/**
 * Guard the pack-price arithmetic.
 *
 * A storefront quotes the price of the pack it actually sells, and the
 * catalogue quotes the price of the pack the shopper wants. When the two
 * differ, the price has to be scaled before it is stored, or a 250 g bag
 * of chillies priced at ৳10 becomes the price of a kilo of chillies.
 *
 * The cases below are the real ones the storefronts produce, taken from
 * live responses:
 *
 *   Meena Bazar  "Onion Local Bulk Regular"  Unit 500g  ৳30.50
 *   Meena Bazar  "Shosha [cucumber]"           Unit 250g  ৳17.50
 *   Meena Bazar  "Tomato (Local)"              Unit 250g  ৳37.50
 *   Shwapno      "BR 28 Rice Loose Kg"         ৳60 Per 1kg
 *   Shwapno      "Green/Red Shimla Chili Kg"   ৳380 Per 1kg
 */
import {
  parseStorefrontSize,
  scalePriceToPack,
} from '../server/scrapers/product-nouns';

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
console.log('  Pack-price scaling');
console.log('  ' + '─'.repeat(46));

console.log('\n  parseStorefrontSize');
check('500g', parseStorefrontSize('500g'), { qty: 500, unit: 'g' });
check('250g', parseStorefrontSize('250g'), { qty: 250, unit: 'g' });
check('1kg', parseStorefrontSize('1kg'), { qty: 1000, unit: 'g' });
check('2 kg', parseStorefrontSize('2 kg'), { qty: 2000, unit: 'g' });
check('500ml', parseStorefrontSize('500ml'), { qty: 500, unit: 'ml' });
check('5ltr', parseStorefrontSize('5ltr'), { qty: 5000, unit: 'ml' });
check('12pcs', parseStorefrontSize('12pcs'), { qty: 12, unit: 'pcs' });
check('1 dozen', parseStorefrontSize('1 dozen'), { qty: 12, unit: 'pcs' });
check('EACH is not a size', parseStorefrontSize('EACH'), null);
check('nothing is not a size', parseStorefrontSize(undefined), null);

console.log('\n  the storefronts as they actually quote');
check(
  'onion: 500g at ৳30.50 is ৳61 a kilo',
  scalePriceToPack(30.5, { qty: 500, unit: 'g' }, { qty: 1000, unit: 'g' }),
  61,
);
check(
  'cucumber: 250g at ৳17.50 is ৳70 a kilo',
  scalePriceToPack(17.5, { qty: 250, unit: 'g' }, { qty: 1000, unit: 'g' }),
  70,
);
check(
  'tomato: 250g at ৳37.50 is ৳150 a kilo',
  scalePriceToPack(37.5, { qty: 250, unit: 'g' }, { qty: 1000, unit: 'g' }),
  150,
);
check(
  'br28 rice: ৳60 a kilo is ৳300 a 5kg bag',
  scalePriceToPack(60, { qty: 1000, unit: 'g' }, { qty: 5000, unit: 'g' }),
  300,
);
check(
  'green chili: ৳380 a kilo is ৳95 for 250g',
  scalePriceToPack(380, { qty: 1000, unit: 'g' }, { qty: 250, unit: 'g' }),
  95,
);

console.log('\n  what must not be scaled');
check(
  'the same size is left alone',
  scalePriceToPack(460, { qty: 1000, unit: 'g' }, { qty: 1000, unit: 'g' }),
  460,
);
check(
  'a different dimension is left alone',
  scalePriceToPack(60, { qty: 1000, unit: 'g' }, { qty: 500, unit: 'ml' }),
  60,
);
check(
  'an unknown wanted size is left alone',
  scalePriceToPack(60, { qty: 1000, unit: 'g' }, { qty: 0, unit: '' }),
  60,
);
check(
  'an unknown item size is left alone',
  scalePriceToPack(60, null, { qty: 5000, unit: 'g' }),
  60,
);

console.log('');
if (failed > 0) {
  console.error(
    `  ${failed} check(s) failed — a price would be stored for the wrong pack.\n`,
  );
  process.exit(1);
}
console.log(`  ${passed} checks passed.`);
console.log('');
