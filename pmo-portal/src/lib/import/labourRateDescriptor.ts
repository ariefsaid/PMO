import type { TFunction } from 'i18next';
import { validateRateInput, type LabourRateInput, type RateBasis } from '@/src/lib/db/labourCost';
import type { LabourRateImportAnswer, LabourRateImportRow } from '@/src/lib/db/labourRateImport';
import { labourRateImportRepository } from '@/src/lib/repositories/labourRateImport';
import { formatDay, formatExactMoney, parseNeutralMoneyInputAtScale } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { parseDayInput } from '@/src/lib/parseDayInput';
import type { ImportDescriptor, RowOutcome, ServerRow } from './types';
import { keyText, labelOf, makeField } from './importShared';

// second-upload: the database answers "unchanged" for a rate that is already saved, and the wizard does not send that row.
type Cells = Record<string, string>;

/** Small enough that an interrupted save keeps most of its progress. The database takes at most 500 rows in one call. */
const ROWS_PER_CALL = 100;

const BASIS_WORDS: Record<string, RateBasis> = {
  hour: 'hourly', hourly: 'hourly', jam: 'hourly',
  day: 'daily', daily: 'daily', hari: 'daily',
  month: 'monthly', monthly: 'monthly', bulan: 'monthly',
};
const basisOf = (raw: string): RateBasis | null => (Object.hasOwn(BASIS_WORDS, keyText(raw)) ? BASIS_WORDS[keyText(raw)] : null);

const isDay = (s: string) => parseDayInput(s) === s;

/** Formats a labour rate amount with trailing zero cents trimmed, falling back to the raw text. */
export function formatRateAmount(amount: string, currency: string, code = false): string {
  return formatExactMoney(amount, currency, getNumberLocale(), { trimZeroFraction: true, ...(code ? { currencyDisplay: 'code' as const } : {}) }) ?? amount;
}

/** The cell as plain decimal text, or null when it cannot be read with certainty. */
const numberText = (raw: string): string | null => {
  const value = parseNeutralMoneyInputAtScale(raw, 2);
  return value === null ? null : String(value);
};

/** A rate the form accepts. A cell takes the place of one value, so the form's own rule decides about that cell. */
const ACCEPTED: LabourRateInput = { subjectKind: 'class', classId: 'class', basis: 'hourly', amount: '1', overtimeMultiplier: '1', dayHours: '8', monthHours: '173', effectiveFrom: '2026-01-01' };
type FigureKey = 'amount' | 'overtimeMultiplier' | 'dayHours' | 'monthHours';
const formAccepts = (key: FigureKey, raw: string) => {
  const text = numberText(raw);
  return text !== null && validateRateInput({ ...ACCEPTED, [key]: text }) === null;
};
const orNull = (raw: string | undefined) => (raw ?? '').trim() || null;

/** Call only for a row whose cells passed the field checks. */
const toRow = ({ index, cells }: ServerRow): LabourRateImportRow => ({
  n: index + 2, // the header is row 1
  code: cells.code.trim(), basis: basisOf(cells.basis)!, amount: numberText(cells.amount)!, start: cells.start.trim(),
  class: orNull(cells.class), overtime: numberText(cells.overtime ?? ''), day_hours: numberText(cells.dayHours ?? ''), month_hours: numberText(cells.monthHours ?? ''),
});

/**
 * Import of the own cost rate of each person. This file reads the cells and refuses what cannot be read with certainty.
 * `labour_rate_import` decides the rest of each row, at preview and at save. An imported amount, name or code never leaves
 * the screen for a log, a report or an address. `roleName` gives the name on screen of a role that the database names by its key.
 */
export function makeLabourRateImportDescriptor(currency: string, t?: TFunction, roleName: (key: string) => string = (key) => key): ImportDescriptor<LabourRateImportRow> {
  const L = labelOf(t);
  const fill = (key: string, english: string, values: Record<string, string | number>) => (t ? String(t(key, english, values)) : english);

  const money = (amount: string) => formatRateAmount(amount, currency);
  const rateText = (amount: string, basis: RateBasis) => {
    const values = { amount: money(amount) };
    if (basis === 'hourly') return fill('labourCost:import.rate.hourly', '{{amount}} per hour', values);
    if (basis === 'daily') return fill('labourCost:import.rate.daily', '{{amount}} per day', values);
    return fill('labourCost:import.rate.monthly', '{{amount}} per month', values);
  };

  const badBasis = L('labourCost:import.refused.basis', '"Rate per" must be hour, day or month');
  const badAmount = L('labourCost:import.refused.amount', 'Amount is not valid');
  const badStart = L('labourCost:import.refused.start', 'Start date is not valid');
  const badOvertime = L('labourCost:import.refused.overtime', 'Overtime multiplier must be from 1 to 5, with at most 2 decimals');
  const badDayHours = L('labourCost:import.refused.dayHours', 'Hours per day must be from 1 to 24, with at most 2 decimals');
  const badMonthHours = L('labourCost:import.refused.monthHours', 'Hours per month must be from 1 to 744, with at most 2 decimals');

  const repeated = (row: string | number) => fill('labourCost:import.refused.repeatedRow', 'Same person and date as row {{row}}. Both rows are refused', { row });

  const refusal = (a: LabourRateImportAnswer, sent: LabourRateImportRow): string => {
    switch (a.reason) {
      case 'unknown_person': return fill('labourCost:import.refused.unknownPerson', 'Code {{code}} is not in the people list', { code: a.code });
      case 'vendor_worker': return L('labourCost:import.refused.vendorWorker', "This person works for a vendor. The vendor's bill is the cost");
      case 'repeated_row': return repeated(a.detail.other);
      case 'unknown_basis': return badBasis;
      case 'bad_amount': return badAmount;
      case 'bad_start': return badStart;
      case 'class_missing': return L('labourCost:import.refused.classMissing', 'Class is not in the file or the people list');
      case 'class_unknown': return fill('labourCost:import.refused.classUnknown', 'Class "{{name}}" does not exist', { name: sent.class ?? '' });
      case 'bad_overtime': return badOvertime;
      case 'bad_day_hours': return badDayHours;
      case 'bad_month_hours': return badMonthHours;
      case 'settled_hours': return fill('labourCost:import.refused.settledHours', 'Hours until {{until}} already have a price. Earliest {{first}}', { until: formatDay(a.detail.priced_until), first: formatDay(a.detail.first_allowed) });
      default: return L('labourCost:import.refused.other', 'This row cannot be saved');
    }
  };
  const effect = (a: LabourRateImportAnswer, sent: LabourRateImportRow): string => {
    if (a.case === 'refused') return refusal(a, sent);
    if (a.case === 'unchanged') return L('labourCost:import.effect.unchanged', 'Already saved');
    if (a.ended) return fill('labourCost:import.effect.ends', '{{rate}} ends {{date}}', { rate: rateText(a.ended.amount, a.ended.basis), date: formatDay(a.ended.on) });
    if (a.case === 'changed') return L('labourCost:import.effect.replacesOwn', 'Replaces the current rate');
    if (a.replaces?.source === 'class') return fill('labourCost:import.effect.replacesClass', 'Replaces the class rate {{name}}', { name: a.replaces.name });
    if (a.replaces) return fill('labourCost:import.effect.replacesRole', 'Replaces the role rate {{name}}', { name: roleName(a.replaces.name) });
    return L('labourCost:import.effect.first', 'First rate');
  };
  const toOutcome = (a: LabourRateImportAnswer, sent: LabourRateImportRow): RowOutcome => ({
    index: a.n - 2,
    case: a.case,
    effect: effect(a, sent),
    display: {
      ...(a.person ? { code: { text: a.person } } : {}),
      amount: { text: rateText(sent.amount, sent.basis) },
      ...(a.class ? { class: { text: a.class, standard: a.used.includes('class') } } : {}),
      ...(a.used.includes('overtime') ? { overtime: { text: ACCEPTED.overtimeMultiplier, standard: true } } : {}),
      ...(a.used.includes('day_hours') ? { dayHours: { text: ACCEPTED.dayHours, standard: true } } : {}),
      ...(a.used.includes('month_hours') ? { monthHours: { text: ACCEPTED.monthHours, standard: true } } : {}),
    },
  });
  const decide = (call: (rows: LabourRateImportRow[]) => Promise<LabourRateImportAnswer[]>) => async (rows: ServerRow[]): Promise<RowOutcome[]> => {
    const sent = new Map(rows.map(toRow).map((row) => [row.n, row]));
    return (await call([...sent.values()])).flatMap((a) => { const row = sent.get(a.n); return row ? [toOutcome(a, row)] : []; });
  };

  const F = (key: string, label: string, aliases: string[], required: boolean, validate: (raw: string) => string | null, extra = {}) =>
    makeField<LabourRateImportRow>(key, label, required, validate, { aliases, ...extra });
  const optionalFigure = (key: FigureKey, message: string) => (raw: string) => (raw.trim() === '' || formAccepts(key, raw) ? null : message);

  const descriptor: ImportDescriptor<LabourRateImportRow> = {
    entity: 'Labour rates',
    // Calls of ROWS_PER_CALL rows, so a file may hold every person of a large company.
    maxRows: 5000,
    entityDisplay: L('labourCost:import.entity', 'rates'),
    entityDisplayOne: L('labourCost:import.entityOne', 'rate'),
    template: {
      version: 1,
      example: { code: 'K-0001', basis: L('labourCost:import.basis.hourly', 'hour'), amount: '35000', start: '2026-12-01', class: '', overtime: '1.5', dayHours: '8', monthHours: '173' },
      lists: { basis: [L('labourCost:import.basis.hourly', 'hour'), L('labourCost:import.basis.daily', 'day'), L('labourCost:import.basis.monthly', 'month')] },
    },
    fields: [
      F('code', L('labourCost:import.field.code', 'Code'), ['Code', 'Kode', 'Employee code', 'Kode karyawan', 'Person code', 'Kode personel'], true,
        (raw) => (raw.trim() ? null : L('labourCost:import.refused.codeMissing', 'Code is missing')), { previewSize: 180, hint: L('labourCost:import.hint.code', 'The code of the person in the people list.') }),
      // The preview shows the basis with the amount: "Rp 34,000 per hour".
      F('basis', L('labourCost:import.field.basis', 'Rate per'), ['Rate per', 'Tarif per'], true,
        (raw) => (basisOf(raw) ? null : badBasis), { hideInPreview: true, hint: L('labourCost:import.hint.basis', 'hour, day or month') }),
      F('amount', L('labourCost:import.field.amount', 'Amount'), ['Amount', 'Jumlah', 'Rate', 'Tarif'], true,
        (raw) => (formAccepts('amount', raw) ? null : badAmount), { numeric: true, previewSize: 170, format: (raw: string) => (formAccepts('amount', raw) ? money(numberText(raw)!) : null), hint: L('labourCost:import.hint.amount', 'Above 0, with at most 2 decimals.') }),
      F('start', L('labourCost:import.field.start', 'Start date'), ['Start date', 'Tanggal mulai', 'Start', 'Mulai'], true,
        (raw) => (isDay(raw.trim()) ? null : badStart), { previewSize: 100, format: (raw: string) => (isDay(raw.trim()) ? formatDay(raw.trim()) : null), hint: L('labourCost:import.hint.start', 'Year-month-day, for example 2026-12-01.') }),
      F('class', L('labourCost:import.field.class', 'Labour class'), ['Labour class', 'Kelas tenaga kerja', 'Class', 'Kelas'], false,
        () => null, { previewSize: 120, hint: L('labourCost:import.hint.class', 'Blank means the class of the person on the start date.') }),
      F('overtime', L('labourCost:import.field.overtime', 'Overtime multiplier'), ['Overtime multiplier', 'Pengali lembur'], false,
        optionalFigure('overtimeMultiplier', badOvertime), { numeric: true, previewSize: 110, hint: L('labourCost:import.hint.overtime', 'From 1 to 5. Blank means 1.') }),
      F('dayHours', L('labourCost:import.field.dayHours', 'Hours per day'), ['Hours per day', 'Jam per hari'], false,
        optionalFigure('dayHours', badDayHours), { numeric: true, previewSize: 110, hint: L('labourCost:import.hint.dayHours', 'From 1 to 24. Blank means 8.') }),
      F('monthHours', L('labourCost:import.field.monthHours', 'Hours per month'), ['Hours per month', 'Jam per bulan'], false,
        optionalFigure('monthHours', badMonthHours), { numeric: true, previewSize: 120, hint: L('labourCost:import.hint.monthHours', 'From 1 to 744. Blank means 173.') }),
    ],
    serverRows: {
      batchSize: ROWS_PER_CALL,
      groupOf: (c: Cells) => keyText(c.code),
      orderOf: (c: Cells) => c.start.trim(),
      check: decide(labourRateImportRepository.check),
      save: decide(labourRateImportRepository.save),
      confirmLabel: (count) => (t ? t('labourCost:import.save', { count, defaultValue_one: 'Save {{count}} rate', defaultValue_other: 'Save {{count}} rates' }) : `Save ${count} rates`),
      resultLabels: {
        new: L('labourCost:import.result.new', 'New rates saved'),
        changed: L('labourCost:import.result.changed', 'Rates replaced'),
        unchanged: L('labourCost:import.result.unchanged', 'Unchanged'),
        refused: L('labourCost:import.result.refused', 'Refused'),
      },
    },
    // The database refuses a repeated row, but it never sees a row refused here: that row's twin is refused here too.
    validateSheet: (rows) => {
      const keyOf = (c: Cells) => `${keyText(c.code)}|${c.start.trim()}`;
      const refusedAt = new Map<string, number>();
      rows.forEach((c, i) => { if (c.code.trim() && isDay(c.start.trim()) && descriptor.fields.some((f) => f.validate(c[f.key]))) refusedAt.set(keyOf(c), i); });
      return rows.map((c, i) => { const twin = refusedAt.get(keyOf(c)); return twin === undefined || twin === i ? {} : { start: repeated(twin + 2) }; });
    },
    // `serverRows` decides and saves, so the wizard calls neither of these.
    toInput: (cells) => toRow({ index: 0, cells }),
    create: async () => { throw new Error('Rates are saved by the server rows.'); },
  };
  return descriptor;
}
