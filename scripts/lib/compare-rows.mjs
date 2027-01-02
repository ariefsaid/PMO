/**
 * Compare two lists of rows by their key columns (#3954). It knows no report: the caller reads the files and names the
 * columns. scripts/compare-daily-sales.mjs is the first caller.
 *
 * Amounts are compared as scaled integers, never as floating point numbers. Nothing is merged, guessed or read as zero:
 * every problem of the input is collected with its row number and thrown in one InputError.
 */
import { formatDecimal, parseDecimal } from '../../pmo-portal/src/lib/exactDecimal.ts';

export const NO_REASON = 'no reason';
export const NO_LINE = 'no line';

/** Input that cannot be compared. `problems` holds one sentence for each fault. */
export class InputError extends Error {
  constructor(problems) {
    super(problems.join('\n'));
    this.name = 'InputError';
    this.problems = problems;
  }
}

/**
 * A number of a workbook cell as decimal text. A spreadsheet program keeps 15 digits, and the digits after them are
 * floating point noise of a formula (0.1+0.2). From 10^13 on, 15 digits would cut into the cents, so all digits stay.
 */
export function numberText(n) {
  if (!Number.isFinite(n)) return null;
  if (Number.isInteger(n)) return BigInt(n).toString();
  const [digits, exponent = '0'] = String(Math.abs(n) < 1e13 ? Number(n.toPrecision(15)) : n).split('e');
  if (exponent === '0') return digits;
  // Only a small number comes here ("1.5e-7"): a fraction with an exponent is never large.
  const [whole, fraction = ''] = digits.replace('-', '').split('.');
  return `${n < 0 ? '-' : ''}0.${'0'.repeat(-Number(exponent) - 1)}${whole}${fraction}`;
}

const FORMS = {
  dot: { pattern: /^-?(\d+|[1-9]\d{0,2}(,\d{3})+)(\.\d+)?$/, plain: (s) => s.replaceAll(',', '') },
  comma: { pattern: /^-?(\d+|[1-9]\d{0,2}(\.\d{3})+)(,\d+)?$/, plain: (s) => s.replaceAll('.', '').replace(',', '.') },
};
export const NUMBER_FORMS = Object.keys(FORMS);

/** One amount cell: { text, decimal } (decimal null = named as "no amount"), or { problem }. */
function readAmount(cell, form, noAmount) {
  if (cell && typeof cell === 'object') return { problem: cell.problem };
  if (typeof cell === 'number') {
    const text = numberText(cell);
    return text === null ? { problem: `"${cell}" is not a number` } : { text, decimal: text };
  }
  const text = String(cell).trim();
  if (noAmount.includes(text)) return { text: text || 'no amount', decimal: null };
  if (/^-?\d+$/.test(text)) return { text, decimal: text };
  if (form && FORMS[form].pattern.test(text)) return { text, decimal: FORMS[form].plain(text) };
  if (!form && NUMBER_FORMS.some((f) => FORMS[f].pattern.test(text))) {
    return { problem: `"${text}" can be read in two ways: say whether this file writes the decimals after a dot or comma` };
  }
  return { problem: `"${text}" is not a number` };
}

const keyText = (cell) => (typeof cell === 'number' ? numberText(cell) ?? String(cell) : String(cell).trim());
/** The name of a line. A bar inside a value is written as \| so that two different keys never get the same name. */
const nameOf = (parts) => parts.map((p) => p.replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/^'/, "\\'")).join(' | ');

/** Read one side: a map from the line name to its amounts. Problems are added to `problems`. */
function readSide(side, rows, keyColumns, comparedColumns, form, noAmount, problems) {
  const lines = new Map();
  for (const { row, values } of rows) {
    const at = `${side} file, row ${row}: `;
    const missing = [...keyColumns, ...comparedColumns].filter((c) => values[c] === undefined || values[c] === null);
    if (missing.length > 0) {
      problems.push(...missing.map((c) => `${at}there is no column "${c}"`));
      continue;
    }
    const badKeys = keyColumns.filter((c) => typeof values[c] === 'object');
    problems.push(...badKeys.map((c) => `${at}${c} ${values[c].problem}`));
    const parts = badKeys.length > 0 ? null : keyColumns.map((c) => keyText(values[c]));
    if (parts?.every((p) => p === '')) problems.push(`${at}every key column is empty`);

    const amounts = {};
    for (const column of comparedColumns) {
      const amount = readAmount(values[column], form, noAmount);
      if (amount.problem) problems.push(`${at}${column} ${amount.problem}`);
      amounts[column] = amount;
    }
    if (!parts) continue;
    const line = nameOf(parts);
    const first = lines.get(line);
    if (first) problems.push(`${at}the line "${line}" is also on row ${first.row}`);
    else lines.set(line, { row, amounts });
  }
  return lines;
}

/** a − b, exact. */
function subtract(a, b) {
  const scale = Math.max(...[a, b].map((v) => v.split('.')[1]?.length ?? 0));
  return formatDecimal(parseDecimal(a, scale) - parseDecimal(b, scale), scale, { trim: true });
}
const plain = (decimal) => subtract(decimal, '0');

/**
 * Compare two lists of rows. A row is { row, values }: its row number in the file, and one value for each column name. A
 * value is a text, a number, or { problem } for a cell the reader could not read.
 *
 * options.numbers   { app, checked }: 'dot' (1,234.50) or 'comma' (1.234,50), the form of amounts written as text.
 *                   Without it a text amount with a dot or a comma is refused.
 * options.noAmount  texts that mean "no amount". Such a cell equals only another cell without an amount, never 0.
 *
 * Returns { differences: [{ line, field, app, checked, difference }], lines: { app, checked } }. The difference is the
 * app's amount minus the checked amount, and empty when one of them is "no amount".
 */
export function compareRows(appRows, checkedRows, keyColumns, comparedColumns, { numbers = {}, noAmount = [] } = {}) {
  const problems = [];
  const app = readSide('app', appRows, keyColumns, comparedColumns, numbers.app, noAmount, problems);
  const checked = readSide('checked', checkedRows, keyColumns, comparedColumns, numbers.checked, noAmount, problems);
  if (problems.length > 0) throw new InputError(problems);

  const differences = [];
  const show = (amount) => (amount ? (amount.decimal === null ? amount.text : plain(amount.decimal)) : NO_LINE);
  for (const line of new Set([...app.keys(), ...checked.keys()])) {
    for (const field of comparedColumns) {
      const a = app.get(line)?.amounts[field];
      const b = checked.get(line)?.amounts[field];
      const unknown = a?.decimal === null || b?.decimal === null;
      const difference = unknown ? '' : subtract(a?.decimal ?? '0', b?.decimal ?? '0');
      const same = a && b && (unknown ? a.decimal === b.decimal : difference === '0');
      if (!same) differences.push({ line, field, app: show(a), checked: show(b), difference });
    }
  }
  return { differences, lines: { app: app.size, checked: checked.size } };
}

const isBlankReason = (text) => text === '' || text.toLowerCase() === NO_REASON;

/**
 * Put the reasons beside the differences. A reason is { row, line, field, reason }. An empty reason and the words
 * "no reason" explain nothing. Returns { explained, unused, withoutReason }.
 */
export function explain(differences, reasons = []) {
  const problems = [];
  const given = new Map();
  for (const entry of reasons) {
    const id = JSON.stringify([entry.line, entry.field]);
    const first = given.get(id);
    if (first) problems.push(`reasons file, row ${entry.row}: the reason for "${entry.line}", ${entry.field} is also on row ${first.row}`);
    else given.set(id, entry);
  }
  if (problems.length > 0) throw new InputError(problems);

  const used = new Set();
  const explained = differences.map((d) => {
    // The list writes a name that starts like a formula with an apostrophe before it. A reasons file made from it has that form.
    const entry = given.get(JSON.stringify([d.line, d.field])) ?? given.get(JSON.stringify([`'${d.line}`, d.field]));
    const available = entry && !used.has(entry) ? entry : null;
    if (available) used.add(available);
    return { ...d, reason: available && !isBlankReason(available.reason) ? available.reason : NO_REASON };
  });
  return {
    explained,
    unused: [...given.values()].filter((e) => !used.has(e) && !isBlankReason(e.reason)),
    withoutReason: explained.filter((d) => d.reason === NO_REASON).length,
  };
}
