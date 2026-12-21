import { describe, expect, it } from 'vitest';
import i18next from 'i18next';
import timesheetsEn from '../../../public/locales/en/timesheets.json';
import timesheetsId from '../../../public/locales/id/timesheets.json';
import { spkBarMessage } from '../timesheetSpkRequirement';

async function tFor(lng: 'en' | 'id') {
  const i18n = i18next.createInstance();
  await i18n.init({ lng, resources: { [lng]: { timesheets: lng === 'en' ? timesheetsEn : timesheetsId } }, defaultNS: 'timesheets' });
  return i18n.t.bind(i18n);
}

describe('the timesheet bar names the missing SPK step', () => {
  it('counts the rows that still need an SPK, as in the approved picture', async () => {
    const t = await tFor('id');
    expect(spkBarMessage({ missing: ['a'], unavailable: false }, t)).toBe('Pilih SPK untuk 1 baris dulu');
    expect(spkBarMessage({ missing: ['a', 'b'], unavailable: false }, t)).toBe('Pilih SPK untuk 2 baris dulu');
  });
  it('uses the English plural', async () => {
    const t = await tFor('en');
    expect(spkBarMessage({ missing: ['a'], unavailable: false }, t)).toBe('Choose a work order for 1 row first');
    expect(spkBarMessage({ missing: ['a', 'b'], unavailable: false }, t)).toBe('Choose a work order for 2 rows first');
  });
  it('asks to load work orders while the requirement is unknown, and is silent when nothing is missing', async () => {
    const t = await tFor('id');
    expect(spkBarMessage({ missing: [], unavailable: true }, t)).toBe('Muat SPK sebelum menyimpan minggu ini.');
    expect(spkBarMessage({ missing: [], unavailable: false }, t)).toBeUndefined();
  });
});
