import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { classifyMutationError, joinSentences, type ClassifyContext } from '@/src/lib/classifyMutationError';
import { formatDay } from '@/src/lib/format';
import { formatQuantity } from '@/src/lib/stockFormat';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';
import { useTerms } from '@/src/lib/i18n/terms';
import { catalogueSentence } from '@/src/lib/catalogueLookup';

/**
 * The database refuses with `raise exception 'FAMILY_CODE: sentence'`. This is the one place the app reads that protocol:
 * the user's sentence lives in the `refusals` namespace under the full code (`refusals:PCI_CREW`), in both languages,
 * and a gate (`scripts/check-refusal-codes.mjs`) fails CI for a code a migration raises that has no sentence.
 */
export interface Refusal { family: string; code: string; text: string; values: Record<string, string> }

const CODE_RE = /(?:^|[^A-Z0-9_])([A-Z][A-Z0-9]{1,5})_([A-Z0-9_]+):\s*(.*)$/s;
const DATE = /\d{4}-\d{2}-\d{2}/;
const day = (s: string): string => { const d = DATE.exec(s)?.[0]; return d ? formatDay(d) : ''; };
const qty = (s: string): string => formatQuantity(s, getNumberLocale());

/** Quantities in `details` that the copy shows in the reader's number format. */
const QUANTITIES = ['headroom', 'n', 'verified', 'ordered', 'billed', 'certified'];

function detailsValues(details: unknown): Record<string, string> {
  if (typeof details !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(details);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const entries = Object.entries(parsed as Record<string, unknown>);
    return entries.every(([, v]) => typeof v === 'string') ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Reads `FAMILY_CODE: text` from an error's message and its figures from `details` (a JSON object of strings), never from the sentence; null for any other error. */
export function parseRefusal(err: unknown): Refusal | null {
  if (err === null || typeof err !== 'object') return null;
  const { message, details } = err as { message?: unknown; details?: unknown };
  if (typeof message !== 'string') return null;
  const m = CODE_RE.exec(message);
  if (!m) return null;
  const code = `${m[1]}_${m[2]}`;
  const text = m[3];
  const values = { ...detailsValues(details) };
  // The crew tool functions write their one figure as a bare number.
  if (code === 'CTR_QTY_EXCEEDS_USABLE' && typeof details === 'string' && /^\d+$/.test(details)) values.usable = details;
  if (values.date) values.date = day(values.date);
  for (const key of QUANTITIES) if (values[key]) values[key] = qty(values[key]);
  if (values.available !== undefined && values.requested !== undefined) {
    values.available = qty(values.available);
    values.requested = qty(values.requested);
  }
  return { family: m[1], code, text, values };
}

/**
 * The figures with the `reason` of a refused row (`IMPORT_ROW`) in the reader's language. The reason is the text of a second
 * refusal: one that starts with a known code reads from the catalogue, any other keeps its text (#2745).
 */
export function reasonInWords(values: Record<string, string>, t: TFunction): Record<string, string> {
  const inner = parseRefusal({ message: values.reason });
  if (!inner || !values.reason.startsWith(`${inner.code}:`)) return values;
  const headline = catalogueSentence(t, `refusals:${inner.code}`, values);
  const detail = catalogueSentence(t, `refusals:${inner.code}_detail`, values);
  return { ...values, reason: headline ? refusalLine({ headline, detail }) : inner.text };
}

/** `known` is true when the sentence is a catalogue sentence for the database's own rule, false for the classifier's copy. */
export interface RefusalSentence { headline: string; detail: string; known: boolean }

export interface RefusalOptions {
  /** Extra values for the sentence, such as the organisation's words for an entity. */
  values?: Record<string, string>;
  context?: ClassifyContext;
}

/**
 * The user's words for a failed write: the `refusals:<CODE>` sentence (a `<CODE>_detail` entry is the second line, a
 * `<CODE>_figures` entry replaces the sentence when the refusal carries figures), else the shared classifier's product
 * copy. The server's own text and the code prefix never reach the screen.
 */
export function refusalText(err: unknown, t: TFunction, opts: RefusalOptions = {}): RefusalSentence {
  const r = parseRefusal(err);
  if (r) {
    const vars = reasonInWords({ ...r.values, ...opts.values }, t);
    const figures = Object.keys(r.values).length ? catalogueSentence(t, `refusals:${r.code}_figures`, vars) : '';
    const headline = figures || catalogueSentence(t, `refusals:${r.code}`, vars);
    if (headline) return { headline, detail: catalogueSentence(t, `refusals:${r.code}_detail`, vars), known: true };
  }
  const c = classifyMutationError(err, undefined, opts.context);
  return { headline: c.headline, detail: r ? '' : c.detail, known: false };
}

/** The two lines as one sentence, for a screen with a single text slot. */
export const refusalLine = ({ headline, detail }: Pick<RefusalSentence, 'headline' | 'detail'>): string => (detail ? joinSentences(headline, detail) : headline);

/**
 * `refusalText` bound to the active language; loads the `refusals` catalogue with the component. The organisation's words for
 * a work-order section reach every sentence as `{{section}}` / `{{sections}}`, so no sentence types the word.
 */
export function useRefusalText(): (err: unknown, opts?: RefusalOptions) => RefusalSentence {
  const { t } = useTranslation('refusals');
  const terms = useTerms();
  const words = { section: terms.section.toLowerCase(), sections: terms.sections.toLowerCase() };
  return (err, opts) => refusalText(err, t, { ...opts, values: { ...words, ...opts?.values } });
}

/** `useRefusalText` for a screen with one text slot: the sentence as a single line. */
export function useRefusalLine(): (err: unknown, opts?: RefusalOptions) => string {
  const text = useRefusalText();
  return (err, opts) => refusalLine(text(err, opts));
}
