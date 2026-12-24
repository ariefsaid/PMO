import { expect, it } from 'vitest';

const sources = import.meta.glob(['/pages/**/*.{ts,tsx}', '/src/**/*.{ts,tsx}', '!/**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
// A restock purchase's suggested title is saved on the record, so it keeps its order.
const KEPT = ['/src/lib/stockRequestPurchase.ts'];
const CODE_FIRST = /\{[^{}\n]*\b(?:itemCode|item_code|crewCode|crew_code)\}\s*(?:·|-|–)\s*\$?\{[^{}\n]*\b(?:itemName|item_name|crewName|crew_name)\}/;

it('CE-3: a stock item or a crew leads with its name, and its code follows', () => {
  expect(CODE_FIRST.test('`${l.itemCode} · ${l.itemName}`')).toBe(true);
  expect(CODE_FIRST.test('<b>{c.crew_code} · {c.crew_name}</b>')).toBe(true);
  expect(Object.keys(sources).length).toBeGreaterThan(100);
  expect(Object.entries(sources).filter(([file, text]) => !KEPT.includes(file) && CODE_FIRST.test(text)).map(([file]) => file)).toEqual([]);
});
