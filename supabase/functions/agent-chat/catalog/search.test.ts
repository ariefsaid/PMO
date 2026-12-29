/**
 * AC-ACG-010/011/012/032/034 + FR-ACG-011..015 — the `find` ranking.
 *
 * Binding rule: this suite imports the SHIPPED module (`./search.ts`). The ranking tests use a small
 * fixture catalog so the expectation is the RULE (entity beats action on a tie, aliases outrank the
 * description, hidden entries never appear) rather than whatever today's fragments happen to contain;
 * the guide tests run against the real generated guide index.
 */
import { assertEquals, assert } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { findCatalog, MAX_REPLY_CHARS, MAX_RESULT_CHARS, type FindSource } from './search.ts';
import { CATALOG } from './catalog.generated.ts';
import { GUIDE } from './guide.generated.ts';
import type { Catalog, CatalogAction, CatalogEntity } from './types.ts';

const entity = (key: string, en: string, id: string, extra: Partial<CatalogEntity> = {}): CatalogEntity => ({
  key,
  kind: 'table',
  table: key,
  description: { en, id },
  aliases: [],
  columns: [
    { name: 'id', type: 'uuid', numeric: false, groupable: false },
    { name: 'status', type: 'text', numeric: false, groupable: true },
  ],
  money: false,
  wave: 1,
  ...extra,
});

const action = (name: string, en: string, id: string, extra: Partial<CatalogAction> = {}): CatalogAction => ({
  name,
  kind: 'rpc',
  target: `${name}_rpc`,
  fixed: {},
  args: [
    { name: 'project', type: 'uuid', required: true, description: { en: 'Project', id: 'Proyek' } },
    { name: 'priority', type: 'string', required: false, enum: ['Low', 'High'], description: { en: 'Priority', id: 'Prioritas' } },
  ],
  description: { en, id },
  aliases: [],
  summary: { en: 'Save a material request', id: 'Simpan permintaan material' },
  job: 'site.request',
  group: 'site',
  ...extra,
});

const FIXTURE: FindSource = {
  catalog: {
    version: 'fixture',
    entities: [
      entity('material_requests', 'Material requests', 'Permintaan material', { aliases: ['material request', 'permintaan material'] }),
      entity('procurements', 'Procurement cases', 'Kasus pengadaan'),
      entity('stock_items', 'Stock items', 'Barang stok', { planKey: 'stock' }),
      entity('payments', 'Payments', 'Pembayaran', { money: true, readRoles: ['Admin', 'Executive', 'Project Manager', 'Finance'] }),
    ],
    actions: [
      action('save_material_request_draft', 'Save a material request draft', 'Simpan draf permintaan material', { aliases: ['material request'] }),
      action('query_stock', 'Stock on hand', 'Stok tersedia', { planKey: 'stock' }),
    ],
    terms: [
      { key: 'committed_spend', lang: 'en', text: 'Committed spend — a project’s open purchase commitment.' },
      { key: 'committed_spend', lang: 'id', text: 'Komitmen belanja — komitmen pembelian proyek yang terbuka.' },
    ],
  } as Catalog,
  guide: [
    { id: 'material-requests/request-materials.md#overview:en', page: 'material-requests/request-materials.md', title: 'Request materials', section: 'Request materials', lang: 'en', roles: 'any member', text: 'Raise a material request against a work order.' },
    { id: 'material-requests/request-materials.md#steps:en', page: 'material-requests/request-materials.md', title: 'Request materials', section: 'Steps', lang: 'en', roles: 'any member', text: 'Open Material requests and choose New request.' },
    { id: 'material-requests/request-materials.md#overview:id', page: 'material-requests/request-materials.md', title: 'Mengajukan permintaan material', section: 'Mengajukan permintaan material', lang: 'id', roles: 'any member', text: 'Ajukan permintaan material untuk sebuah perintah kerja.' },
    { id: 'material-requests/request-materials.md#steps:id', page: 'material-requests/request-materials.md', title: 'Mengajukan permintaan material', section: 'Langkah-langkah', lang: 'id', roles: 'any member', text: 'Buka Permintaan material dan pilih Permintaan baru.' },
    { id: 'office/fiscal-calendar.md#steps:en', page: 'office/fiscal-calendar.md', title: 'Fiscal calendar', section: 'Steps', lang: 'en', roles: 'Admin', text: 'Open Administration and pick the first month of your fiscal year.' },
  ],
};

const PM = { role: 'Project Manager', switches: { stock: true } };

Deno.test('AC-ACG-010 "material request" ranks the material request entity first, above the action', () => {
  const reply = findCatalog({ query: 'material request', lang: 'en' }, PM, FIXTURE);
  assert(reply.results.length > 0, 'something matched');
  const first = reply.results[0];
  assertEquals(first.kind, 'record');
  assertEquals(first.kind === 'record' && first.key, 'material_requests');
  const names = reply.results.filter((r) => r.kind === 'action').map((r) => (r.kind === 'action' ? r.name : ''));
  assert(names.includes('save_material_request_draft'), 'the action for the same words is offered too');
});

Deno.test('AC-ACG-010 results are 5 by default and never more than 8', () => {
  const many = findCatalog({ query: 'material request procurement stock payment', lang: 'en' }, PM, FIXTURE);
  assert(many.results.length <= 5, `default limit is 5, got ${many.results.length}`);
  const asked = findCatalog({ query: 'material request procurement stock payment', lang: 'en', limit: 99 }, PM, FIXTURE);
  assert(asked.results.length <= 8, `hard maximum is 8, got ${asked.results.length}`);
  assertEquals(findCatalog({ query: 'material request', lang: 'en', limit: 1 }, PM, FIXTURE).results.length, 1);
});

Deno.test('AC-ACG-011 a Bahasa query returns the Indonesian description when lang is id', () => {
  const reply = findCatalog({ query: 'permintaan material', lang: 'id' }, PM, FIXTURE);
  assert(reply.results.length > 0);
  const record = reply.results.find((r) => r.kind === 'record');
  assertEquals(record?.kind === 'record' && record.description, 'Permintaan material');
  const guide = reply.results.find((r) => r.kind === 'guide');
  assertEquals(guide?.kind === 'guide' && guide.language, 'id');
  assertEquals(guide?.kind === 'guide' && guide.title, 'Mengajukan permintaan material');
});

Deno.test('AC-ACG-012 hidden entries never appear, are never counted and never hinted at', () => {
  const stockOff = findCatalog({ query: 'stock items', lang: 'en' }, { role: 'Project Manager', switches: { stock: false } }, FIXTURE);
  assertEquals(stockOff.results.filter((r) => r.kind === 'record' && r.key.startsWith('stock')), []);
  assertEquals(stockOff.results.filter((r) => r.kind === 'action' && r.name === 'query_stock'), []);
  // A query that matches ONLY a hidden entry returns nothing at all.
  const hiddenOnly = findCatalog({ query: 'stock items', lang: 'en' }, { role: 'Project Manager', switches: { stock: false } }, FIXTURE);
  assertEquals(hiddenOnly.results, []);
  assertEquals(hiddenOnly.matched, 0);
  assert(typeof hiddenOnly.note === 'string' && hiddenOnly.note.length > 0, 'it says nothing matched');
  assertEquals(hiddenOnly.note?.includes('stock_items'), false, 'the reply never names the hidden key');

  // Role-hidden money entity: visible to Finance, absent for an Engineer.
  const engineer = findCatalog({ query: 'payments', lang: 'en' }, { role: 'Engineer', switches: {} }, FIXTURE);
  assertEquals(engineer.results, []);
  const finance = findCatalog({ query: 'payments', lang: 'en' }, { role: 'Finance', switches: {} }, FIXTURE);
  assertEquals(finance.results[0]?.kind === 'record' && finance.results[0].key, 'payments');
});

Deno.test('AC-ACG-010 an unmatched query returns an empty list and no invented suggestion', () => {
  const reply = findCatalog({ query: 'zzzz qqqq', lang: 'en' }, PM, FIXTURE);
  assertEquals(reply.results, []);
  assertEquals(reply.matched, 0);
  assertEquals(reply.note, 'Nothing in the catalog matched that query.');
});

Deno.test('AC-ACG-013 an action result carries its arguments, their allowed values and that it needs confirmation', () => {
  const reply = findCatalog({ query: 'save material request draft', lang: 'en', kind: 'action' }, PM, FIXTURE);
  const found = reply.results.find((r) => r.kind === 'action' && r.name === 'save_material_request_draft');
  assert(found && found.kind === 'action');
  assertEquals(found.requiresConfirmation, true);
  const project = found.args.find((a) => a.name === 'project');
  assertEquals(project?.type, 'uuid');
  assertEquals(project?.required, true);
  const priority = found.args.find((a) => a.name === 'priority');
  assertEquals(priority?.allowed, ['Low', 'High']);
  assertEquals(found.args.length, 2);
});

Deno.test('kind narrows the search, and nothing of another kind leaks in', () => {
  for (const kind of ['record', 'action', 'guide'] as const) {
    const reply = findCatalog({ query: 'material request', lang: 'en', kind }, PM, FIXTURE);
    assertEquals(reply.results.every((r) => r.kind === kind), true, `kind ${kind} returns only ${kind}s`);
  }
});

Deno.test('a query token of four characters or more matches document words it prefixes', () => {
  const reply = findCatalog({ query: 'mater', lang: 'en' }, PM, FIXTURE);
  assertEquals(reply.results[0]?.kind, 'record');
  assertEquals(reply.results[0]?.kind === 'record' && reply.results[0].key, 'material_requests');
  // Two-letter fragments are ignored rather than matching everything.
  assertEquals(findCatalog({ query: 'ma', lang: 'en' }, PM, FIXTURE).results, []);
});

Deno.test('AC-ACG-032 "how do I request materials" returns the request-materials page and its steps, in each language', () => {
  const en = findCatalog({ query: 'how do I request materials', lang: 'en', kind: 'guide' }, PM);
  assertEquals(en.results[0]?.kind === 'guide' && en.results[0].path, 'material-requests/request-materials.md', 'the page ranks first');
  const enSteps = en.results.find((r) => r.kind === 'guide' && r.section === 'Steps');
  assert(enSteps && enSteps.kind === 'guide');
  assertEquals(enSteps.path, 'material-requests/request-materials.md');
  assertEquals(enSteps.title, 'Request materials');
  assert(enSteps.excerpt.includes('New request'), enSteps.excerpt);

  const id = findCatalog({ query: 'bagaimana cara mengajukan permintaan material', lang: 'id', kind: 'guide' }, PM);
  assertEquals(id.results[0]?.kind === 'guide' && id.results[0].path, 'material-requests/request-materials.md');
  const idSteps = id.results.find((r) => r.kind === 'guide' && r.section === 'Langkah-langkah');
  assert(idSteps && idSteps.kind === 'guide');
  assertEquals(idSteps.language, 'id');
  assertEquals(idSteps.title, 'Mengajukan permintaan material');
  assert(idSteps.excerpt.includes('Permintaan baru'), idSteps.excerpt);
});

Deno.test('AC-ACG-034 a page with no Bahasa chunk returns the English page and says so', () => {
  const reply = findCatalog({ query: 'fiscal calendar', lang: 'id', kind: 'guide' }, PM, FIXTURE);
  const found = reply.results.find((r) => r.kind === 'guide' && r.path === 'office/fiscal-calendar.md');
  assert(found && found.kind === 'guide', 'the English page is returned');
  assertEquals(found.language, 'en');
  assertEquals(found.englishFallback, true);
  assert(typeof reply.note === 'string' && /English/.test(reply.note), `the reply says so, got ${reply.note}`);
});

Deno.test('AC-ACG-010 one result is at most 600 characters and the whole reply at most 3,600', () => {
  const big = findCatalog({ query: 'guide steps', lang: 'en', limit: 8, kind: 'guide' }, PM);
  assert(big.results.length > 0);
  for (const r of big.results) {
    const size = r.kind === 'guide' ? r.excerpt.length : JSON.stringify(r).length;
    assert(size <= MAX_RESULT_CHARS, `result over ${MAX_RESULT_CHARS} chars: ${size}`);
  }
  assert(JSON.stringify(big.results).length <= MAX_REPLY_CHARS + 32, `reply over the cap: ${JSON.stringify(big.results).length}`);
});

Deno.test('T2.6 find "committed spend" returns the term from the shipped catalog', () => {
  const reply = findCatalog({ query: 'committed spend', lang: 'en' }, PM);
  const term = reply.results.find((r) => r.kind === 'term');
  assert(term && term.kind === 'term', `expected a term result, got ${reply.results.map((r) => r.kind)}`);
  assertEquals(term.key, 'committed_spend');
  assert(term.text.startsWith('Committed spend'), term.text);
});

Deno.test('the shipped catalog and guide index are searchable together', () => {
  const reply = findCatalog({ query: 'work orders', lang: 'en' }, PM);
  const keys = reply.results.map((r) => (r.kind === 'record' ? r.key : r.kind === 'guide' ? r.path : r.kind));
  assert(keys.length > 0);
  assert(keys.some((k) => k === 'work_orders' || k.includes('work-orders')), `expected work orders, got ${keys.join(', ')}`);
  // The real index holds the whole guide: a page lookup by title works.
  const guide = findCatalog({ query: 'three way match', lang: 'en', kind: 'guide' }, PM);
  assert(guide.results.some((r) => r.kind === 'guide' && r.path === 'office/three-way-match.md'));
  // …and it is the guide index, not the fixture.
  assert(GUIDE.length > 0 && CATALOG.entities.length > 0);
});

const STOCK_GUIDE_SOURCE: FindSource = {
  ...FIXTURE,
  guide: [
    ...FIXTURE.guide,
    { id: 'stock/site-stock-and-transfers.md#overview:en', page: 'stock/site-stock-and-transfers.md', title: 'Site stock and transfers', section: 'Site stock and transfers', lang: 'en', roles: 'a warehouse keeper', text: 'Receive, transfer and issue warehouse stock.', planKey: 'stock' },
    { id: 'office/plan-vs-actual.md#overview:en', page: 'office/plan-vs-actual.md', title: 'Plan vs actual', section: 'Plan vs actual', lang: 'en', roles: 'Admin, Executive, Finance, Project Manager', text: 'Compare planned figures with actual spend.', readRoles: ['Admin', 'Executive', 'Finance', 'Project Manager'] },
  ],
};

Deno.test('guide chunks follow the plan switch: with stock off the stock guide is not found', () => {
  const on = findCatalog({ query: 'warehouse stock transfer', lang: 'en', kind: 'guide' }, { role: 'Admin', switches: { stock: true } }, STOCK_GUIDE_SOURCE);
  assert(on.results.some((r) => r.kind === 'guide' && r.path === 'stock/site-stock-and-transfers.md'), 'stock guide is found while stock is on');
  const off = findCatalog({ query: 'warehouse stock transfer', lang: 'en', kind: 'guide' }, { role: 'Admin', switches: { stock: false } }, STOCK_GUIDE_SOURCE);
  assert(!off.results.some((r) => r.kind === 'guide' && r.path.startsWith('stock/')), 'stock guide is hidden while stock is off');
  assertEquals(off.matched, 0, 'a hidden guide page is not counted');
});

Deno.test('guide chunks follow the role hint: a role outside it is not shown the page', () => {
  const q = { query: 'plan figures actual spend', lang: 'en' as const, kind: 'guide' as const };
  assert(findCatalog(q, { role: 'Finance', switches: null }, STOCK_GUIDE_SOURCE).results.some((r) => r.kind === 'guide' && r.path === 'office/plan-vs-actual.md'), 'a listed role sees the page');
  assertEquals(findCatalog(q, { role: 'Engineer', switches: null }, STOCK_GUIDE_SOURCE).results.length, 0);
});

Deno.test('the shipped guide index tags stock pages with the stock plan key', () => {
  const stock = GUIDE.filter((c) => c.page.startsWith('stock/'));
  assert(stock.length > 0 && stock.every((c) => c.planKey === 'stock'), 'every stock chunk carries planKey stock');
  const off = findCatalog({ query: 'warehouse transfer receive issue stock', lang: 'en', kind: 'guide' }, { role: 'Admin', switches: { stock: false } });
  assert(!off.results.some((r) => r.kind === 'guide' && r.path.startsWith('stock/')), 'shipped stock guide hidden with stock off');
});

Deno.test('the shipped guide answers how to add and find a project document, in both languages', () => {
  const ask = (query: string, lang: 'en' | 'id') => findCatalog({ query, lang, kind: 'guide' }, { role: 'Engineer', switches: null })
    .results.some((r) => r.kind === 'guide' && r.path === 'projects/project-documents.md');
  assert(ask('add document project register', 'en'), 'the English page is found');
  assert(ask('tambah dokumen proyek register', 'id'), 'the Indonesian page is found');
});
