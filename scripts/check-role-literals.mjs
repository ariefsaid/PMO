#!/usr/bin/env node
/**
 * Guard: only pmo-portal/src/auth/ compares a role with a literal string (#2987, ADR-0016).
 *
 * A role comparison typed into a screen or a hook keeps its old answer when the policy changes. Ask can(), or a named
 * predicate in src/auth/policy.ts, instead.
 *
 * Counted, for the access levels and the built-in job role keys that src/auth/ defines:
 *   role === 'Admin'      (=== !== == !=, either side, through `as`, `!`, `??` and parentheses)
 *   ['Admin'].includes(role), new Set(['Admin']).has(role), and the same through a const list of the same file
 *   switch (role) { case 'Admin': }
 * A job role key counts only when the other side is named after a role, because words such as `procurement` are also
 * the names of other things. Role catalogue data (lists, labels, maps keyed by role) is not a comparison and is not counted.
 *
 * Today's places are counted per file in scripts/role-literals-baseline.json. A count above it fails. A count below it
 * fails as stale until --update lowers it. --update never raises a count and never adds a file, so the list only shrinks.
 *
 * Known limits: it reads one file at a time, so a role list imported from another file is not seen; and a comparison with the
 * `UserRole` enum (`role === UserRole.Admin`) holds no literal string, so it is not counted.
 *
 * Run: node scripts/check-role-literals.mjs [--list] | --update | --self-test
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(REPO, 'pmo-portal');
const BASELINE = join(REPO, 'scripts/role-literals-baseline.json');
const ts = createRequire(join(APP, 'package.json'))('typescript');
const K = ts.SyntaxKind;

const strings = (text) => [...text.matchAll(/'([^']+)'/g)].map((m) => m[1]);
const listed = (file, re) => {
  const match = readFileSync(join(APP, 'src/auth', file), 'utf8').match(re);
  if (!match) throw new Error(`check-role-literals: the role list is no longer in src/auth/${file}`);
  return match[1];
};
const LEVELS = new Set(strings(listed('coarseRoles.ts', /ALL_ROLES = \[([^\]]+)\]/)));
const JOB_ROLES = new Set([...listed('builtInRoles.ts', /BUILT_IN_ROLES[^=]*= \[([\s\S]*?)\n\];/).matchAll(/key: '([^']+)'/g)].map((m) => m[1]));

const EQUALITY = new Set([K.EqualsEqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsToken]);
const MEMBERSHIP = new Set(['includes', 'has']);

/** The value under parentheses, `as`, `satisfies`, `!` and a `??` fallback. */
function bare(node) {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) return bare(node.expression);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === K.QuestionQuestionToken) return bare(node.left);
  return node;
}

/** The last name of a value: `role`, `user.role` and `ctx.realRole` are named after a role, `kindByRole[role]` is not. */
const lastName = (node) => {
  const value = bare(node);
  return ts.isPropertyAccessExpression(value) ? value.name.text : ts.isIdentifier(value) ? value.text : '';
};

const isRoleLiteral = (literal, other) => {
  const node = bare(literal);
  if (!ts.isStringLiteralLike(node)) return false;
  return LEVELS.has(node.text) || (JOB_ROLES.has(node.text) && /role/i.test(lastName(other)));
};

/** One entry per comparison: { line, text }. */
export function scan(source, fileName = 'x.tsx') {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lists = new Map();
  const elements = (node) => {
    const value = bare(node);
    if (ts.isArrayLiteralExpression(value)) return value.elements;
    if (ts.isNewExpression(value) && value.expression.getText() === 'Set' && value.arguments?.[0]) return elements(value.arguments[0]);
    return ts.isIdentifier(value) ? lists.get(value.text) ?? [] : [];
  };
  const collect = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const found = elements(node.initializer);
      if (found.length) lists.set(node.name.text, found);
    }
    ts.forEachChild(node, collect);
  };
  collect(file);

  const hits = [];
  const add = (node) => hits.push({ line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: node.getText().replace(/\s+/g, ' ').slice(0, 110) });
  const visit = (node) => {
    if (ts.isBinaryExpression(node) && EQUALITY.has(node.operatorToken.kind)) {
      if (isRoleLiteral(node.left, node.right) || isRoleLiteral(node.right, node.left)) add(node);
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && MEMBERSHIP.has(node.expression.name.text) && node.arguments[0]) {
      if (elements(node.expression.expression).some((element) => isRoleLiteral(element, node.arguments[0]))) add(node);
    } else if (ts.isCaseClause(node) && isRoleLiteral(node.expression, node.parent.parent.expression)) add(node.expression);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return hits;
}

/** Failure lines for the current counts against the baseline. */
export function compare(current, baseline) {
  return [...new Set([...Object.keys(current), ...Object.keys(baseline)])].sort().flatMap((path) => {
    const now = current[path] ?? 0;
    const allowed = baseline[path] ?? 0;
    if (now > allowed) return [`${path}: ${now} comparison(s) of a role with a literal string, limit ${allowed}: ask can() or a named predicate in src/auth/policy.ts`];
    if (now < allowed) return [`${path}: ${now}, baseline ${allowed}: lower it with node scripts/check-role-literals.mjs --update`];
    return [];
  });
}

/** The next baseline: the smaller of the two counts, and no new file. */
export const shrink = (current, baseline) =>
  Object.fromEntries(Object.entries(baseline).map(([path, n]) => [path, Math.min(n, current[path] ?? 0)]).filter(([, n]) => n > 0));

const SKIP_DIR = new Set(['node_modules', '__tests__', 'e2e', 'test', 'dist', 'dist-consent', 'coverage', 'playwright-report', 'test-results']);
export const inScope = (path) => /\.tsx?$/.test(path) && !/\.(test|spec|d)\.tsx?$/.test(path)
  && !path.startsWith('src/auth/') && !path.split('/').some((part) => SKIP_DIR.has(part));

function scanRepo() {
  const found = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) { if (!SKIP_DIR.has(entry.name) && !entry.name.startsWith('.')) walk(path); continue; }
      const name = relative(APP, path);
      if (!inScope(name)) continue;
      const hits = scan(readFileSync(path, 'utf8'), path);
      if (hits.length) found[name] = hits;
    }
  };
  walk(APP);
  return found;
}

function selfTest() {
  const cases = [
    ['equality', 1, `if (role === 'Admin') go();`],
    ['inequality, literal first', 1, `const a = 'Project Manager' !== user.role;`],
    ['through a cast', 1, `const a = (role as Role) === ('Finance' as Role);`],
    ['any name on the other side', 1, `const a = level === 'Executive';`],
    ['an inline list', 1, `const a = ['Admin', 'Finance'].includes(role ?? '');`],
    ['a list declared in the file', 1, `const WRITERS = ['Admin'] as const; const a = (WRITERS as readonly string[]).includes(role);`],
    ['a set declared in the file', 1, `const WRITERS = new Set<Role>(['Engineer']); const a = WRITERS.has(role);`],
    ['a switch', 2, `switch (role) { case 'Admin': break; case 'Engineer': break; default: }`],
    ['a job role key', 1, `const a = builtInRoleKey !== 'billing_officer';`],
    ['two in one line', 2, `const a = role === 'Admin' || role === 'Finance';`],
    ['the permission module', 0, `const a = can('edit', 'project', { realRole });`],
    ['role catalogue data', 0, `const ROLES = ['Admin', 'Finance']; const names = { Admin: 'a' }; const b = ROLES.map(name);`],
    ['a role word that is not compared', 0, `const a = t('shell.nav.finance', 'Finance');`],
    ['a job role word about something else', 0, `const a = kind === 'planner';`],
    ['a value looked up by role', 0, `const a = homeByRole[identity.role] === 'engineer';`],
    ['the order of the role catalogue', 0, `const ORDER = ['Admin', 'Finance']; const a = ORDER.indexOf(role);`],
    ['another kind of role', 0, `const a = message.role === 'user';`],
    ['a comment', 0, `// role === 'Admin'`],
  ];
  const failures = cases.filter(([, want, source]) => scan(source).length !== want).map(([what, want, source]) => `${what}: wanted ${want}, got ${scan(source).length}`);
  const check = (what, ok) => { if (!ok) failures.push(what); };
  const planted = { 'pages/Planted.tsx': scan(`export const A = () => role === 'Admin' ? <p /> : null;`).length };
  check('a planted literal in a new file fails', compare(planted, {}).length === 1);
  check('one more in a baselined file fails', compare({ a: 3 }, { a: 2 }).length === 1);
  check('the baselined count passes', compare({ a: 2 }, { a: 2 }).length === 0);
  check('a stale baseline fails', compare({ a: 1 }, { a: 2 }).length === 1 && compare({}, { a: 1 }).length === 1);
  check('--update only shrinks', JSON.stringify(shrink({ a: 3, b: 1, c: 1 }, { a: 2, b: 2, d: 1 })) === '{"a":2,"b":1}');
  check('src/auth and tests are out of scope', !inScope('src/auth/policy.ts') && !inScope('pages/A.test.tsx') && inScope('pages/A.tsx') && inScope('App.tsx'));
  check('both role lists were read', LEVELS.size === 5 && JOB_ROLES.size >= 30);
  if (failures.length) { console.error(`check-role-literals self-test:\n  ${failures.join('\n  ')}`); process.exit(1); }
  console.log(`check-role-literals self-test: ${cases.length} cases`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) selfTest();
  else {
    const found = scanRepo();
    const current = Object.fromEntries(Object.entries(found).map(([path, hits]) => [path, hits.length]));
    const total = Object.values(current).reduce((sum, n) => sum + n, 0);
    if (process.argv.includes('--list')) for (const [path, hits] of Object.entries(found)) for (const hit of hits) console.log(`${path}:${hit.line}: ${hit.text}`);
    const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
    if (process.argv.includes('--update')) {
      writeFileSync(BASELINE, `${JSON.stringify(shrink(current, baseline), null, 1)}\n`);
      console.log('scripts/role-literals-baseline.json lowered to the current counts');
    } else {
      const failures = compare(current, baseline);
      if (failures.length) {
        console.error(`check-role-literals: ${failures.length} problem(s)\n  ${failures.join('\n  ')}`);
        process.exit(1);
      }
      console.log(`check-role-literals: ${total} baselined comparisons in ${Object.keys(current).length} files, no new one`);
    }
  }
}
