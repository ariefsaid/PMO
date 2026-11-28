/**
 * `find` — lexical search over the catalog and the guide index (FR-ACG-011..015, NFR-ACG-002/004).
 *
 * Why BM25 rather than an exact match: the model's query is the user's words, not a key. BM25 over
 * key + aliases (weight 3) and description (weight 1) ranks the right type first from one or two
 * everyday words, needs no index server, and is deterministic — the same query always returns the
 * same order (which is what makes the tests worth writing).
 *
 * Rules this module owns:
 *   - only VISIBLE entries are searched (`./visible.ts`), so a hidden plan key or role can never
 *     appear, be counted or be hinted at (AC-ACG-008/012);
 *   - the user's language ranks first; a document with no chunk in it falls back to English and the
 *     result says so (FR-ACG-055, AC-ACG-034);
 *   - each result is at most MAX_RESULT_CHARS and the reply at most MAX_REPLY_CHARS (NFR-ACG-002);
 *   - no database call, ever (FR-ACG-015) — the callers pass the generated modules in.
 *
 * The index for a source is built once per isolate (WeakMap) and scored per call, so `find` costs
 * tokenisation, not catalog parsing, on every request (NFR-ACG-004).
 */
import type { Catalog, CatalogAction, CatalogEntity, GuideChunk, Lang } from './types.ts';
import { actionVisible, entityVisible, guideVisible, type VisCtx } from './visible.ts';
import type { FindOptions, FindReply, FindResult, ResultKind } from './findTypes.ts';
import { CATALOG } from './catalog.generated.ts';
import { GUIDE, GUIDE_TERMS } from './guide.generated.ts';

/** One guide/term result is capped here (FR-ACG-013). */
export const MAX_RESULT_CHARS = 600;
/** The whole reply is capped here (NFR-ACG-002). */
export const MAX_REPLY_CHARS = 3600;
/** Default and hard maximum result counts (FR-ACG-011). */
export const DEFAULT_LIMIT = 5;
export const HARD_LIMIT = 8;

// BM25 parameters (the standard values the plan names).
const K1 = 1.2;
const B = 0.75;
/** A query word of this length or more also matches document words it prefixes ("mater" → material). */
const PREFIX_MIN = 4;

/** What `find` searches: the generated catalog and the generated guide index. */
export interface FindSource {
  catalog: Catalog;
  guide: readonly GuideChunk[];
  /** The README's "Words this guide uses" (English, per the README's own language). */
  guideTerms?: readonly { key: string; lang: Lang; text: string }[];
}

/** Production source: the committed generated modules. */
export const LIVE_SOURCE: FindSource = { catalog: CATALOG, guide: GUIDE, guideTerms: GUIDE_TERMS };

const KIND_RANK: Record<ResultKind, number> = { record: 0, action: 1, guide: 2, term: 3 };

/** Lowercase, strip diacritics, split on anything that is not a letter or digit, drop 1-char tokens. */
export function tokenise(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
}

interface Doc {
  kind: ResultKind;
  /** One entry across languages (guides pair by page+slug), so ties and dedupe are per entry. */
  group: string;
  lang: Lang;
  englishFallback: boolean;
  /** Ordered source position — the deterministic tie-break after kind. */
  order: number;
  tf: Map<string, number>;
  length: number;
  item: CatalogEntity | CatalogAction | GuideChunk | { key: string; lang: Lang; text: string };
}

interface LangIndex {
  docs: Doc[];
  df: Map<string, number>;
  avgLength: number;
}

const indexes = new WeakMap<FindSource, Map<Lang, LangIndex>>();

function addField(tf: Map<string, number>, text: string, weight: number, counter: { length: number }): void {
  for (const token of tokenise(text)) {
    tf.set(token, (tf.get(token) ?? 0) + weight);
    counter.length += 1;
  }
}

function buildLangIndex(source: FindSource, lang: Lang): LangIndex {
  const docs: Doc[] = [];
  let order = 0;
  const push = (doc: Omit<Doc, 'tf' | 'length' | 'order'> & { fields: [string, number][] }) => {
    const tf = new Map<string, number>();
    const counter = { length: 0 };
    for (const [text, weight] of doc.fields) addField(tf, text, weight, counter);
    if (tf.size === 0) return;
    const { fields: _fields, ...rest } = doc;
    docs.push({ ...rest, tf, length: Math.max(counter.length, 1), order: order++ });
  };

  for (const e of source.catalog.entities) {
    push({
      kind: 'record',
      group: `record:${e.key}`,
      lang,
      englishFallback: false,
      item: e,
      fields: [[`${e.key} ${e.aliases.join(' ')}`, 3], [e.description[lang], 1]],
    });
  }
  for (const a of source.catalog.actions) {
    push({
      kind: 'action',
      group: `action:${a.name}`,
      lang,
      englishFallback: false,
      item: a,
      fields: [[`${a.name} ${a.aliases.join(' ')}`, 3], [a.description[lang], 1]],
    });
  }

  const terms = [
    ...source.catalog.terms.map((t) => ({ key: t.key, lang: t.lang, text: t.text })),
    ...(source.guideTerms ?? []).map((t) => ({ key: t.key, lang: t.lang, text: t.text })),
  ];
  const other: Lang = lang === 'en' ? 'id' : 'en';
  const guideGroups = new Set(source.guide.filter((c) => c.lang === lang).map((c) => c.id.replace(/:(en|id)$/, '')));
  const termGroups = new Set(terms.filter((t) => t.lang === lang).map((t) => `term:${t.key}`));

  for (const chunk of source.guide) {
    if (chunk.lang !== lang) continue;
    push({
      kind: 'guide',
      group: `guide:${chunk.id.replace(/:(en|id)$/, '')}`,
      lang,
      englishFallback: false,
      item: chunk,
      fields: [[chunk.title, 3], [chunk.section, 1.5], [chunk.text, 1]],
    });
  }
  for (const term of terms) {
    if (term.lang !== lang) continue;
    push({ kind: 'term', group: `term:${term.key}`, lang, englishFallback: false, item: term, fields: [[term.key, 3], [term.text, 1]] });
  }

  // Fallback: a document with no chunk in the user's language is served in the OTHER language, and
  // the result says so (FR-ACG-055). It enters the same index, so the ranking is unchanged.
  if (lang !== other) {
    for (const chunk of source.guide) {
      if (chunk.lang !== other) continue;
      const group = chunk.id.replace(/:(en|id)$/, '');
      if (guideGroups.has(group)) continue;
      push({
        kind: 'guide',
        group: `guide:${group}`,
        lang: other,
        englishFallback: true,
        item: chunk,
        fields: [[chunk.title, 3], [chunk.section, 1.5], [chunk.text, 1]],
      });
      guideGroups.add(group);
    }
    for (const term of terms) {
      if (term.lang !== other) continue;
      const group = `term:${term.key}`;
      if (termGroups.has(group)) continue;
      push({ kind: 'term', group, lang: other, englishFallback: true, item: term, fields: [[term.key, 3], [term.text, 1]] });
      termGroups.add(group);
    }
  }

  const df = new Map<string, number>();
  for (const doc of docs) for (const token of doc.tf.keys()) df.set(token, (df.get(token) ?? 0) + 1);
  const avgLength = docs.length ? docs.reduce((n, d) => n + d.length, 0) / docs.length : 1;
  return { docs, df, avgLength };
}

function indexFor(source: FindSource, lang: Lang): LangIndex {
  let byLang = indexes.get(source);
  if (!byLang) {
    byLang = new Map();
    indexes.set(source, byLang);
  }
  let index = byLang.get(lang);
  if (!index) {
    index = buildLangIndex(source, lang);
    byLang.set(lang, index);
  }
  return index;
}

/** Weighted term frequency, with prefix credit for query words of PREFIX_MIN+ characters. */
function weightedTf(doc: Doc, q: string): number {
  let tf = doc.tf.get(q) ?? 0;
  if (q.length >= PREFIX_MIN && q.length < 40) {
    for (const [token, count] of doc.tf) {
      if (token.length > q.length && token.startsWith(q)) tf += count * 0.5;
    }
  }
  return tf;
}

function idf(index: LangIndex, q: string): number {
  const n = index.docs.length;
  if (n === 0) return 0;
  const df = index.df.get(q) ?? 0;
  return Math.log(1 + (n - df + 0.5) / (df + 0.5));
}

function isVisible(doc: Doc, ctx: VisCtx): boolean {
  if (doc.kind === 'record') return entityVisible(doc.item as CatalogEntity, ctx);
  if (doc.kind === 'action') return actionVisible(doc.item as CatalogAction, ctx);
  if (doc.kind === 'guide') return guideVisible(doc.item as GuideChunk, ctx);
  return true;
}

function toResult(doc: Doc): FindResult {
  const clamp = (text: string, max = MAX_RESULT_CHARS) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);
  if (doc.kind === 'record') {
    const e = doc.item as CatalogEntity;
    return {
      kind: 'record',
      key: e.key,
      description: clamp(e.description[doc.lang], 200),
      columns: e.columns.map((c) => ({ name: c.name, type: c.type, sum: c.numeric, group: c.groupable })),
      ...(e.requiredFilter ? { requiredFilter: e.requiredFilter } : {}),
      money: e.money,
    };
  }
  if (doc.kind === 'action') {
    const a = doc.item as CatalogAction;
    return {
      kind: 'action',
      name: a.name,
      description: clamp(a.description[doc.lang], 200),
      args: a.args.map((arg) => ({
        name: arg.name,
        type: arg.type,
        required: arg.required,
        ...(arg.enum ? { allowed: arg.enum } : {}),
      })),
      requiresConfirmation: true,
      ...(a.roles ? { roles: a.roles } : {}),
    };
  }
  if (doc.kind === 'guide') {
    const c = doc.item as GuideChunk;
    return {
      kind: 'guide',
      title: c.title,
      section: c.section,
      excerpt: clamp(c.text),
      path: c.page,
      roles: c.roles,
      language: c.lang,
      ...(doc.englishFallback ? { englishFallback: true as const } : {}),
    };
  }
  const t = doc.item as { key: string; lang: Lang; text: string };
  return {
    kind: 'term',
    key: t.key,
    text: clamp(t.text),
    language: t.lang,
    ...(doc.englishFallback ? { englishFallback: true as const } : {}),
  };
}

/** What one result costs the reply: its JSON, which is what the model is handed (NFR-ACG-002). */
const resultSize = (r: FindResult): number => JSON.stringify(r).length;

const clip = (text: string, max: number): string => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);

/**
 * Keep one result inside MAX_RESULT_CHARS. The role hint and the excerpt are trimmed first (they are
 * guidance); an entity's column list is trimmed LAST and the result then says so, because a model that
 * needs a column this missed can ask again with the entity's key (FR-ACG-013).
 */
function clampResult(r: FindResult): FindResult {
  if (resultSize(r) <= MAX_RESULT_CHARS) return r;
  if (r.kind === 'guide') {
    let roles = r.roles;
    let excerpt = r.excerpt;
    const build = (): FindResult => ({ ...r, roles, excerpt });
    if (resultSize(build()) > MAX_RESULT_CHARS) roles = clip(roles, 140);
    while (resultSize(build()) > MAX_RESULT_CHARS && excerpt.length > 120) excerpt = clip(excerpt, excerpt.length - 120);
    return build();
  }
  if (r.kind === 'record') {
    const description = clip(r.description, 120);
    let columns = r.columns;
    while (resultSize({ ...r, description, columns }) > MAX_RESULT_CHARS && columns.length > 1) {
      columns = columns.slice(0, -1);
    }
    const clamped: FindResult = { ...r, description, columns };
    return columns.length < r.columns.length ? { ...clamped, columnsTruncated: true } : clamped;
  }
  if (r.kind === 'action') {
    const description = clip(r.description, 120);
    let args = r.args;
    while (resultSize({ ...r, description, args }) > MAX_RESULT_CHARS && args.length > 1) args = args.slice(0, -1);
    return { ...r, description, args };
  }
  return { ...r, text: clip(r.text, MAX_RESULT_CHARS / 2) };
}

/**
 * Search the catalog and guide index for one request.
 *
 * `kind` narrows the search (the model's `kind` argument); visibility is applied before scoring, so a
 * hidden entry cannot win a slot even when it would have ranked first.
 */
export function findCatalog(opts: FindOptions, ctx: VisCtx, source: FindSource = LIVE_SOURCE): FindReply {
  const query = typeof opts.query === 'string' ? opts.query : '';
  const lang: Lang = opts.lang === 'id' ? 'id' : 'en';
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1), HARD_LIMIT);
  const queryTokens = tokenise(query);
  const index = indexFor(source, lang);

  const scored: { doc: Doc; score: number }[] = [];
  if (queryTokens.length > 0) {
    for (const doc of index.docs) {
      if (opts.kind && doc.kind !== opts.kind) continue;
      if (!isVisible(doc, ctx)) continue;
      let score = 0;
      for (const q of queryTokens) {
        const tf = weightedTf(doc, q);
        if (tf === 0) continue;
        const norm = 1 - B + (B * doc.length) / index.avgLength;
        score += idf(index, q) * ((tf * (K1 + 1)) / (tf + K1 * norm));
      }
      if (score > 0) scored.push({ doc, score });
    }
  }

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      KIND_RANK[a.doc.kind] - KIND_RANK[b.doc.kind] ||
      a.doc.group.localeCompare(b.doc.group) ||
      a.doc.order - b.doc.order,
  );

  // One entry per group: a guide page pair yields both languages, and the answer wants the page once.
  const seen = new Set<string>();
  const picked: Doc[] = [];
  for (const { doc } of scored) {
    if (seen.has(doc.group)) continue;
    seen.add(doc.group);
    picked.push(doc);
  }

  const results: FindResult[] = [];
  let chars = 0;
  let truncated = false;
  for (const doc of picked.slice(0, limit)) {
    const result = clampResult(toResult(doc));
    const size = resultSize(result);
    if (results.length > 0 && chars + size > MAX_REPLY_CHARS) {
      truncated = true;
      break;
    }
    results.push(result);
    chars += size;
  }

  const englishFallback = results.some((r) => (r.kind === 'guide' || r.kind === 'term') && r.englishFallback === true);
  // AC-ACG-034: the answer says the page is in the other language, in the user's own language.
  const fallbackNote =
    lang === 'id'
      ? 'Some guide pages have no Bahasa version; the English page is shown.'
      : 'Some guide pages exist only in Bahasa Indonesia; the Indonesian page is shown.';
  const note =
    results.length === 0 ? 'Nothing in the catalog matched that query.' : englishFallback ? fallbackNote : undefined;

  return {
    query,
    language: lang,
    results,
    matched: picked.length,
    englishFallback,
    truncated,
    ...(note ? { note } : {}),
  };
}
