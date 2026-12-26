import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { MODULES } from '../modules';

/**
 * #3757: the side menu is on every page. A menu word kept in a feature's language file made every first page download that whole
 * file (ten files, 290 kB of text) and drew the app again when they landed. Menu words live in `common`, which every page has.
 */
const rail = readFileSync(resolve(__dirname, '../Rail.tsx'), 'utf8');

it('the menu names no feature language file', () => {
  expect([...rail.matchAll(/\bt\('(\w+):/g)].map((match) => match[1]).filter((namespace) => namespace !== 'common')).toEqual([]);
});

it('no module the menu lists takes its label from a feature language file', () => {
  const routes = [...rail.matchAll(/^ {4}'(\/[^']*)':/gm)].map((match) => match[1]);
  expect(routes.length).toBeGreaterThan(25);
  expect(MODULES.filter((module) => routes.includes(module.path) && module.labelKey?.includes(':')).map((module) => module.labelKey)).toEqual([]);
});
