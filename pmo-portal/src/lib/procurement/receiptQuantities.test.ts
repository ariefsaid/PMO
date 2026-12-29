/** #3692: a receipt quantity is read in the person's number format; text that does not fit it is refused, never guessed. */
import { afterEach, describe, expect, it } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { parseReceiptQuantities } from './receiptQuantities';

const use = (numberLocale: 'id-ID' | 'en-US') => setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
const read = (typed: string, ordered = 5000) => parseReceiptQuantities([{ name: 'Pump', quantity: ordered }], { Pump: typed });
const line = (quantity: number) => ({ lines: [{ itemRef: 'Pump', quantity }] });

describe('parseReceiptQuantities', () => {
  afterEach(() => resetActiveLocale());

  it.each([
    ['id-ID', '1.000', 1000], ['id-ID', '1,5', 1.5], ['id-ID', '1.000,5', 1000.5],
    ['en-US', '1.000', 1], ['en-US', '1,000', 1000], ['en-US', '1.5', 1.5],
  ] as const)('%s reads "%s" as %s', (locale, typed, quantity) => {
    use(locale);
    expect(read(typed)).toEqual(line(quantity));
  });

  it.each([
    ['id-ID', '1,000.5'], ['id-ID', '1.5'], ['id-ID', '1,5,5'], ['en-US', '1.000,5'], ['en-US', '1,5'], ['en-US', '1e3'], ['en-US', 'abc'],
  ] as const)('%s refuses "%s" as a format mistake', (locale, typed) => {
    use(locale);
    expect(read(typed)).toEqual({ invalid: 'Pump', reason: 'format' });
  });

  it.each([['id-ID', '1.000', 10], ['en-US', '11', 10], ['en-US', '0', 10], ['en-US', '-1', 10]] as const)(
    '%s refuses "%s" when it is above the ordered quantity or not above zero', (locale, typed, ordered) => {
      use(locale);
      expect(read(typed, ordered)).toEqual({ invalid: 'Pump', reason: 'range' });
    });

  it('accepts exactly the ordered quantity and skips blank lines', () => {
    use('id-ID');
    expect(read('1.000', 1000)).toEqual(line(1000));
    expect(read('  ')).toEqual({ lines: [] });
  });
});
