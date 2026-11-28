// Measures what the assistant catalog costs at cold start (NFR-ACG-004) and what one `find` costs.
//
// Run:
//   deno run -A --no-lock --config supabase/functions/agent-chat/deno.json scripts/measure-catalog-load.ts
//
// What it prints, in order:
//   sizes        the bytes of the generated modules
//   cold         the FIRST import of the catalog, then of the guide index — module parse + evaluate,
//                which is what a fresh isolate pays before it can answer
//   warm         further imports (already cached: the floor, reported so the cold number is not read
//                as noise)
//   indexBuild   the first `find` per language (builds that language's index)
//   find         p50/p95 once both languages are warm (the NFR's 50 ms budget)
//
// The plan's rule: if the cold import is over 100 ms, split the guide index by language
// (`guide.en.generated.ts` / `guide.id.generated.ts`, loaded on first use in `catalog/search.ts`).
// This script's output is the evidence for that decision.
const CATALOG_DIR = new URL('../supabase/functions/agent-chat/catalog/', import.meta.url);
const url = (name: string) => new URL(name, CATALOG_DIR).href;

const sizes: Record<string, number> = {};
for (const name of ['catalog.generated.ts', 'guide.generated.ts', 'guide.en.generated.ts', 'guide.id.generated.ts', 'db-facts.generated.json']) {
  try {
    sizes[name] = (await Deno.stat(new URL(name, CATALOG_DIR))).size;
  } catch {
    /* a split file only exists after the split */
  }
}
console.log(JSON.stringify({ sizes }));

const time = async <T>(fn: () => Promise<T>): Promise<[number, T]> => {
  const start = performance.now();
  const value = await fn();
  return [performance.now() - start, value];
};
const round = (n: number): number => Math.round(n * 100) / 100;
const pct = (values: number[], p: number): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
};

// ── cold: one module at a time, so the split (if any) shows in the numbers ──
const [catalogMs] = await time(() => import(url('catalog.generated.ts')));
const guideFiles = sizes['guide.en.generated.ts'] ? ['guide.en.generated.ts', 'guide.id.generated.ts'] : ['guide.generated.ts'];
const guideMs: Record<string, number> = {};
for (const file of guideFiles) {
  const [ms] = await time(() => import(url(file)));
  guideMs[file] = round(ms);
}
const coldTotal = round(catalogMs + Object.values(guideMs).reduce((a, b) => a + b, 0));
console.log(JSON.stringify({ cold: { catalogMs: round(catalogMs), guideMs, totalMs: coldTotal } }));

// ── warm: 20 re-imports (cached) ──
const warm: number[] = [];
for (let i = 0; i < 20; i++) {
  const [ms] = await time(() => Promise.all([import(url('catalog.generated.ts')), ...guideFiles.map((f) => import(url(f)))]));
  warm.push(ms);
}
console.log(
  JSON.stringify({
    warm: { samples: warm.length, minMs: round(Math.min(...warm)), p50Ms: round(pct(warm, 50)), p95Ms: round(pct(warm, 95)), maxMs: round(Math.max(...warm)) },
  }),
);

// ── index build: the first find per language ──
const { findCatalog } = await import(url('search.ts'));
const ctx = { role: 'Project Manager', switches: {} };
const indexBuild: Record<string, number> = {};
for (const lang of ['en', 'id'] as const) {
  const [ms] = await time(async () => findCatalog({ query: 'material request', lang }, ctx));
  indexBuild[lang] = round(ms);
}

// ── find: warm, mixed languages and real queries ──
const queries = ['material request', 'how do I request materials', 'committed spend', 'work orders', 'stock items', 'permintaan material'];
const findMs: number[] = [];
for (let i = 0; i < 60; i++) {
  const [ms] = await time(async () => findCatalog({ query: queries[i % queries.length], lang: i % 2 === 0 ? 'en' : 'id' }, ctx));
  findMs.push(ms);
}
console.log(
  JSON.stringify({
    indexBuildMs: indexBuild,
    find: { samples: findMs.length, minMs: round(Math.min(...findMs)), p50Ms: round(pct(findMs, 50)), p95Ms: round(pct(findMs, 95)), maxMs: round(Math.max(...findMs)) },
  }),
);

// The decision rule from the plan: split the guide index by language when the cold import is over
// 100 ms. Read it against the LOWEST observation: a shared, loaded host can inflate one import run by
// 10x (runs of the same unchanged file measured 30-374 ms while the host's load average was 55 on 10
// cores), and only the floor estimates what an idle isolate pays.
const verdict =
  coldTotal > 100
    ? `over the 100 ms budget on this run (${coldTotal} ms); re-measure on an idle host before splitting`
    : `within budget: cold import ${coldTotal} ms <= 100 ms (NFR-ACG-004)`;
console.log(verdict);
if (coldTotal > 100 && !sizes['guide.en.generated.ts']) {
  console.log('A split would be: guide.en.generated.ts + guide.id.generated.ts, loaded on first use in catalog/search.ts.');
}
