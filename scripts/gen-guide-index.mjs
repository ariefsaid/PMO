#!/usr/bin/env node
/**
 * gen-guide-index — turn the shipped user-guide pages into the assistant's guide index
 * (FR-ACG-050/052, AC-ACG-031; planned in docs/plans/2026-11-28-assistant-catalog.md § S2 T2.1).
 *
 * The assistant answers "how do I…" from these chunks instead of carrying help text in its prompt
 * (NFR-ACG-001). One chunk per second-level section per language, plus the page's purpose paragraph;
 * each carries the page path, its title and its "Who can do this" role hint, so the answer can name
 * the page and stay inside what the asker's role may do (FR-ACG-053).
 *
 *   node scripts/gen-guide-index.mjs            # write supabase/functions/agent-chat/catalog/guide.generated.ts
 *   node scripts/gen-guide-index.mjs --check    # exit 1 when the committed file differs from the pages
 *
 * `--check` runs in `check:guards` (pmo-portal/package.json), so a page edit without a regenerated
 * index fails the build gate rather than shipping stale help (FR-ACG-052).
 *
 * Determinism (NFR-ACG-007): pages are sorted by path and sections stay in document order, so the
 * output is byte-identical for identical input. Public repo (NFR-ACG-008): it copies the shipped
 * pages verbatim and nothing else.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
export const DEFAULT_GUIDES = path.join(REPO, 'docs', 'user-guide');
export const DEFAULT_OUT = path.join(REPO, 'supabase', 'functions', 'agent-chat', 'catalog', 'guide.generated.ts');

/** One chunk's body is capped so one `find` result stays inside its character budget (NFR-ACG-002). */
export const MAX_CHUNK_CHARS = 1500;

const BAHASA_HEADING = /^##\s+Bahasa Indonesia\s*$/;
const H1 = /^#\s+(.+)$/;
const H2 = /^##\s+(.+)$/;
const ROLES_LINE = /^\*\*(?:Who can do this|Siapa yang bisa melakukannya):\*\*\s*(.*)$/i;
const RULE = /^-{3,}\s*$/;

/**
 * Which plan switch gates a page's chunks. A page's folder decides it; a page in a mixed folder can
 * be named on its own. A page with no entry is core (never gated). Keys are the plan keys the
 * assistant already uses for entities (`featureSwitches.ts`), so a guide chunk and the records it
 * describes are hidden together. No `equipment` switch exists, so equipment pages are core.
 */
export const FOLDER_PLAN_KEYS = { stock: 'stock' };
export const PAGE_PLAN_KEYS = { 'office/three-way-match.md': 'procurement_full' };

/**
 * Who may be shown a page when its subject is read-restricted (the same coarse hint as an entity's
 * `readRoles`: a preflight filter, never the authority). A page absent here is for every role.
 */
export const PAGE_READ_ROLES = {
  'office/plan-vs-actual.md': ['Admin', 'Executive', 'Finance', 'Project Manager'],
  'office/unit-rate-catalogue.md': ['Admin', 'Executive', 'Finance', 'Project Manager'],
};

export function planKeyFor(page) {
  return PAGE_PLAN_KEYS[page] ?? FOLDER_PLAN_KEYS[page.split('/')[0]];
}

/** Lowercase ASCII slug: 'What the result looks like' → 'what-the-result-looks-like'. */
export function slugify(text) {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'overview';
}

/** Term keys are snake_case like every other catalog key: 'Work order' → 'work_order'. */
export function termKey(text) {
  return slugify(text).replace(/-/g, '_');
}

const trimText = (lines) => lines.join('\n').trim().replace(/\n{3,}/g, '\n\n').slice(0, MAX_CHUNK_CHARS);

/**
 * Split one half (English or Bahasa) of a page into `{ title, roles, sections }`.
 * The first `# ` line is the half's title; a `## ` line starts a section; anything before the first
 * section is the page's purpose paragraph, kept as a section of its own (slug `overview`).
 * The role line is often wrapped over two source lines, so it absorbs the continuation lines up to
 * the next blank line or heading.
 */
function splitHalf(lines) {
  let title = '';
  let roles = '';
  const sections = [];
  let current = { heading: '', slug: 'overview', lines: [] };
  const flush = () => {
    const text = trimText(current.lines);
    if (text) sections.push({ heading: current.heading, slug: current.slug, text });
    current = { heading: '', slug: '', lines: [] };
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\s+$/, '');
    if (RULE.test(line)) continue;
    const h1 = H1.exec(line);
    if (h1) {
      if (!title) title = h1[1].trim();
      continue;
    }
    const h2 = H2.exec(line);
    if (h2) {
      flush();
      current = { heading: h2[1].trim(), slug: slugify(h2[1]), lines: [] };
      continue;
    }
    const roleLine = ROLES_LINE.exec(line);
    if (roleLine) {
      const parts = [roleLine[1].trim()];
      while (i + 1 < lines.length) {
        const nextLine = lines[i + 1].trim();
        if (!nextLine || nextLine.startsWith('#') || nextLine.startsWith('**')) break;
        parts.push(nextLine);
        i++;
      }
      if (!roles) roles = parts.join(' ').trim();
      continue;
    }
    current.lines.push(line);
  }
  flush();
  return { title, roles, sections };
}

/** Office pages name the role as a `## Who can do this` section rather than a bold line. */
const ROLES_HEADING = /^(who can do this|siapa yang (bisa|dapat) melakukannya?)$/i;

/**
 * Pull the role hint out of a `## Who can do this` / `## Siapa yang dapat melakukannya` section:
 * the section's bullets are the hint, and the section itself is not a guide chunk.
 */
function splitRolesSection(half) {
  const at = half.sections.findIndex((s) => ROLES_HEADING.test(s.heading));
  if (at === -1) return half;
  const section = half.sections[at];
  return {
    ...half,
    roles: half.roles || section.text,
    sections: half.sections.filter((_, i) => i !== at),
  };
}

/**
 * One page → its chunks in the languages it has. The Bahasa half pairs with the English half by
 * position, so a section keeps ONE slug across languages: a lookup of `<page>#<slug>` finds both.
 */
export function parsePage(markdown, page) {
  const lines = markdown.split('\n');
  const splitAt = lines.findIndex((l) => BAHASA_HEADING.test(l.trim()));
  const enHalf = splitAt === -1 ? lines : lines.slice(0, splitAt);
  const idHalf = splitAt === -1 ? [] : lines.slice(splitAt + 1);
  const en = splitRolesSection(splitHalf(enHalf));
  const title = en.title || path.basename(page, '.md');
  const roles = en.roles;
  const chunks = [];
  const planKey = planKeyFor(page);
  const readRoles = PAGE_READ_ROLES[page];
  const tag = (chunk) => ({ ...chunk, ...(planKey ? { planKey } : {}), ...(readRoles ? { readRoles } : {}) });

  en.sections.forEach((section) => {
    chunks.push(tag({ id: `${page}#${section.slug}:en`, page, title, section: section.heading || title, lang: 'en', roles, text: section.text }));
  });

  const id = idHalf.length ? splitRolesSection(splitHalf(idHalf)) : { title: '', roles: '', sections: [] };
  // Sections pair by POSITION among the titled sections (the untitled purpose paragraph is the
  // `overview` chunk in both languages), so a paired section keeps ONE slug across languages.
  const enSections = en.sections.filter((s) => s.slug !== 'overview');
  let next = 0;
  id.sections.forEach((section) => {
    const slug = section.slug === 'overview' ? 'overview' : (enSections[next++]?.slug ?? section.slug);
    chunks.push(tag({
      id: `${page}#${slug}:id`,
      page,
      title: id.title || title,
      section: section.heading || id.title || title,
      lang: 'id',
      roles,
      text: section.text,
    }));
  });

  return { page, title, roles, chunks };
}

/**
 * The README's "Words this guide uses" bullets become terms (FR-ACG-051). Each bullet is
 * `- **Word** — the definition`; the term keeps the word as its key and the definition as its text,
 * in the language the README itself is written in.
 */
export function parseReadmeTerms(readme) {
  const lines = readme.split('\n');
  const start = lines.findIndex((l) => /^##\s+Words this guide uses\s*$/i.test(l.trim()));
  if (start === -1) return [];
  const terms = [];
  for (const raw of lines.slice(start + 1)) {
    const line = raw.trim();
    if (/^##\s/.test(line)) break;
    const m = /^[-*]\s+\*\*(.+?)\*\*\s*[—–-]\s*(.+)$/.exec(line);
    if (!m) continue;
    terms.push({ key: termKey(m[1]), lang: 'en', text: `${m[1].trim()} — ${m[2].trim()}` });
  }
  return terms;
}

/** Walk `docs/user-guide/** / *.md` (README excluded) into `{ page → markdown }`, README separately. */
export function readGuideDir(dir) {
  const pages = {};
  let readme = '';
  const walk = (abs) => {
    for (const entry of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(abs, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.name.endsWith('.md')) continue;
      const rel = path.relative(dir, full).split(path.sep).join('/');
      if (rel === 'README.md') {
        readme = fs.readFileSync(full, 'utf8');
        continue;
      }
      pages[rel] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(dir);
  return { pages, readme };
}

/** Pages → the full index. Sorted by path so walk order cannot change the output. */
export function buildGuide(pages, readme = '') {
  const chunks = [];
  for (const page of Object.keys(pages).sort()) chunks.push(...parsePage(pages[page], page).chunks);
  return { chunks, terms: readme ? parseReadmeTerms(readme) : [] };
}

const quote = (s) => JSON.stringify(s);

/** Emit the generated module. Types only — the module must add no runtime import (no cycles). */
export function renderGuideModule({ chunks, terms }) {
  const chunkLines = chunks.map(
    (c) => `  { id: ${quote(c.id)}, page: ${quote(c.page)}, title: ${quote(c.title)}, section: ${quote(c.section)}, lang: ${quote(c.lang)}, roles: ${quote(c.roles)}, text: ${quote(c.text)}${c.planKey ? `, planKey: ${quote(c.planKey)}` : ''}${c.readRoles ? `, readRoles: ${JSON.stringify(c.readRoles)}` : ''} },`,
  );
  const termLines = terms.map((t) => `  { key: ${quote(t.key)}, lang: ${quote(t.lang)}, text: ${quote(t.text)} },`);
  return `// GENERATED by scripts/gen-guide-index.mjs — do not edit by hand.
// Regenerate: node scripts/gen-guide-index.mjs
// Source: docs/user-guide/**/*.md (README excluded; its "Words this guide uses" become terms)
// Import types only: this module is a dependency-free leaf for the assistant's catalog.
import type { GuideChunk, Lang } from './types.ts';

export const GUIDE: readonly GuideChunk[] = [
${chunkLines.join('\n')}
] as const;

export const GUIDE_TERMS: readonly { key: string; lang: Lang; text: string }[] = [
${termLines.join('\n')}
] as const;
`;
}

/** First differing line, for a readable `--check` failure. */
function firstDifference(committed, fresh) {
  const a = committed.split('\n');
  const b = fresh.split('\n');
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) {
      return `line ${i + 1}:\n  committed: ${JSON.stringify(a[i] ?? '<end of file>')}\n  pages say: ${JSON.stringify(b[i] ?? '<end of file>')}`;
    }
  }
  return '';
}

export function main(argv = process.argv.slice(2)) {
  const argOf = (flag, fallback) => {
    const i = argv.indexOf(flag);
    return i !== -1 && argv[i + 1] ? argv[i + 1] : fallback;
  };
  const check = argv.includes('--check');
  const guides = argOf('--guides', DEFAULT_GUIDES);
  const out = argOf('--out', DEFAULT_OUT);
  if (!fs.existsSync(guides)) {
    console.error(`gen-guide-index: no guide directory at ${guides}`);
    return 1;
  }
  const { pages, readme } = readGuideDir(guides);
  const guide = buildGuide(pages, readme);
  const rendered = renderGuideModule(guide);
  const where = path.relative(REPO, guides) || guides;

  if (check) {
    const committed = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
    if (committed !== rendered) {
      console.error(
        `gen-guide-index: ${path.relative(REPO, out)} is out of date — the guide pages say otherwise.\n` +
          `Run: node scripts/gen-guide-index.mjs\n${firstDifference(committed, rendered)}`,
      );
      return 1;
    }
    console.log(`gen-guide-index: current (${guide.chunks.length} chunks, ${guide.terms.length} terms from ${Object.keys(pages).length} pages in ${where})`);
    return 0;
  }

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, rendered);
  console.log(`gen-guide-index: wrote ${guide.chunks.length} chunks and ${guide.terms.length} terms to ${path.relative(REPO, out)}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
