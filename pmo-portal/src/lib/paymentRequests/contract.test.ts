import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import refusalsEn from '@/public/locales/en/refusals.json';
import refusalsId from '@/public/locales/id/refusals.json';
import wordsEn from '@/public/locales/en/paymentRequests.json';
import wordsId from '@/public/locales/id/paymentRequests.json';
import {
  DOC_KINDS, LIST_DECISIONS, LIST_EVENT_KINDS, LIST_SOURCE_KINDS, LIST_STATUSES, NAMED_STEPS,
  FAST_TRACK_BLOCKS, PURCHASE_GATES, READER_REASONS, REFERENCE_ENTITIES, REFERENCE_IMPORT_REASONS, REFUSAL_CODES, REQUEST_EVENT_KINDS, REQUEST_HANDLINGS, REQUEST_STATUSES, REQUEST_STEPS,
  STEP_STATUSES, WITHHELD_TAX_TYPES,
} from './contract';
import { CLIENT_FUNCTIONS, DEFAULT_NEXT_NUMBER, DEFAULT_NUMBER_WIDTH, SERVICE_FUNCTIONS } from './contractFixtures';

const MIGRATIONS = path.join(fileURLToPath(new URL('../../..', import.meta.url)), '../supabase/migrations');
const read = (...numbers: string[]) => fs.readdirSync(MIGRATIONS).filter((file) => numbers.some((n) => file.startsWith(`${n}_`))).map((file) => fs.readFileSync(path.join(MIGRATIONS, file), 'utf8')).join('\n');
const tables = read('3230', '3238', '3248', '3256', '3261');
const stubs = read('3231', '3239', '3249', '3257', '3262', '3267');
const granted = (role: string) => [...stubs.matchAll(new RegExp(`^grant execute on function public\\.(\\w+)\\([^)]*\\) to ${role};`, 'gm'))].map((m) => m[1]).sort();
/** The values of each `check (<column> in (…))` of one table. */
const checkOf = (table: string, column: string): string[] => {
  const body = tables.split(`create table public.${table} (`)[1].split('\n);')[0];
  const list = new RegExp(`\\b${column} in \\(([^)]*)\\)`).exec(body);
  return [...list![1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
};
const sorted = (values: readonly string[]) => [...values].sort();
/** The newest text of every function of the epic, and the part of the ERP dispatch that writes an event of a request. */
const epic = fs.readdirSync(MIGRATIONS).filter((file) => /^32[3-6]\d_/.test(file)).map((file) => fs.readFileSync(path.join(MIGRATIONS, file), 'utf8')).join('\n').replace(/--.*$/gm, '');
const dispatch = fs.readFileSync(path.join(MIGRATIONS, '../functions/adapter-dispatch/paymentRequestGuard.ts'), 'utf8');
const words = (text: string) => [...text.matchAll(/'([a-z]+(?:_[a-z]+)*)'/g)].map((m) => m[1]);
/** The kinds in the calls of the log function and in the direct inserts of one events table. A kind is one word, or a choice between words. */
const writtenKinds = (part: 'request' | 'list'): string[] => {
  const kind = String.raw`((?:case when [^,]*? end)|'\w+')`;
  const logged = new RegExp(String.raw`payment_${part}_log\((?:[^,()]+,\s*)${part === 'list' ? '{3}' : ''}${kind}`, 'g');
  const inserted = new RegExp(String.raw`insert into public\.payment_${part}_events \([^)]*\)\s*(?:select|values \()[^;']*?('\w+')`, 'g');
  const found = [...epic.matchAll(logged), ...epic.matchAll(inserted)].flatMap((m) => words(m[1].replace(/case when .*? then/, '')));
  return [...new Set([...found, ...(part === 'request' ? [...dispatch.matchAll(/type BillPress = ([^;]*);/g)].flatMap((m) => words(m[1])) : [])])].sort();
};

describe('the payment request contract agrees with the database', () => {
  it('names every function that a signed-in person may call, and no other', () => {
    const named = Object.values(CLIENT_FUNCTIONS).flatMap((group) => Object.values(group));
    expect(named.length).toBeGreaterThan(40);
    expect(sorted(named)).toEqual(granted('authenticated'));
  });

  it('names every function of the service role, and no other', () => {
    expect(sorted(Object.values(SERVICE_FUNCTIONS))).toEqual(granted('service_role'));
  });

  it.each([
    ['payment_requests', 'status', REQUEST_STATUSES], ['payment_requests', 'doc_kind', DOC_KINDS], ['payment_requests', 'handling', REQUEST_HANDLINGS],
    ['payment_required_documents', 'kind', DOC_KINDS], ['payment_request_steps', 'step', REQUEST_STEPS], ['payment_request_steps', 'status', STEP_STATUSES],
    ['payment_request_steps', 'tax_type', WITHHELD_TAX_TYPES], ['payment_request_readers', 'reason', READER_REASONS], ['payment_request_step_people', 'step', NAMED_STEPS],
    ['payment_lists', 'status', LIST_STATUSES], ['payment_list_lines', 'source_kind', LIST_SOURCE_KINDS], ['payment_list_lines', 'decision', LIST_DECISIONS],
    ['accounting_references', 'entity_type', REFERENCE_ENTITIES],
  ] as const)('the values of %s.%s are the values of its check', (table, column, values) => {
    expect([...values]).toEqual(checkOf(table, column));
  });

  it('the settings of an organisation with no row are the column defaults', () => {
    expect(tables).toContain(`number_width          integer not null default ${DEFAULT_NUMBER_WIDTH} `);
    expect(tables).toContain(`next_number           bigint not null default ${DEFAULT_NEXT_NUMBER} `);
  });

  it('names every refusal code that the database functions state, and no other', () => {
    expect(sorted(REFUSAL_CODES)).toEqual(sorted([...new Set([...stubs.matchAll(/\bPR_[A-Z]+(?:_[A-Z]+)*\b/g)].map((m) => m[0]))]));
  });

  it('names every reason that stops a fast track approval', () => {
    const expression = /v_blocked := (case when p_paused[\s\S]*? end;)/.exec(read('3241'))![1];
    expect(sorted(FAST_TRACK_BLOCKS)).toEqual(sorted([...expression.matchAll(/then '(\w+)'/g)].map((m) => m[1])));
  });
  it('names every event kind that the database writes', () => {
    const request = writtenKinds('request');
    const list = writtenKinds('list');
    expect(request).toEqual(expect.arrayContaining(['created', 'sent', 'sent_again', 'file_replaced', 'step_approved', 'imported', 'bill_sent', 'bill_sent_again']));
    expect(list).toEqual(expect.arrayContaining(['created', 'line_added', 'date_set', 'line_dated', 'rest_moved', 'line_decided', 'rest_marked_pay', 'line_paid', 'done']));
    expect(request.filter((kind) => !(REQUEST_EVENT_KINDS as readonly string[]).includes(kind))).toEqual([]);
    expect(list.filter((kind) => !(LIST_EVENT_KINDS as readonly string[]).includes(kind))).toEqual([]);
  });

  it('names every reason of a refused reference, and no other', () => {
    const judged = epic.split('function public.accounting_reference_rows(')[1].split(' as why')[0].split('judged as (')[1];
    expect(sorted(REFERENCE_IMPORT_REASONS)).toEqual(sorted([...new Set([...judged.matchAll(/(?:then|else) '(\w+)'/g)].map((m) => m[1]))]));
  });

  it('names every purchase gate that the purchase state rule answers', () => {
    expect(sorted(PURCHASE_GATES)).toEqual(sorted([...new Set([...stubs.matchAll(/'PR_GATE: (\w+)'/g)].map((m) => m[1]))]));
  });
});

describe('the payment request words, in English and Indonesian', () => {
  it.each([['en', refusalsEn], ['id', refusalsId]] as const)('every refusal code has a sentence in %s', (_language, catalogue) => {
    expect(REFUSAL_CODES.filter((code) => !(catalogue as Record<string, string>)[code])).toEqual([]);
  });

  it.each([['en', wordsEn], ['id', wordsId]] as const)('every value a screen shows has its word in %s', (_language, words) => {
    const expected = {
      gate: PURCHASE_GATES, status: REQUEST_STATUSES, handling: REQUEST_HANDLINGS, docKind: DOC_KINDS, step: REQUEST_STEPS, stepStatus: STEP_STATUSES,
      event: REQUEST_EVENT_KINDS, listStatus: LIST_STATUSES, listEvent: LIST_EVENT_KINDS, taxType: WITHHELD_TAX_TYPES,
    };
    for (const [group, values] of Object.entries(expected)) {
      expect(Object.keys((words as unknown as Record<string, Record<string, string>>)[group]).sort(), group).toEqual(sorted(values));
    }
  });

  it('the Indonesian words are Supplier, invoice and Biasa', () => {
    const folder = fileURLToPath(new URL('../../../public/locales/id', import.meta.url));
    const files = fs.readdirSync(folder).filter((file) => /^paymentRequests.*\.json$/.test(file));
    expect(files).toContain('paymentRequests.json');
    const lines = files.flatMap((file) => fs.readFileSync(path.join(folder, file), 'utf8').split('\n').map((line) => `${file}: ${line.trim()}`));
    expect(lines.filter((line) => /\b(?:pemasok|tagihan)\b/i.test(line) || line.includes('"Normal"'))).toEqual([]);
  });
});
