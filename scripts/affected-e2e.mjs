#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// Repo root from THIS file, not the caller's cwd: the selection, the git diff and the artifacts path
// are all repo-relative, and pmo-portal/package.json's `e2e` script calls in from the app directory.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(root, 'pmo-portal');
const require = createRequire(path.join(app, 'package.json'));
const ts = require('typescript');

function source(file) {
  return ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}
function walk(node, visit) { visit(node); ts.forEachChild(node, child => walk(child, visit)); }
function resolveImport(from, spec) {
  const base = spec.startsWith('@/') ? path.join(app, spec.slice(2)) : path.resolve(path.dirname(from), spec);
  if (!spec.startsWith('.') && !spec.startsWith('@/')) return null;
  for (const candidate of [base, ...['.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts'].map(ext => base + ext)]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}
// ponytail: parse each file once per process; every route's closure re-walks the shared shell, so without this select() parses the app once per route.
const importsCache = new Map();
function imports(file) {
  if (importsCache.has(file)) return importsCache.get(file);
  const refs = [];
  walk(source(file), n => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) refs.push(n.moduleSpecifier.text);
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) refs.push(n.arguments[0].text);
  });
  const resolved = [...new Set(refs.map(ref => resolveImport(file, ref)).filter(Boolean))];
  importsCache.set(file, resolved);
  return resolved;
}
function appRoutes() {
  // #3617 moved the route table out of App.tsx into appRoutes.tsx; App.tsx stays the shell that mounts it.
  const shell = path.join(app, 'App.tsx'), publicPages = path.join(app, 'publicPages.ts');
  const file = path.join(app, 'appRoutes.tsx'), ast = source(file), moduleByName = new Map();
  // #3392 moved the lazy route pages into routePreload.ts; read their names there too, and keep that
  // file out of `shared`, or every route would depend on every page.
  const preload = path.join(app, 'routePreload.ts');
  for (const [from, tree] of [[file, ast], ...(fs.existsSync(preload) ? [[preload, source(preload)]] : [])]) walk(tree, n => {
    if (ts.isImportDeclaration(n) && n.importClause?.name && ts.isStringLiteral(n.moduleSpecifier)) {
      const resolved = resolveImport(from, n.moduleSpecifier.text); if (resolved) moduleByName.set(n.importClause.name.text, resolved);
    }
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) {
      const text = n.initializer?.getText(tree) ?? '';
      const match = text.match(/import\(['"]([^'"]+)['"]\)/);
      if (match) { const resolved = resolveImport(from, match[1]); if (resolved) moduleByName.set(n.name.text, resolved); }
    }
  });
  let config;
  walk(ast, n => { if (ts.isVariableDeclaration(n) && n.name.getText(ast) === 'appRouteConfig') config = n.initializer; });
  const routes = [];
  if (config && ts.isArrayLiteralExpression(config)) for (const entry of config.elements) {
    if (!ts.isObjectLiteralExpression(entry)) continue;
    const props = new Map(entry.properties.filter(ts.isPropertyAssignment).map(p => [p.name.getText(ast).replaceAll("'", ''), p.initializer]));
    const routePath = props.get('path'); if (!routePath || !ts.isStringLiteral(routePath)) continue;
    const roots = new Set();
    const elem = props.get('element'); if (elem) walk(elem, n => { if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) { const tag = n.tagName.getText(ast).split('.')[0]; if (moduleByName.has(tag)) roots.add(moduleByName.get(tag)); } });
    routes.push({ path: routePath.text, roots: [...roots] });
  }
  const outside = new Set([preload, file, shell, publicPages]);
  return { file, shell, routes, shared: [...new Set([...imports(file), ...imports(shell)])].filter(p => !p.includes(`${path.sep}pages${path.sep}`) && !outside.has(p)) };
}
function closure(start) {
  const seen = new Set(), todo = [...start];
  while (todo.length) { const f = todo.pop(); if (seen.has(f)) continue; seen.add(f); todo.push(...imports(f)); }
  return seen;
}
function routeMatches(pattern, value) {
  const p = pattern.split('/').filter(Boolean), v = value.split('/').filter(Boolean);
  const common = Math.min(p.length, v.length);
  return common > 0 && p.slice(0, common).every((part, i) => part.startsWith(':') || part === '*' || v[i].startsWith(':') || part === v[i]);
}
function specs() {
  return fs.readdirSync(path.join(app, 'e2e'), { recursive: true })
    .filter(name => name.endsWith('.spec.ts') && !/AC-CON-(003|012)-|AC-VISUAL-CHECKBOX-001-/.test(name))
    .map(name => path.join(app, 'e2e', name));
}
function specFiles(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const ref of imports(file)) {
    if (ref.startsWith(path.join(app, 'e2e') + path.sep)) specFiles(ref, seen);
  }
  return seen;
}
function literalText(node, constants = new Map()) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map(span => span.literal.text).join('');
  if (ts.isParenthesizedExpression(node)) return literalText(node.expression, constants);
  if (ts.isIdentifier(node)) return constants.has(node.text) ? constants.get(node.text) : '';
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return literalText(node.left, constants) + literalText(node.right, constants);
  return '';
}
function specRoutes(file, routes) {
  const visited = [], files = specFiles(file);
  for (const sourceFile of files) {
    const ast = source(sourceFile);
    const constants = new Map();
    walk(ast, n => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
        const value = literalText(n.initializer, constants);
        if (value) constants.set(n.name.text, value);
      }
    });
    walk(ast, n => {
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
        const method = n.expression.name.text;
        if (method === 'goto' && n.arguments[0]) {
          const raw = literalText(n.arguments[0], constants);
          try { if (raw) visited.push(new URL(raw.replace(/\$\{[^}]*\}/g, 'fixture'), 'http://local').pathname); } catch { /* Ignore malformed navigation values. */ }
        }
      }
      // Layout route entries are meaningful only at the registration site; arbitrary `path`
      // properties in a spec (API fixtures, data, etc.) are not browser navigation.
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'registerLayoutSweep' && n.arguments[0] && ts.isObjectLiteralExpression(n.arguments[0])) {
        const route = n.arguments[0].properties.find(p => ts.isPropertyAssignment(p) && p.name.getText(ast) === 'path');
        if (route && ts.isPropertyAssignment(route)) {
          const raw = literalText(route.initializer, constants);
          if (raw.startsWith('/')) visited.push(raw);
        }
      }
    });
    // A click only establishes navigation when its test also asserts the resulting URL.
    // Merely querying a rail link (which is rendered on most pages) has no routing weight.
    walk(ast, n => {
      if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression) || !['test', 'it'].includes(n.expression.text)) return;
      const callback = n.arguments.find(arg => ts.isArrowFunction(arg) || ts.isFunctionExpression(arg));
      if (!callback || !callback.body.getText(ast).includes('.click(')) return;
      const calls = [];
      walk(callback.body, child => {
        if (ts.isCallExpression(child) && ts.isPropertyAccessExpression(child.expression) && child.expression.name.text === 'toHaveURL' && child.arguments[0]) calls.push(child.arguments[0]);
      });
      for (const assertion of calls) {
        let urlPattern = '';
        if (ts.isRegularExpressionLiteral(assertion)) urlPattern = assertion.text.slice(1, assertion.text.lastIndexOf('/'));
        else urlPattern = literalText(assertion, constants);
        if (!urlPattern) continue;
        for (const route of routes) {
          const segments = route.path.split('/').filter(Boolean).filter(segment => !segment.startsWith(':'));
          if (segments.length && segments.every(segment => urlPattern.includes(segment))) visited.push(route.path);
        }
      }
    });
  }
  return [...new Set(visited)];
}
// --- Locale-key precision (#1850) -------------------------------------------------------------
// A locale edit used to select EVERY route, so one finance string selected ~137 of 192 specs. Narrow it
// to the screens whose source mentions a changed key; fall back to "every route" whenever the keys
// cannot be determined, because over-selecting only costs CI minutes while under-selecting hides a break.
const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;
function flattenKeys(value, prefix = '', out = new Map()) {
  if (value && typeof value === 'object' && !Array.isArray(value)) for (const [k, v] of Object.entries(value)) flattenKeys(v, prefix ? `${prefix}.${k}` : k, out);
  else out.set(prefix, JSON.stringify(value));
  return out;
}
// Keys added, removed or changed between two locale JSON texts; null when either side cannot be parsed
// (added/deleted file, malformed JSON) so the caller falls back to the broad selection.
export function changedLocaleKeys(oldText, newText) {
  if (oldText == null || newText == null) return null;
  let before, after;
  try { before = flattenKeys(JSON.parse(oldText)); after = flattenKeys(JSON.parse(newText)); } catch { return null; }
  const keys = new Set();
  for (const [k, v] of after) if (before.get(k) !== v) keys.add(k);
  for (const k of before.keys()) if (!after.has(k)) keys.add(k);
  return keys;
}
// Source files that render `key`. The key is matched as a literal (`t('a.b')`, `t('ns:a.b')`, a
// `labelKey: 'a.b'` table), via a dynamic template whose static prefix covers it (`t(`a.${x}`)`), and
// by its bare leaf in a file that sets `keyPrefix`. Plural suffixes are folded onto the base key.
// Returns null when NO file matches — a key nothing references literally is dynamic or unknown.
export function localeKeyUsers(key, sources) {
  const base = key.replace(PLURAL_SUFFIX, '');
  const parts = base.split('.'), leaf = parts[parts.length - 1];
  const prefixes = parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('.') + '.');
  const quote = s => new RegExp(`['"\`:]${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`);
  const literal = quote(base), leafLiteral = quote(leaf);
  const users = new Set();
  for (const [file, text] of sources) {
    if (literal.test(text) || prefixes.some(p => text.includes(`${p}\${`)) || (text.includes('keyPrefix') && leafLiteral.test(text))) users.add(file);
  }
  return users.size ? users : null;
}
let sourceCache, localeBase = 'origin/dev';
function appSources() {
  if (sourceCache) return sourceCache;
  sourceCache = new Map();
  const add = dir => { if (fs.existsSync(dir)) for (const name of fs.readdirSync(dir, { recursive: true })) {
    if (!/\.(tsx?|jsx?)$/.test(name) || /\.test\.|\.spec\./.test(name) || name.split(path.sep).includes('node_modules')) continue;
    const abs = path.join(dir, name); sourceCache.set(abs, fs.readFileSync(abs, 'utf8'));
  } };
  for (const dir of ['pages', 'src', 'components', 'hooks']) add(path.join(app, dir));
  for (const file of ['App.tsx', 'appRoutes.tsx']) sourceCache.set(path.join(app, file), fs.readFileSync(path.join(app, file), 'utf8'));
  return sourceCache;
}
// Real-git resolver: old text from the merge-base with `base`, new text from the working tree.
function gitLocaleSources(file, base) {
  const mb = spawnSync('git', ['merge-base', base, 'HEAD'], { cwd: root, encoding: 'utf8' });
  const old = mb.status === 0 ? spawnSync('git', ['show', `${mb.stdout.trim()}:${file}`], { cwd: root, encoding: 'utf8' }) : null;
  if (!old || old.status !== 0) return null;
  try { return { oldText: old.stdout, newText: fs.readFileSync(path.resolve(root, file), 'utf8') }; } catch { return null; }
}
// -> Set of source files to treat as changed, or null for "cannot narrow".
export function localeSourceFiles(file, { readSides = f => gitLocaleSources(f, localeBase), sources = appSources } = {}) {
  const sides = readSides(file); if (!sides) return null;
  const keys = changedLocaleKeys(sides.oldText, sides.newText); if (!keys) return null;
  const files = new Set(), all = sources();
  for (const key of keys) {
    const users = localeKeyUsers(key, all); if (!users) return null;
    users.forEach(u => files.add(u));
  }
  return files;
}
export function select(changed, routeData, allSpecs, localeFiles = localeSourceFiles) {
  const routes = routeData.routes;
  const routeDeps = routes.map(route => ({ ...route, deps: closure([...route.roots, ...routeData.shared]) }));
  const routeHits = new Set();
  for (const file of changed) {
    const abs = path.resolve(root, file);
    if (/\/public\/locales\//.test(abs)) {
      const users = localeFiles(file);
      if (!users) routeDeps.forEach((_, i) => routeHits.add(i));
      else routeDeps.forEach((route, i) => { for (const u of users) if (route.deps.has(u)) { routeHits.add(i); break; } });
      continue;
    }
    // The app shell itself (App.tsx) mounts every route.
    if ((routeData.file && abs === routeData.file) || (routeData.shell && abs === routeData.shell)) { routeDeps.forEach((_, i) => routeHits.add(i)); continue; }
    routeDeps.forEach((route, i) => { if (route.deps.has(abs)) routeHits.add(i); });
  }
  const paths = [...routeHits].map(i => routeDeps[i].path);
  return allSpecs.filter(file => {
    const visited = specRoutes(file, routes);
    return paths.some(changedPath => visited.some(visit => routeMatches(changedPath, visit)));
  }).sort();
}
// Serial-lane membership is the playwright config's decision, not this script's: read the serial
// project's testMatch out of pmo-portal/playwright.config.ts so the phase splitter cannot drift
// from the config (a second hard-coded `e2e/serial/**` rule here WOULD drift — that is the class of
// bug this avoids).
export function serialTestMatch(file = path.join(app, 'playwright.config.ts')) {
  const ast = source(file);
  let match;
  walk(ast, n => {
    if (match || !ts.isObjectLiteralExpression(n)) return;
    const props = new Map(n.properties.filter(ts.isPropertyAssignment).map(p => [p.name.getText(ast).replaceAll("'", ''), p.initializer]));
    const name = props.get('name');
    if (!name || literalText(name) !== 'serial') return;
    // Drop the `g` flag: `.test()` on a global regex is stateful and would skip every other file.
    const toRegex = node => {
      if (!ts.isRegularExpressionLiteral(node)) return null;
      const end = node.text.lastIndexOf('/');
      return new RegExp(node.text.slice(1, end), node.text.slice(end + 1).replaceAll('g', ''));
    };
    const testMatch = props.get('testMatch');
    if (!testMatch) return;
    if (ts.isArrayLiteralExpression(testMatch)) {
      const regexes = testMatch.elements.map(toRegex);
      if (regexes.every(Boolean)) match = regexes;
    } else if (ts.isRegularExpressionLiteral(testMatch)) match = toRegex(testMatch);
  });
  if (!match) throw new Error('affected-e2e: cannot read the serial project testMatch (a RegExp or all-RegExp array) from pmo-portal/playwright.config.ts — extend serialTestMatch() rather than guessing membership.');
  return match;
}
// Playwright applies testMatch to the spec's path; this config's entries are written for the
// `e2e/…` form, so test the app-relative path and the absolute path and accept either. Over-matching
// only costs a spec a workers=1 run; under-matching would let an org-global serial spec back into
// the parallel phase — which IS the bug being fixed here.
export function isSerialSpec(file, match) {
  const candidates = [file, path.resolve(app, file)];
  const regexes = Array.isArray(match) ? match : [match];
  return regexes.some(regex => candidates.some(candidate => regex.test(candidate)));
}
// Playwright CLEARS its outputDir at the start of EVERY invocation. Two phases sharing one dir
// therefore delete each other's diagnostics: the serial phase used to wipe the chromium phase's
// traces, videos and error-context, so a chromium red was no longer root-causable after the run
// (#1870). The root is read from playwright.config.ts rather than copied — the config owns it (it
// lives outside the worktree so the edge-runtime file watcher does not restart mid-run).
export function resultsRoot(file = path.join(app, 'playwright.config.ts')) {
  const ast = source(file);
  let initializer = '';
  walk(ast, n => {
    if (initializer || !ts.isPropertyAssignment(n)) return;
    if (n.name.getText(ast).replaceAll("'", '').replaceAll('"', '') !== 'outputDir') return;
    initializer = n.initializer.getText(ast);
  });
  const match = initializer.match(/path\.join\(\s*os\.tmpdir\(\)\s*,\s*'([^']+)'\s*\)/);
  if (!match) throw new Error("affected-e2e: cannot read outputDir from pmo-portal/playwright.config.ts (expected `path.join(os.tmpdir(), '<name>')`) — extend resultsRoot() rather than hard-coding the artifacts path.");
  return path.join(os.tmpdir(), match[1]);
}
// Split the selection the way playwright.config.ts does and run the two projects as separate
// phases: serial specs share org-global state (AC-CODE-002 temporarily sets an org-wide {CLIENT}
// number pattern while AC-CQ-020 creates a project), which is why the config runs serial at
// workers=1 — a single `--project=chromium --project=serial` invocation forces 2 workers on both
// and lets serial specs overlap. Chromium first at 2 workers, then serial at 1 (via E2E_WORKERS, so
// e2e-local.sh does not stack a second --workers flag). A phase with no files is skipped; phase 2
// runs even when phase 1 failed, and the exit stays non-zero.
export function planPhases(files, match = serialTestMatch()) {
  const phases = [
    { project: 'chromium', workers: '2', files: files.filter(file => !isSerialSpec(file, match)) },
    { project: 'serial', workers: '1', files: files.filter(file => isSerialSpec(file, match)) },
  ];
  // Only a multi-phase run needs the split: with one phase (or a single ad-hoc invocation) the
  // config default is correct and CI's `pmo-portal-test-results/` upload keeps finding artifacts.
  const running = phases.filter(phase => phase.files.length);
  if (running.length > 1) for (const phase of running) phase.outputDir = path.join(resultsRoot(), phase.project);
  return phases;
}
function outputFlag(phase) {
  return phase.outputDir ? ` --output=${phase.outputDir}` : '';
}
export function describePhase(phase) {
  return `E2E_WORKERS=${phase.workers} scripts/e2e-local.sh --project=${phase.project}${outputFlag(phase)} ${phase.files.join(' ')}`;
}
export function printPhases(phases) {
  for (const phase of phases) {
    console.log(phase.files.length
      ? `\nRun command (${phase.project}, --workers=${phase.workers}): ${describePhase(phase)}`
      : `\nRun command (${phase.project}, --workers=${phase.workers}): (no selected specs — phase skipped)`);
  }
  const running = phases.filter(phase => phase.files.length);
  if (!running.length) return;
  // Both paths up front: a failure in either phase must be root-caused from its own trace, and by
  // the time the operator reads the log the two dirs are the only place that evidence lives.
  console.log('\nFailure artifacts (trace, video, error-context) per phase:');
  for (const phase of running) console.log(`  ${phase.project}: ${phase.outputDir ?? resultsRoot()}${phase.outputDir ? '' : ' (config default)'}`);
}
export function runPhases(phases, spawnE2E = spawnSync) {
  let failed = false;
  for (const phase of phases) {
    if (!phase.files.length) continue;
    const args = ['--project=' + phase.project, ...(phase.outputDir ? ['--output=' + phase.outputDir] : []), ...phase.files];
    const result = spawnE2E(path.join(root, 'scripts/e2e-local.sh'), args, {
      cwd: root, stdio: 'inherit', env: { ...process.env, E2E_WORKERS: phase.workers },
    });
    if ((result.status ?? 1) !== 0) failed = true;
  }
  return failed ? 1 : 0;
}
// ponytail: a local --run holds the shared DB lock for the whole run (~140 specs = 60-90 min, blocking
// every worker); past this many specs CI owns the run. Raise it only if the Mac's lock queue allows.
export const MAX_LOCAL_SPECS = 40;
export function runCapped(phases, allowBroad = false, spawnE2E = spawnSync) {
  const count = phases.reduce((n, phase) => n + phase.files.length, 0);
  if (count > MAX_LOCAL_SPECS && !allowBroad) {
    console.error(`\naffected-e2e: refusing --run, ${count} specs selected (local cap ${MAX_LOCAL_SPECS}); it would hold the shared DB lock for an hour or more.\n` +
      'Run only the specs that visit the changed screens: scripts/e2e-local.sh <fragment>.\n' +
      'Or let CI run the broad set: scripts/ci-e2e.sh <branch>, or the release PR.\n' +
      'Override: --allow-broad.');
    return 1;
  }
  return runPhases(phases, spawnE2E);
}
// Every changed file under pmo-portal/ is a journey input except the e2e specs themselves (#2388).
export function isAffectedInput(file) {
  return file.startsWith('pmo-portal/') && !file.startsWith('pmo-portal/e2e/');
}
export function selectFor(changed) { return select(changed, appRoutes(), specs()); }
function selfTest() {
  const allSpecs = specs(), routeData = appRoutes();
  const companies = select(['pmo-portal/pages/Companies.tsx'], routeData, allSpecs).map(f => path.relative(app, f));
  const expected = [
    'e2e/AC-IMP-011-bulk-import-journey.spec.ts', 'e2e/AC-CO-001-companies-crud.spec.ts',
    'e2e/AC-LRC-006-companies-return.spec.ts', 'e2e/layout/companies.layout.spec.ts',
    'e2e/AC-A11Y-MODAL-001-focus-containment.spec.ts', 'e2e/serial/AC-LRC-013-locale-phone-return.spec.ts',
    'e2e/serial/AC-CODE-002-project-number-proposal.spec.ts',
  ];
  if (expected.some(file => !companies.includes(file))) throw new Error(`affected-e2e Companies recall self-test failed: missing ${expected.filter(file => !companies.includes(file)).join(', ')}`);
  if (companies.length > 15) throw new Error(`affected-e2e Companies precision self-test failed: selected ${companies.length} specs (maximum 15)`);

  // #2388: one case per folder the filter used to drop; each must now select journeys.
  for (const file of ['pmo-portal/src/lib/billingKind.ts', 'pmo-portal/src/lib/db/companies.ts', 'pmo-portal/src/auth/policy.ts', 'pmo-portal/components/ProcurementBoard.tsx', 'pmo-portal/App.tsx']) {
    if (!isAffectedInput(file) || !select([file], routeData, allSpecs).length) throw new Error(`affected-e2e #2388 admit self-test failed: ${file} selects no journeys`);
  }
  if (isAffectedInput('pmo-portal/e2e/x.spec.ts')) throw new Error('affected-e2e #2388 self-test failed: e2e/ must stay out');

  const shell = select(['pmo-portal/src/components/shell/index.ts'], routeData, allSpecs);
  if (shell.length <= 100) throw new Error(`affected-e2e shared-shell self-test failed: selected ${shell.length} specs (expected more than 100)`);

  // This fixture's route is reachable only through an imported helper function.
  const fixtureDir = path.join(app, 'e2e', `affected-e2e-fixture-${process.pid}`);
  const helper = path.join(fixtureDir, 'navigation.ts'), fixture = path.join(fixtureDir, 'helper-only.spec.ts'), page = path.join(fixtureDir, 'Projects.tsx');
  let helperSelection;
  try {
    fs.mkdirSync(fixtureDir, { recursive: true });
    fs.writeFileSync(helper, "export async function openProjects(page) { await page.goto('/projects'); }\n");
    fs.writeFileSync(fixture, "import { openProjects } from './navigation';\nvoid openProjects;\n");
    fs.writeFileSync(page, 'export default function Projects() { return null; }\n');
    helperSelection = select([path.relative(root, page)], { routes: [{ path: '/projects', roots: [page] }], shared: [] }, [fixture]).map(f => path.relative(app, f));
    if (helperSelection.length !== 1 || helperSelection[0] !== 'e2e/affected-e2e-fixture-' + process.pid + '/helper-only.spec.ts') throw new Error('affected-e2e helper-route self-test failed');
  } finally { fs.rmSync(fixtureDir, { recursive: true, force: true }); }

  // --run must split the selection into two project phases (assertions only — no playwright run;
  // the spawn contract is covered by scripts/affected-e2e.test.mjs): chromium at 2 workers first,
  // then serial at 1. Membership comes from the real playwright.config.ts serial testMatch, so this
  // also pins the config-derived splitter rather than a copy of its rule.
  const split = planPhases(['e2e/AC-CO-001-companies-crud.spec.ts', 'e2e/serial/AC-CODE-002-project-number-proposal.spec.ts']);
  const shape = split.map(phase => `${phase.project}@${phase.workers}:${phase.files.join('|')}`).join(' ');
  if (shape !== 'chromium@2:e2e/AC-CO-001-companies-crud.spec.ts serial@1:e2e/serial/AC-CODE-002-project-number-proposal.spec.ts')
    throw new Error(`affected-e2e phase-split self-test failed: expected chromium@2 then serial@1 with the selection partitioned by project, got ${shape}`);
  const serialOnly = planPhases(['e2e/serial/AC-CODE-002-project-number-proposal.spec.ts']);
  if (serialOnly[0].files.length !== 0 || serialOnly[1].project !== 'serial' || serialOnly[1].workers !== '1')
    throw new Error('affected-e2e phase-split self-test failed: a serial-only selection must leave the chromium phase empty and keep serial at 1 worker');
  // #1870: Playwright clears outputDir per invocation, so a two-phase run must not share one dir.
  const phaseOutputs = split.map(phase => phase.outputDir);
  if (phaseOutputs.some(dir => !dir) || new Set(phaseOutputs).size !== 2)
    throw new Error(`affected-e2e output-dir self-test failed: each phase needs its own --output dir, got ${JSON.stringify(phaseOutputs)}`);
  if (phaseOutputs.some(dir => path.dirname(dir) !== resultsRoot()))
    throw new Error(`affected-e2e output-dir self-test failed: phase dirs must sit under the config outputDir (${resultsRoot()}), got ${phaseOutputs.join(', ')}`);
  if (serialOnly.some(phase => phase.outputDir))
    throw new Error('affected-e2e output-dir self-test failed: a single-phase run must keep the config default outputDir (no --output)');

  console.log(`Fixture 1 (Companies diff): selected ${companies.length} of ${allSpecs.length} specs`);
  console.log(`Required selections: ${expected.join(', ')}`);
  console.log(`Fixture 2 (helper-only navigation): selected ${helperSelection.length} of 1 fixture spec (${path.relative(app, fixture)})`);
  console.log(`Fixture 3 (shared shell diff): selected ${shell.length} of ${allSpecs.length} specs`);
  console.log('Fixture 4 (--run phases): chromium @ 2 workers then serial @ 1 worker, split by the config testMatch');
  console.log(`  phase artifacts: ${phaseOutputs.join(' | ')}`);
  console.log('affected-e2e self-test passed');
}
function gitChanged(base) {
  const names = new Set();
  for (const args of [['diff', '--name-only', `${base}...HEAD`], ['diff', '--name-only'], ['diff', '--cached', '--name-only']]) {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr || `git ${args.join(' ')} failed`);
    result.stdout.split(/\r?\n/).filter(Boolean).forEach(n => names.add(n));
  }
  return [...names];
}
// CLI entry point. Guarded so the phase planner stays importable from
// scripts/affected-e2e.test.mjs (node --test) without running a selection.
const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) selfTest();
  else if (args.includes('--results-root')) console.log(resultsRoot());
  else {
    const baseAt = args.indexOf('--base'), base = baseAt >= 0 ? args[baseAt + 1] : 'origin/dev';
    localeBase = base;
    const changed = gitChanged(base).filter(isAffectedInput);
    if (!changed.length) { console.log('No supported UI paths changed.'); process.exit(0); }
    const selected = select(changed, appRoutes(), specs());
    const files = selected.map(f => path.relative(app, f));
    console.log(files.length ? files.join('\n') : '(no matching e2e specs)');
    console.log(`Selected ${files.length} of ${specs().length} specs.`);
    const phases = files.length ? planPhases(files) : [];
    printPhases(phases);
    if (args.includes('--run') && phases.length) process.exit(runCapped(phases, args.includes('--allow-broad')));
  }
}
