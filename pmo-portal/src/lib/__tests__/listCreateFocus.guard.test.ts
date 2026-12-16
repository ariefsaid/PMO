/**
 * Source check (#3591): a list page whose "New …" button opens a full-page create form through
 * `openRecord('/<list>/new')` must mark that button `data-list-return-focus="<list>:new"`, or
 * Cancel returns the keyboard user to the list with focus lost.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PAGES = [
  { file: 'pages/Projects.tsx', list: 'projects' },
  { file: 'pages/Meetings.tsx', list: 'meetings' },
];

describe('list create buttons keep the return-focus marker', () => {
  for (const { file, list } of PAGES) {
    it(`${file}: primary New button carries data-list-return-focus="${list}:new"`, () => {
      const src = readFileSync(resolve(__dirname, '../../..', file), 'utf8');
      const opens = new RegExp(`openRecord\\(['"\`]/${list}/new['"\`]`);
      expect(src).toMatch(opens);
      expect(src).toContain(`data-list-return-focus="${list}:new"`);
    });
  }
});
