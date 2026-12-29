import { describe, it, expect } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { formatQuantity, parseQuantity, readQuantity, parseUnitCost, unitCostFieldText, formatStockValue, isWholeQuantity, stockValuePreview, subtractDecimal, sumDecimal } from './stockFormat';

describe('stockFormat', () => {
  it('sums stock values exactly, with no float drift', () => {
    expect(sumDecimal(['0.1', '0.2'])).toBe('0.3');
    expect(sumDecimal(['3500.00', '500.50'])).toBe('4000.5');
    expect(sumDecimal([])).toBe('0');
  });
  it.each(['en', 'id'])('NFR-STK-007 a 14,3 decimal string keeps every digit in %s', (loc) => {
    const out = formatQuantity('1234567890.123', loc).replace(/\D/g, '');
    expect(out).toBe('1234567890123');
  });
  it('NFR-STK-007 a value past the float range is not rounded', () => {
    expect(formatQuantity('99999999999.999', 'en').replace(/\D/g, '')).toBe('99999999999999');
  });
  it('drops trailing zero fractions only', () => {
    expect(formatQuantity('70', 'en')).toBe('70');
    expect(formatQuantity('2.5', 'en')).toBe('2.5');
  });
  it('formats money exactly through the shared formatter and never fabricates a figure', () => {
    expect(formatStockValue('1500.00', 'IDR', 'en')).toContain('1,500');
    expect(formatStockValue(undefined, 'IDR', 'en')).toBe('');
    expect(formatStockValue(null, 'IDR', 'en')).toBe(''); // zero-stock rows carry avg_cost null: no made-up IDR 0
  });
  it('an average cost and a value render in the same currency style (4-decimal costs included)', () => {
    expect(formatStockValue('5000.0000', 'USD', 'en')).toBe(formatStockValue('5000.00', 'USD', 'en'));
    expect(formatStockValue('5000.0000', 'USD', 'en')).toBe('$5,000.00');
    expect(formatStockValue('12.3456', 'USD', 'en')).toBe('$12.3456');
  });
  it('isWholeQuantity is a string test', () => {
    expect(isWholeQuantity('3')).toBe(true);
    expect(isWholeQuantity('3.000')).toBe(true);
    expect(isWholeQuantity('3.5')).toBe(false);
    expect(isWholeQuantity('')).toBe(false);
  });
  it('FR-STK-025 subtractDecimal is exact string arithmetic at 3 decimals (no float)', () => {
    expect(subtractDecimal('92', '100.000')).toBe('-8');
    expect(subtractDecimal('110', '100')).toBe('10');
    expect(subtractDecimal('0.1', '0.3')).toBe('-0.2');
    expect(subtractDecimal('99999999999.999', '0.001')).toBe('99999999999.998');
    expect(subtractDecimal('7.5', '7.500')).toBe('0');
    expect(subtractDecimal('0', '2.25')).toBe('-2.25');
  });
  it('FR-STK-024 the value preview matches the server: at a unit cost round(q x c, 2); at the average round(q x V / Q, 2)', () => {
    expect(stockValuePreview('10', { unitCost: '70' })).toBe('700.00');
    expect(stockValuePreview('2.5', { unitCost: '12.3456' })).toBe('30.86');
    expect(stockValuePreview('-8', { valueOnHand: '6000.00', qtyOnHand: '100' })).toBe('-480.00');
    expect(stockValuePreview('1', { valueOnHand: '100.00', qtyOnHand: '3' })).toBe('33.33');
    expect(stockValuePreview('-1', { valueOnHand: '50.00', qtyOnHand: '3' })).toBe('-16.67');
    expect(stockValuePreview('4', { valueOnHand: '0', qtyOnHand: '0' })).toBeUndefined();
  });
});

describe('parseUnitCost reads the typed cost in the viewer number convention', () => {
  it.each([
    ['85.000', '85000'], ['85.000,50', '85000.5'], ['85,5', '85.5'], ['1.250.000,75', '1250000.75'], ['85000', '85000'], ['0,0001', '0.0001'],
  ])('Indonesian: "%s" is %s', (typed, posted) => expect(parseUnitCost(typed, 'id-ID')).toBe(posted));

  it.each([
    ['85,000', '85000'], ['85,000.50', '85000.5'], ['85.5', '85.5'], ['1,250,000.75', '1250000.75'], ['85000', '85000'],
  ])('English: "%s" is %s', (typed, posted) => expect(parseUnitCost(typed, 'en-US')).toBe(posted));

  it('is empty for blank text', () => expect(parseUnitCost('  ', 'id-ID')).toBe(''));

  it.each([
    ['id-ID', '85.5'], ['id-ID', '85,000.50'], ['id-ID', '1.25'], ['id-ID', '85,000.5'], ['id-ID', '85,5,5'],
    ['en-US', '85,5'], ['en-US', '85.000,5'], ['en-US', '1,25'],
    ['id-ID', '-5'], ['id-ID', '85,12345'], ['id-ID', 'abc'], ['id-ID', '0x10'],
  ])('%s refuses "%s" instead of guessing', (locale, typed) => expect(parseUnitCost(typed, locale)).toBeNull());
});

describe('parseQuantity reads a typed quantity in the viewer number convention', () => {
  it.each([['1.000', '1000'], ['1,5', '1.5'], ['1.000,5', '1000.5'], ['2.500,125', '2500.125'], ['12', '12'], ['0,001', '0.001']])(
    'Indonesian: "%s" is %s', (typed, posted) => expect(parseQuantity(typed, 'id-ID')).toBe(posted));
  it.each([['1,000', '1000'], ['1,000.5', '1000.5'], ['1.5', '1.5'], ['2,500.125', '2500.125'], ['12', '12']])(
    'English: "%s" is %s', (typed, posted) => expect(parseQuantity(typed, 'en-US')).toBe(posted));
  it('English "1.000" is one and Indonesian "1.000" is one thousand', () => {
    expect(parseQuantity('1.000', 'en-US')).toBe('1');
    expect(parseQuantity('1.000', 'id-ID')).toBe('1000');
  });
  it('is empty for blank text', () => expect(parseQuantity('  ', 'id-ID')).toBe(''));
  it.each([['id-ID', '1.5'], ['id-ID', '1,000.5'], ['id-ID', '1,5,5'], ['en-US', '1,5'], ['en-US', '1.000,5'], ['id-ID', '1,2345'], ['id-ID', 'abc'], ['id-ID', '0x10'], ['id-ID', '1e5'], ['en-US', '1e5']])(
    '%s refuses "%s" instead of guessing', (locale, typed) => expect(parseQuantity(typed, locale)).toBeNull());
  it('marks unreadable text so every digit check refuses it', () => {
    expect(readQuantity('1.5', 'id-ID')).toBe('?1.5');
    expect(readQuantity('1.000', 'id-ID')).toBe('1000');
  });
  it('shows a stored dot quantity in the viewer convention and reads it back unchanged', () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    expect(unitCostFieldText('1500.5')).toBe('1500,5');
    expect(unitCostFieldText('70.000')).toBe('70,000');
    expect(parseQuantity(unitCostFieldText('70.000'), 'id-ID')).toBe('70');
    expect(parseQuantity(unitCostFieldText('1500.5'), 'id-ID')).toBe('1500.5');
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'Asia/Jakarta' });
    expect(unitCostFieldText('1500.5')).toBe('1500.5');
    expect(parseQuantity(unitCostFieldText('1500.5'), 'en-US')).toBe('1500.5');
    resetActiveLocale();
  });
});

describe('unitCostFieldText puts a stored cost in the viewer convention and keeps every digit', () => {
  it('id', () => { setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' }); try { expect(unitCostFieldText('70.0000')).toBe('70,0000'); expect(parseUnitCost(unitCostFieldText('1250.5000'))).toBe('1250.5'); } finally { resetActiveLocale(); } });
  it('en', () => { expect(unitCostFieldText('70.0000')).toBe('70.0000'); expect(unitCostFieldText('abc')).toBe('abc'); });
});

/** #2748: what the stock decimals accept, refuse and show, pinned before they moved to the one decimal module. */
describe('stock decimals (characterisation)', () => {
  // [text, at the 3-decimal quantity scale, at the 4-decimal value scale]
  it.each([
    ['', '0', '0'], ['  ', '0', '0'], ['-', '0', '0'], ['-0.000', '0', '0'], ['0', '0', '0'],
    [' 1.5 ', '1.5', '1.5'], ['007.10', '7.1', '7.1'], ['.5', '0.5', '0.5'], ['-.5', '-0.5', '-0.5'], ['5.', '5', '5'], ['+5', '5', '5'],
    ['1000', '1000', '1000'], ['1.000', '1', '1'], ['-1000.000', '-1000', '-1000'],
    // finer digits are cut, not rounded and not refused
    ['1.9999', '1.999', '1.9999'], ['-1.99999', '-1.999', '-1.9999'], ['-0.0009', '0', '-0.0009'], [`2.5${'0'.repeat(60)}9`, '2.5', '2.5'],
    ['1.2.3', '1.2', '1.2'], ['1.0000,5', '1', '1'], // whatever follows the last kept digit is never read
    ['9007199254740993.123', '9007199254740993.123', '9007199254740993.123'],
    ['-99999999999999999999.9999', '-99999999999999999999.999', '-99999999999999999999.9999'],
  ])('reads %j as %s for a quantity and %s for a value', (raw, quantity, value) => {
    expect(subtractDecimal(raw, '0')).toBe(quantity);
    expect(sumDecimal([raw])).toBe(value);
  });

  it.each(['abc', '1,5', '1,000', '1 000', '1e3', 'NaN', '1.x'])('throws on %j instead of showing a figure', (raw) => {
    expect(() => subtractDecimal(raw, '0')).toThrow(SyntaxError);
    expect(() => subtractDecimal('0', raw)).toThrow(SyntaxError);
    expect(() => sumDecimal(['1', raw])).toThrow(SyntaxError);
    expect(() => stockValuePreview(raw, { unitCost: '1' })).toThrow(SyntaxError);
    expect(() => stockValuePreview('1', { unitCost: raw })).toThrow(SyntaxError);
    expect(() => stockValuePreview('1', { valueOnHand: raw, qtyOnHand: '1' })).toThrow(SyntaxError);
    expect(() => stockValuePreview('1', { valueOnHand: '1', qtyOnHand: raw })).toThrow(SyntaxError);
  });

  it('reads "1.000,5" as 1 at the quantity scale and throws at the value scale', () => {
    expect(subtractDecimal('1.000,5', '0')).toBe('1');
    expect(() => sumDecimal(['1.000,5'])).toThrow(SyntaxError);
  });

  it('cuts each value before it sums them', () => {
    expect(sumDecimal(['0.00009', '0.00009'])).toBe('0');
    expect(sumDecimal(['-1.5', '0.5', '1'])).toBe('0');
    expect(sumDecimal(['9007199254740993.0001', '0.0001'])).toBe('9007199254740993.0002');
  });

  it.each([
    ['1', '0.005', '0.01'], ['-1', '0.005', '-0.01'], ['1', '0.0049', '0.00'], ['-1', '0.0049', '0.00'],
    ['0.0009', '1000', '0.00'], ['1', '0.00499', '0.00'], ['', '5', '0.00'], ['2', '-1.5', '-3.00'],
    ['99999999999.999', '9999999999.9999', '999999999999980000000.00'],
  ])('values %j at a unit cost of %j as %s', (qty, unitCost, shown) => expect(stockValuePreview(qty, { unitCost })).toBe(shown));

  it.each([
    ['1', '0.01', '2', '0.01'], ['-1', '0.01', '2', '-0.01'], ['1', '-0.01', '2', '-0.01'], ['1', '0.01', '3', '0.00'],
    ['1', '10.009', '1', '10.00'], ['3', '9007199254740993.99', '3', '9007199254740993.99'],
    ['1', '5', '-1', undefined], ['1', '5', '0.0009', undefined], ['1', '5', '', undefined],
  ])('values %j at the average of %j over %j as %s', (qty, valueOnHand, qtyOnHand, shown) =>
    expect(stockValuePreview(qty, { valueOnHand, qtyOnHand })).toBe(shown));

  it.each([
    ['id-ID', '1.234.567,5', '1234567.5', '1.234.567,5'], ['en-US', '1,234,567.5', '1234567.5', '1,234,567.5'],
    ['id-ID', '-1.000,125', '-1000.125', '-1.000,125'], ['en-US', '-1,000.125', '-1000.125', '-1,000.125'],
    ['id-ID', '9.007.199.254.740.993,001', '9007199254740993.001', '9.007.199.254.740.993,001'],
  ])('%s reads the typed %j as %s and shows a difference as %s', (locale, typed, plain, shown) => {
    expect(parseQuantity(typed, locale)).toBe(plain);
    expect(formatQuantity(subtractDecimal(parseQuantity(typed, locale)!, '0'), locale)).toBe(shown);
  });
});
