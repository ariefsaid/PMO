import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The Indonesian catalogue of one namespace, as text, so a pair "key": "value" is matched exactly. */
const idText = (file: string): string => readFileSync(join(__dirname, '../../../../public/locales/id', `${file}.json`), 'utf8');

describe('names and wording: an employee cash advance and a client down payment have separate names', () => {
  it.each([
    ['expenseClaims', '"advance": "Uang muka karyawan"'],
    ['common', '"employeeAdvance": "Uang muka karyawan"'],
    ['project', '"downPayment": "Uang muka klien"'],
    ['finance', '"nativeLineDownPayment": "Uang muka klien"'],
  ])('%s has %s', (file, pair) => {
    expect(idText(file)).toContain(pair);
  });
});
