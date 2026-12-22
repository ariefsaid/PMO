import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The Indonesian catalogue of one namespace, as text, so a pair "key": "value" is matched exactly. */
const idText = (file: string): string => readFileSync(join(__dirname, '../../../../public/locales/id', `${file}.json`), 'utf8');

describe('names and wording: Indonesian screens show no English group, tab or menu words', () => {
  it.each([
    ['common', '"groupBy": "Kelompokkan menurut"'],
    ['incidents', '"all": "Semua insiden"'],
    ['meetings', '"all": "Semua rapat"'],
    ['materialRequests', '"all": "Semua permintaan"'],
    ['subcontractCertificates', '"all": "Semua sertifikat"'],
    ['import', '"import": "Impor"'],
    ['timesheets', '"navLink": "Persetujuan lembar waktu"'],
  ])('%s has %s', (file, pair) => {
    expect(idText(file)).toContain(pair);
  });
});
