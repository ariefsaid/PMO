/**
 * Transport codec tests.
 * FR-AR-019, AR-OD-001 (SSE transport, D1/D8).
 */
import { it, expect } from 'vitest';
import { encodeSse, decodeSseStream, languageFromLocale } from './transport';
import type { AgentEvent } from './port';
import type { AnswerSource } from './transport';

/** Create a fake ReadableStreamDefaultReader-like object from string chunks. */
function fakeReader(
  chunks: string[],
): ReadableStreamDefaultReader<Uint8Array> {
  const enc = new TextEncoder();
  let i = 0;
  return {
    read() {
      if (i < chunks.length) {
        return Promise.resolve({ value: enc.encode(chunks[i++]), done: false });
      }
      return Promise.resolve({ value: undefined, done: true });
    },
    cancel: () => Promise.resolve(),
    releaseLock: () => {},
    closed: Promise.resolve(undefined),
  } as unknown as ReadableStreamDefaultReader<Uint8Array>;
}

it('encodeSse emits one `data: <json>\\n\\n` frame per event', () => {
  const ev: AgentEvent = {
    id: 'e1',
    runId: 'r1',
    type: 'assistant',
    text: 'hi',
    createdAt: '2026-06-30T00:00:00Z',
  };
  expect(encodeSse(ev)).toBe(`data: ${JSON.stringify(ev)}\n\n`);
});

it('decodeSseStream yields each AgentEvent across chunk boundaries', async () => {
  const e1: AgentEvent = { id: 'e1', runId: 'r1', type: 'user', createdAt: 'x' };
  const e2: AgentEvent = {
    id: 'e2',
    runId: 'r1',
    type: 'status',
    payload: { status: 'completed' },
    createdAt: 'y',
  };
  const frames = encodeSse(e1) + encodeSse(e2);
  // split mid-frame to prove buffering
  const reader = fakeReader([frames.slice(0, 10), frames.slice(10)]);
  const out: AgentEvent[] = [];
  for await (const ev of decodeSseStream(reader)) out.push(ev);
  expect(out).toEqual([e1, e2]);
});

it('AC-ACG-033 languageFromLocale maps the app locale to the wire language, English on anything unknown', () => {
  expect(languageFromLocale('id')).toBe('id');
  expect(languageFromLocale('id-ID')).toBe('id');
  expect(languageFromLocale('en')).toBe('en');
  expect(languageFromLocale('en-GB')).toBe('en');
  // FR-ACG-054: a missing or unsupported value means English.
  expect(languageFromLocale(undefined)).toBe('en');
  expect(languageFromLocale(null)).toBe('en');
  expect(languageFromLocale('fr-FR')).toBe('en');
});

it('AC-ACG-046 an assistant answer carries `sources` across the wire: type, key, title and path, no row data', async () => {
  const sources: AnswerSource[] = [
    { kind: 'record', key: 'projects', title: 'Projects' },
    { kind: 'guide', key: 'crews/record-daily-attendance.md', title: 'Record daily attendance', path: 'crews/record-daily-attendance.md' },
  ];
  const answer: AgentEvent = { id: 'a1', runId: 'r1', type: 'assistant', text: 'Here you go.', sources, createdAt: 'z' };
  const out: AgentEvent[] = [];
  for await (const ev of decodeSseStream(fakeReader([encodeSse(answer)]))) out.push(ev);
  expect(out).toEqual([answer]);
  expect(out[0].sources?.map((s) => s.kind)).toEqual(['record', 'guide']);
  // an answer without sources stays valid: the field is optional
  const plain: AgentEvent = { id: 'a2', runId: 'r1', type: 'assistant', text: 'Hi', createdAt: 'z' };
  expect(plain.sources).toBeUndefined();
});
