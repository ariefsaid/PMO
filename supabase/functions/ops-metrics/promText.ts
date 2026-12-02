/**
 * promText — a strict, allowlist-driven parser for the Prometheus text exposition format that the
 * Supabase Metrics API returns (#3304, T-3304-3; AC-OMR-010).
 *
 * Deliberately NOT a general parser: it keeps only what `OPS_METRICS_ALLOWLIST` names, resolves
 * multi-sample entries by label `select` / deterministic `pick`, and reports every allowlisted
 * series that is missing or ambiguous, so the relay can fail LOUD (FR-OMR-004) instead of charting
 * a zero. Labels are read for selection and then dropped — the export never carries them
 * (FR-OMR-002). Input is bounded (maxSamples + max length) so a hostile or bloated payload costs
 * bounded work (FR-OMR-007's CPU half; the byte cap itself is the stream reader's job).
 *
 * Supports the subset the endpoint emits and any standard exporter may: HELP/TYPE comment lines,
 * `name{a="1",b="2"} value [timestamp]`, bare `name value`, escaped label values (\\, \", \n),
 * +Inf/-Inf/NaN refused (a non-finite gauge cannot drive a threshold honestly).
 */
import { OPS_METRICS_ALLOWLIST, ruleFor, type SeriesRule } from './allowlist.ts';

export const MAX_PARSED_SAMPLES = 5000;

export interface ParsedSample {
  name: string;
  value: number;
  labels: Record<string, string>;
  /** Exporter-supplied timestamp in ms when the line carried one. */
  timestampMs?: number;
}

export interface ResolvedValue {
  value: number;
  /** The sample's own timestamp (ms) when the exporter supplied one. */
  timestampMs?: number;
}

export interface ResolveResult {
  /** One resolved value per allowlisted series found. */
  values: Map<string, ResolvedValue>;
  /** Allowlisted series absent from the payload. */
  missing: string[];
  /** Allowlisted series with several matching samples and no `pick` to decide. */
  ambiguous: string[];
  totalParsed: number;
}

/** Parse every sample line of a Prometheus text payload (bounded). Throws on a malformed line. */
export function parsePrometheusText(text: string, maxSamples = MAX_PARSED_SAMPLES): ParsedSample[] {
  if (text.length > MAX_TEXT_LENGTH) throw new ParseError(`payload exceeds the ${MAX_TEXT_LENGTH}-character parse bound`);
  const out: ParsedSample[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (out.length >= maxSamples) throw new ParseError(`payload exceeds ${maxSamples} samples`);
    out.push(parseLine(line));
  }
  return out;
}

export class ParseError extends Error {}

const MAX_TEXT_LENGTH = 2_000_000; // mirrors the 2 MiB stream cap in logic.ts

const NAME = /[a-zA-Z_:][a-zA-Z0-9_:]*/;

function parseLine(line: string): ParsedSample {
  const nameMatch = NAME.exec(line);
  if (!nameMatch || nameMatch.index !== 0) throw new ParseError(`malformed metric line: ${line.slice(0, 80)}`);
  const name = nameMatch[0];
  let rest = line.slice(name.length);
  const labels: Record<string, string> = {};
  if (rest.startsWith('{')) {
    const close = findLabelBlockEnd(rest);
    if (close < 0) throw new ParseError(`unterminated label block: ${line.slice(0, 80)}`);
    parseLabels(rest.slice(1, close), labels);
    rest = rest.slice(close + 1);
  }
  const parts = rest.trim().split(/\s+/);
  if (parts.length < 1 || parts.length > 2 || parts[0] === '') throw new ParseError(`malformed value section: ${line.slice(0, 80)}`);
  const value = Number(parts[0]);
  if (!Number.isFinite(value)) throw new ParseError(`non-finite value refused: ${line.slice(0, 80)}`);
  let timestampMs: number | undefined;
  if (parts.length === 2) {
    const ts = Number(parts[1]);
    if (!Number.isFinite(ts) || ts <= 0) throw new ParseError(`malformed timestamp: ${line.slice(0, 80)}`);
    timestampMs = ts;
  }
  return { name, value, labels, timestampMs };
}

/** Index of the `}` closing the label block (a `}` may appear inside a quoted label value). */
function findLabelBlockEnd(block: string): number {
  let inQuotes = false;
  let escape = false;
  for (let i = 1; i < block.length; i++) {
    const ch = block[i];
    if (escape) { escape = false; continue; }
    if (ch === '\\') { escape = true; continue; }
    if (ch === '"') { inQuotes = !inQuotes; continue; }
    if (ch === '}' && !inQuotes) return i;
  }
  return -1;
}

function parseLabels(body: string, out: Record<string, string>): void {
  let i = 0;
  const n = body.length;
  const readName = (): string => {
    const m = /^[a-zA-Z_][a-zA-Z0-9_]*/.exec(body.slice(i));
    if (!m) throw new ParseError(`malformed label name near: ${body.slice(i, i + 40)}`);
    i += m[0].length;
    return m[0];
  };
  const readQuoted = (): string => {
    if (body[i] !== '"') throw new ParseError(`label value must be quoted near: ${body.slice(i, i + 40)}`);
    i++;
    let v = '';
    while (i < n) {
      const ch = body[i];
      if (ch === '\\' && i + 1 < n) {
        const next = body[i + 1];
        v += next === 'n' ? '\n' : next;
        i += 2;
        continue;
      }
      if (ch === '"') { i++; return v; }
      v += ch;
      i++;
    }
    throw new ParseError('unterminated label value');
  };
  for (;;) {
    // skip whitespace and commas between pairs
    while (i < n && (body[i] === ',' || body[i] === ' ' || body[i] === '\t')) i++;
    if (i >= n) return;
    const key = readName();
    while (i < n && body[i] === ' ') i++;
    if (body[i] !== '=') throw new ParseError(`label missing '=' near: ${body.slice(i, i + 40)}`);
    i++;
    while (i < n && body[i] === ' ') i++;
    out[key] = readQuoted();
  }
}

/**
 * Resolve the allowlist against parsed samples: per rule, select by labels, then reduce
 * (`min`/`max`/`sum`) or refuse ambiguity. A single matching sample is used directly.
 */
export function resolveSeries(parsed: ParsedSample[], rules: readonly SeriesRule[] = OPS_METRICS_ALLOWLIST): ResolveResult {
  const values = new Map<string, ResolvedValue>();
  const missing: string[] = [];
  const ambiguous: string[] = [];
  for (const rule of rules) {
    let matches = parsed.filter((s) => s.name === rule.name);
    if (rule.select) matches = matches.filter((s) => Object.entries(rule.select!).every(([k, v]) => s.labels[k] === v));
    if (matches.length === 0) { missing.push(rule.name); continue; }
    if (matches.length === 1) {
      values.set(rule.name, { value: matches[0].value, timestampMs: matches[0].timestampMs });
      continue;
    }
    if (!rule.pick) { ambiguous.push(rule.name); continue; }
    const picked = matches.reduce((acc, s) => {
      if (acc === undefined) return s.value;
      return rule.pick === 'min' ? Math.min(acc, s.value) : rule.pick === 'max' ? Math.max(acc, s.value) : acc + s.value;
    }, undefined as number | undefined)!;
    values.set(rule.name, { value: picked });
  }
  return { values, missing, ambiguous, totalParsed: parsed.length };
}

export { ruleFor };
