/**
 * The sources of a turn's final answer (S5 T5.6, FR-ACG-085, AC-ACG-046): the record types `read` was asked
 * for and the guide pages `find` returned. Built from tool INPUTS and result metadata only, so the answer
 * event can never carry a row value or a record's title.
 */
import type { AnswerSource } from '../../../pmo-portal/src/lib/agent/runtime/port.ts';
import { CATALOG } from './catalog/catalog.generated.ts';
import type { Lang } from './catalog/types.ts';

/** More chips than this are noise in the panel. */
export const MAX_SOURCES = 8;

const isErrorResult = (result: unknown): boolean =>
  !result || typeof result !== 'object' || (result as { error?: unknown }).error !== undefined;

/** The sources one finished tool call contributes (none for any other tool, or for a refused call). */
export function sourcesFromCall(tool: string, input: unknown, result: unknown, lang: Lang): AnswerSource[] {
  if (isErrorResult(result)) return [];
  if (tool === 'read') {
    const entity = (input as { entity?: unknown } | undefined)?.entity;
    if (typeof entity !== 'string') return [];
    const title = CATALOG.entities.find((e) => e.key === entity)?.description?.[lang];
    return title ? [{ kind: 'record', key: entity, title }] : [];
  }
  if (tool === 'find') {
    const results = (result as { results?: unknown }).results;
    if (!Array.isArray(results)) return [];
    return results.flatMap((r: { kind?: unknown; title?: unknown; path?: unknown }) =>
      r?.kind === 'guide' && typeof r.title === 'string' && typeof r.path === 'string'
        ? [{ kind: 'guide' as const, key: r.path, title: r.title, path: r.path }]
        : []);
  }
  return [];
}

/** Collects a turn's sources, first seen first, without duplicates. */
export function makeSourceCollector(lang: Lang) {
  const seen = new Map<string, AnswerSource>();
  return {
    record(tool: string, input: unknown, result: unknown): void {
      for (const source of sourcesFromCall(tool, input, result, lang)) {
        const id = `${source.kind}:${source.key}`;
        if (!seen.has(id) && seen.size < MAX_SOURCES) seen.set(id, source);
      }
    },
    /** Fields to spread onto the final answer event: nothing when the turn used no source. */
    fields(): { sources?: AnswerSource[] } {
      return seen.size ? { sources: [...seen.values()] } : {};
    },
  };
}
