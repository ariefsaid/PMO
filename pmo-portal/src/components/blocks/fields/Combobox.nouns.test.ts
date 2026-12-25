import { expect, it } from 'vitest';

const sources = import.meta.glob(['/pages/**/*.tsx', '/src/**/*.tsx', '!/**/*.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

it('every English word a picker is given has a translation, so no Indonesian screen reads "Cari crew…"', () => {
  const shared = sources['/src/components/blocks/fields/Combobox.tsx'];
  const known = new Set([...shared.matchAll(/^\s+'?([A-Za-z ]+)'?: t\('(?:combobox\.noun|ui:pickerNoun)\./gm)].map((m) => m[1]));
  expect(known.size).toBeGreaterThan(9);
  const unknown = Object.entries(sources).flatMap(([file, text]) =>
    [...text.matchAll(/\bnoun="([^"]+)"/g)].filter((m) => !known.has(m[1])).map((m) => `${file}: ${m[1]}`));
  expect(unknown).toEqual([]);
});
