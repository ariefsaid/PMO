#!/usr/bin/env node
/**
 * Fast local field check (#3573). Reads the TypeScript source of every screen and records, for each
 * form control, what it stores and where its options come from. It runs no browser and no model.
 *
 * Meaning comes from the declaration data (scripts/field-meanings.json), the stored key, the options
 * source and the value each option stores. A component name or a label never makes a use valid.
 *
 *   invalid   a definite fault; the run exits 1
 *   advisory  a real finding that needs a person (a growing list in a native select); exit 0, exit 1 with --strict
 *   unknown   the check could not resolve the use; it stays open for a focused look (#3574)
 *   ok        proven from the source structure or declared as legitimate
 *
 * Run: node scripts/check-field-bindings.mjs [--self-test] [--json out.json] [--changed <rev>] [--rev <rev>]
 *        [--files a.tsx,b.tsx] [--strict] [--no-fail] [--meanings file.json] [--quiet]
 * Rules and commands: docs/ux/field-bindings.md
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP = 'pmo-portal';
const ts = createRequire(join(REPO, APP, 'package.json'))('typescript');
const SKIP = /node_modules|\.test\.|\.spec\.|\/e2e\/|\/__tests__\/|\/dist\//;
const SCAN_ROOTS = [`${APP}/pages`, `${APP}/src/components`, `${APP}/App.tsx`, `${APP}/appRoutes.tsx`];

const git = (args) => spawnSync('git', args, { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

// ---------------------------------------------------------------- source access

/** Reads files from the working tree or, with a revision, from git (so a reference commit is scanned in place). */
export function makeReader(rev = null, root = REPO) {
  const cache = new Map();
  const read = (file) => {
    if (cache.has(file)) return cache.get(file);
    let text;
    if (rev) { const r = git(['show', `${rev}:${file}`]); text = r.status === 0 ? r.stdout : null; }
    else { const p = join(root, file); text = existsSync(p) && statSync(p).isFile() ? readFileSync(p, 'utf8') : null; }
    cache.set(file, text);
    return text;
  };
  return { rev, root, read, exists: (f) => read(f) !== null };
}

function resolveImport(spec, fromFile, reader) {
  let base;
  if (spec.startsWith('@/')) base = `${APP}/${spec.slice(2)}`;
  else if (spec.startsWith('.')) base = join(dirname(fromFile), spec).split('\\').join('/');
  else return null;
  for (const c of [base, `${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`]) {
    if (/\.(tsx?)$/.test(c) && reader.exists(c)) return c;
  }
  return null;
}

// ---------------------------------------------------------------- declarations

export function loadMeanings(path = join(REPO, 'scripts/field-meanings.json')) {
  let d = JSON.parse(readFileSync(path, 'utf8'));
  if (d.extends) { const base = JSON.parse(readFileSync(resolve(dirname(path), d.extends), 'utf8')); d = { ...base, ...d, bindings: [...(base.bindings ?? []), ...(d.bindings ?? [])] }; }
  const keyMeaning = new Map();
  const put = (k, v) => { if (!keyMeaning.has(k.toLowerCase())) keyMeaning.set(k.toLowerCase(), v); };
  for (const [name, e] of Object.entries(d.entities)) {
    for (const k of e.keys) put(k, { type: 'entity-id', entity: name });
    for (const k of e.codeKeys ?? []) put(k, { type: 'entity-code', entity: name });
  }
  for (const k of d.currency.keys) put(k, { type: 'currency' });
  for (const k of d.external.keys) put(k, { type: 'external' });
  for (const k of d.bounded.keys) put(k, { type: 'bounded' });
  for (const k of d.numeric?.keys ?? []) put(k, { type: 'numeric' });
  for (const k of d.narrative.keys) put(k, { type: 'narrative' });
  const sourceEntity = new Map();
  for (const [name, e] of Object.entries(d.entities)) for (const s of e.sources) sourceEntity.set(s, name);
  const preferences = (d.bindings ?? []).filter((b) => b.preference);
  return { ...d, keyMeaning, sourceEntity, preferences, preferenceKeys: new Set(preferences.map((b) => b.key)) };
}

// ---------------------------------------------------------------- per-file analysis

const lowerFirst = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);
const unwrap = (n) => { while (n && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression?.(n))) n = n.expression; return n; };
const textOf = (n) => (n ? n.getText().replace(/\s+/g, ' ') : '');
const ident = (n) => n && ts.isIdentifier(n) ? n.text : null;
const string = (n) => n && ts.isStringLiteral(n) ? n.text : null;
const opening = (n) => n && (ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null);
const returned = (body) => body && (ts.isBlock(body) ? body.statements.find(ts.isReturnStatement)?.expression : body);

function nodes(root, match) {
  const found = [];
  const visit = (n) => {
    if (match(n)) found.push(n);
    ts.forEachChild(n, visit);
  };
  if (root) visit(root);
  return found;
}

/** Parse once per file and build the small symbol tables the tracing needs. */
function analyseFile(file, reader, memo) {
  if (memo.files.has(file)) return memo.files.get(file);
  const text = reader.read(file);
  if (text === null) { memo.files.set(file, null); return null; }
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const info = { file, sf, imports: new Map(), consts: new Map(), comps: new Map(), setters: new Map() };
  memo.files.set(file, info);
  const visit = (n) => {
    if (ts.isImportDeclaration(n) && n.importClause && ts.isStringLiteral(n.moduleSpecifier)) {
      const spec = n.moduleSpecifier.text;
      const c = n.importClause;
      if (c.name) info.imports.set(c.name.text, { spec, name: 'default' });
      if (c.namedBindings && ts.isNamedImports(c.namedBindings)) for (const el of c.namedBindings.elements) info.imports.set(el.name.text, { spec, name: (el.propertyName ?? el.name).text });
    }
    if (ts.isVariableDeclaration(n) && n.initializer) {
      if (ts.isIdentifier(n.name)) { if (!info.consts.has(n.name.text)) info.consts.set(n.name.text, { init: n.initializer }); }
      else if (ts.isObjectBindingPattern(n.name)) {
        for (const el of n.name.elements) if (ts.isIdentifier(el.name)) info.consts.set(el.name.text, { init: n.initializer, prop: (el.propertyName ?? el.name).getText() });
      } else if (ts.isArrayBindingPattern(n.name)) {
        const els = n.name.elements;
        if (els[0] && ts.isBindingElement(els[0]) && ts.isIdentifier(els[0].name)) info.consts.set(els[0].name.text, { init: n.initializer, state: true });
        if (els[1] && ts.isBindingElement(els[1]) && ts.isIdentifier(els[1].name) && els[0] && ts.isBindingElement(els[0]) && ts.isIdentifier(els[0].name)) info.setters.set(els[1].name.text, els[0].name.text);
      }
    }
    if (ts.isFunctionDeclaration(n) && n.name && /^[A-Z]/.test(n.name.text)) info.comps.set(n.name.text, n);
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && /^[A-Z]/.test(n.name.text) && n.initializer) info.comps.set(n.name.text, n.initializer);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return info;
}

const lineOf = (info, n) => info.sf.getLineAndCharacterOfPosition(n.getStart(info.sf)).line + 1;

// ---------------------------------------------------------------- tracing values and options

/** The first argument of a wrapper call such as memo(X) or forwardRef(...). */
function stripWrapperCall(init) {
  let n = unwrap(init);
  for (let i = 0; i < 3 && n && ts.isCallExpression(n); i += 1) {
    const callee = n.expression.getText();
    if (/^(React\.)?(memo|forwardRef)$/.test(callee) && n.arguments[0]) n = unwrap(n.arguments[0]); else break;
  }
  return n;
}

const PASS = new Set(['filter', 'sort', 'slice', 'concat', 'reverse', 'flat', 'toSorted', 'toReversed']);
const DATA_PROPS = new Set(['data', 'rows', 'items', 'pages', 'options', 'results']);

function classifyValueExpr(expr) {
  const e = unwrap(expr);
  if (!e) return 'unknown';
  if (ts.isPropertyAccessExpression(e)) {
    const p = e.name.text;
    if (p === 'id' || p === 'uuid' || /(^|_)id$/.test(p) || /Id$/.test(p)) return 'id';
    if (/^(code|name|title|label|number|full_name|fullName|short_name|display_name|displayName|email)$/.test(p)) return 'label';
    return 'unknown';
  }
  if (ts.isTemplateExpression(e) || ts.isNoSubstitutionTemplateLiteral(e)) return 'label';
  if (ts.isStringLiteral(e)) return e.text === '' ? 'empty' : 'label';
  if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) return 'label';
  if (ts.isBinaryExpression(e) || ts.isConditionalExpression(e)) {
    const parts = ts.isBinaryExpression(e) ? [e.left, e.right] : [e.whenTrue, e.whenFalse];
    const kinds = parts.map(classifyValueExpr).filter((k) => k !== 'empty');
    return kinds.length && kinds.every((k) => k === kinds[0]) ? kinds[0] : 'unknown';
  }
  return 'unknown';
}

function mapperOf(fn) {
  let body = fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) ? fn.body : null;
  if (body && ts.isBlock(body)) { const ret = body.statements.find(ts.isReturnStatement); body = ret?.expression ?? null; }
  body = unwrap(body);
  if (!body || !ts.isObjectLiteralExpression(body)) return null;
  const prop = (name) => body.properties.find((p) => (ts.isPropertyAssignment(p) && p.name.getText() === name) || (ts.isShorthandPropertyAssignment(p) && p.name.getText() === name));
  const v = prop('value');
  const l = prop('label');
  if (!v) return null;
  const valueExpr = ts.isPropertyAssignment(v) ? v.initializer : v.name;
  let valueKind = classifyValueExpr(valueExpr);
  // value: x.name, label: x.name → the same text is stored and shown: the label is the identity.
  if (valueKind === 'unknown' && l && ts.isPropertyAssignment(l) && textOf(l.initializer) === textOf(valueExpr) && ts.isIdentifier(unwrap(valueExpr))) valueKind = 'label';
  return { valueKind, valueText: textOf(valueExpr) };
}

/**
 * Follow an options expression to its source. Returns { source, entity, valueKind, literal, files, hops, unresolved }.
 * Unresolved means the check stops there and the use stays unknown. It is never guessed valid.
 */
function traceOptions(expr, info, ctx, depth = 0, seen = new Set()) {
  const out = { source: null, entity: null, valueKind: null, literal: false, files: [], hops: depth, unresolved: null, hasEmptyLiteral: false };
  const e = unwrap(expr);
  if (!e || depth > 14) return { ...out, unresolved: 'too-deep' };
  if (ts.isIdentifier(e)) {
    if (seen.has(e.text)) return { ...out, unresolved: 'cycle' };
    seen.add(e.text);
    const c = info.consts.get(e.text);
    if (!c && info.imports.has(e.text) && !ctx.isParam(e.text)) {
      // an imported constant or list: follow it into its own file
      const imp = info.imports.get(e.text);
      const f = resolveImport(imp.spec, info.file, ctx.reader);
      const other = f ? analyseFile(f, ctx.reader, ctx.memo) : null;
      if (other && other.consts.has(imp.name)) {
        const r = traceOptions(ts.factory.createIdentifier(imp.name), other, ctx, depth + 1, new Set());
        return { ...r, files: [...new Set([f, ...(r.files ?? [])])] };
      }
      return { ...out, unresolved: `imported-not-followed:${e.text}` };
    }
    if (!c) return { ...out, unresolved: ctx.isParam(e.text) ? 'passed-in-by-caller' : `unresolved-name:${e.text}` };
    if (c.state) return { ...out, unresolved: 'component-state' };
    const init = unwrap(c.init);
    if (c.prop !== undefined) {
      // const { data: warehouses } = useStockWarehouses(...)
      const inner = traceOptions(init, info, ctx, depth + 1, seen);
      return inner;
    }
    return traceOptions(init, info, ctx, depth + 1, seen);
  }
  if (ts.isCallExpression(e)) {
    const callee = unwrap(e.expression);
    if (ts.isIdentifier(callee)) {
      const name = callee.text;
      if (name === 'useMemo' || name === 'useCallback') return traceOptions(e.arguments[0], info, ctx, depth + 1, seen);
      if (ctx.m.sourceEntity.has(name) || /^use[A-Z]/.test(name)) {
        const imp = info.imports.get(name);
        const files = [];
        if (imp) { const f = resolveImport(imp.spec, info.file, ctx.reader); if (f) files.push(f); }
        if (!ctx.m.sourceEntity.has(name)) { const u = ctx.memo.undeclared ?? (ctx.memo.undeclared = new Map()); u.set(name, (u.get(name) ?? 0) + 1); }
        return { ...out, source: name, entity: ctx.m.sourceEntity.get(name) ?? null, files, unresolved: ctx.m.sourceEntity.has(name) ? null : `source-not-declared:${name}` };
      }
      // a local helper or util that builds options: look into a same-file function once
      const local = info.consts.get(name);
      const decl = local ? unwrap(local.init) : info.comps.get(name);
      if (decl && (ts.isArrowFunction(decl) || ts.isFunctionExpression(decl)) && !seen.has(`fn:${name}`)) {
        seen.add(`fn:${name}`);
        return traceOptions(decl.body && ts.isBlock(decl.body) ? decl.body.statements.find(ts.isReturnStatement)?.expression : decl.body, info, ctx, depth + 1, seen);
      }
      // a helper that shapes a declared source (receiverCandidates(profiles.data, ...)): the source is a hint, never proof
      for (const a of e.arguments) {
        const r = traceOptions(a, info, ctx, depth + 1, new Set(seen));
        if (r.source && r.entity) return { ...r, derived: name, valueKind: null };
      }
      return { ...out, unresolved: `options-built-by:${name}` };
    }
    if (ts.isPropertyAccessExpression(callee)) {
      const method = callee.name.text;
      const recvText = callee.expression.getText();
      if (recvText === 'Promise' && method === 'resolve') return traceOptions(e.arguments[0], info, ctx, depth + 1, seen);
      if (method === 'map' || method === 'flatMap') {
        const recv = traceOptions(callee.expression, info, ctx, depth + 1, seen);
        const mapper = mapperOf(unwrap(e.arguments[0]));
        return { ...recv, valueKind: mapper?.valueKind ?? recv.valueKind, valueText: mapper?.valueText, mapperFound: Boolean(mapper), unresolved: recv.unresolved };
      }
      if (PASS.has(method)) return traceOptions(callee.expression, info, ctx, depth + 1, seen);
      if (method === 'push' || method === 'concat') return traceOptions(callee.expression, info, ctx, depth + 1, seen);
      // distinct(...) style helpers and anything else: stop
      return { ...out, unresolved: `options-built-by:${textOf(callee).slice(0, 40)}` };
    }
    return { ...out, unresolved: 'options-built-by-call' };
  }
  if (ts.isPropertyAccessExpression(e)) {
    // warehouses.data, q.data.pages → the data hangs off the same source
    if (DATA_PROPS.has(e.name.text) || ts.isIdentifier(e.expression) || ts.isPropertyAccessExpression(e.expression)) return traceOptions(e.expression, info, ctx, depth + 1, seen);
  }
  if (ts.isBinaryExpression(e) && (e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || e.operatorToken.kind === ts.SyntaxKind.BarBarToken)) return traceOptions(e.left, info, ctx, depth + 1, seen);
  if (ts.isConditionalExpression(e)) {
    const a = traceOptions(e.whenTrue, info, ctx, depth + 1, seen);
    return a.unresolved ? traceOptions(e.whenFalse, info, ctx, depth + 1, seen) : a;
  }
  if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) {
    const b = ts.isBlock(e.body) ? e.body.statements.find(ts.isReturnStatement)?.expression : e.body;
    return traceOptions(b, info, ctx, depth + 1, seen);
  }
  if (ts.isObjectLiteralExpression(e)) {
    const p = e.properties.find((x) => ts.isPropertyAssignment(x) && x.name.getText() === 'options');
    return p ? traceOptions(p.initializer, info, ctx, depth + 1, seen) : { ...out, unresolved: 'object-without-options' };
  }
  if (ts.isArrayLiteralExpression(e)) {
    let spreads = 0; let result = null; let nonLiteral = 0; const lit = [];
    for (const el of e.elements) {
      const x = unwrap(el);
      if (ts.isSpreadElement(x)) {
        spreads += 1;
        const r = traceOptions(x.expression, info, ctx, depth + 1, seen);
        if (!result || (result.unresolved && !r.unresolved)) result = r;
      } else if (ts.isObjectLiteralExpression(x)) {
        const v = x.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === 'value');
        if (v && ts.isPropertyAssignment(v) && (ts.isStringLiteral(v.initializer) || ts.isNumericLiteral(v.initializer))) { lit.push(v.initializer.text); }
        else nonLiteral += 1;
      } else if (ts.isStringLiteral(x) || ts.isNumericLiteral(x)) { lit.push(x.text); }
      else if (ts.isIdentifier(x) || ts.isPropertyAccessExpression(x)) nonLiteral += 1;
      else nonLiteral += 1;
    }
    if (spreads === 0 && nonLiteral === 0) return { ...out, literal: true, literalValues: lit };
    if (result) return { ...result, hasEmptyLiteral: lit.includes('') };
    return { ...out, unresolved: 'array-of-computed-entries' };
  }
  if (ts.isIdentifier(e)) return { ...out, unresolved: 'identifier' };
  return { ...out, unresolved: `unsupported:${ts.SyntaxKind[e.kind]}` };
}

/** A native select written with <option> children: literal options, or a .map that renders <option value={...}>. */
function optionsFromChildren(el, info, ctx) {
  if (!el || !ts.isJsxElement(el)) return null;
  const lit = []; let mapped = null; let other = 0;
  const optValue = (jsx) => { const a = jsxAttrs(ts.isJsxElement(jsx) ? jsx.openingElement : jsx); return a.value; };
  for (const ch of el.children) {
    if (ts.isJsxElement(ch) && ch.openingElement.tagName.getText() === 'option') {
      const v = optValue(ch);
      if (v?.literal !== null && v?.literal !== undefined) lit.push(v.literal); else other += 1;
    } else if (ts.isJsxExpression(ch) && ch.expression) {
      const e = unwrap(ch.expression);
      if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression) && /^(map|flatMap)$/.test(e.expression.name.text)) {
        const cb = unwrap(e.arguments[0]);
        let body = cb && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) ? cb.body : null;
        if (body && ts.isBlock(body)) body = body.statements.find(ts.isReturnStatement)?.expression;
        body = unwrap(body);
        const optEl = body && (ts.isJsxElement(body) ? body.openingElement : ts.isJsxSelfClosingElement(body) ? body : null);
        if (optEl && optEl.tagName.getText() === 'option') {
          const v = optValue(optEl);
          const recv = traceOptions(e.expression.expression, info, ctx);
          mapped = { ...recv, valueKind: v?.expression ? classifyValueExpr(v.expression) : 'unknown', valueText: v?.expression ? textOf(v.expression) : '' };
        } else other += 1;
      } else other += 1;
    }
  }
  if (mapped) return mapped;
  if (lit.length && !other) return { source: null, entity: null, valueKind: null, literal: true, literalValues: lit, files: [], unresolved: null };
  return null;
}

// ---------------------------------------------------------------- keys a control stores

/** Names of the field a control writes, taken from its value and change handlers. They are hints for purpose, never proof of validity. */
function storedKeys(attrs, info) {
  const keys = new Set();
  const addName = (s) => { if (s && /^[A-Za-z_]\w*$/.test(s)) keys.add(lowerFirst(s)); };
  const fromValue = (n) => {
    n = unwrap(n);
    if (!n) return;
    if (ts.isIdentifier(n)) addName(info.setters.has(n.text) ? n.text : n.text);
    else if (ts.isPropertyAccessExpression(n)) addName(n.name.text);
    else if (ts.isElementAccessExpression(n) && ts.isStringLiteral(n.argumentExpression)) addName(n.argumentExpression.text);
    else if (ts.isBinaryExpression(n)) { fromValue(n.left); }
  };
  const valueAttr = attrs.value;
  if (valueAttr?.expression) fromValue(valueAttr.expression);
  const handler = unwrap((attrs.onChange ?? attrs.onValueChange)?.expression);
  const walkHandler = (fn) => {
    const params = new Set((fn.parameters ?? []).map((p) => p.name.getText()));
    const usesParam = (n) => { let hit = false; const v = (x) => { if (ts.isIdentifier(x) && params.has(x.text)) hit = true; ts.forEachChild(x, v); }; v(n); return hit; };
    const visit = (n) => {
      if (ts.isCallExpression(n)) {
        const c = unwrap(n.expression);
        if (ts.isIdentifier(c) && /^set[A-Z]/.test(c.text) && n.arguments.some(usesParam)) addName(c.text.slice(3));
        if (ts.isPropertyAccessExpression(c) && c.name.text === 'setValue' && n.arguments[0] && ts.isStringLiteral(n.arguments[0]) && n.arguments.slice(1).some(usesParam)) addName(n.arguments[0].text);
        for (const a of n.arguments) {
          const x = unwrap(a);
          if (ts.isObjectLiteralExpression(x)) for (const p of x.properties) if (ts.isPropertyAssignment(p) && usesParam(p.initializer)) addName(p.name.getText().replace(/['"]/g, ''));
        }
      }
      if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && usesParam(n.right) && ts.isPropertyAccessExpression(n.left)) addName(n.left.name.text);
      ts.forEachChild(n, visit);
    };
    visit(fn.body);
  };
  if (handler) {
    if (ts.isIdentifier(handler)) {
      if (/^set[A-Z]/.test(handler.text)) addName(handler.text.slice(3));
      else { const h = info.consts.get(handler.text); const f = h && unwrap(h.init); if (f && (ts.isArrowFunction(f) || ts.isFunctionExpression(f))) walkHandler(f); }
    } else if (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) walkHandler(handler);
  }
  return [...keys];
}

// ---------------------------------------------------------------- control resolution (alias, wrapper)

/**
 * What a JSX tag really is. Direct: a declared control. Aliased: const X = Y. Wrapped: a component in this or
 * another file whose body renders a control. The chain of files is kept so a change to any of them is traced.
 */
function resolveTag(tag, info, ctx, depth = 0, seen = new Set()) {
  if (depth > 6) return null;
  const key = `${info.file}::${tag}`;
  if (seen.has(key)) return null;
  seen.add(key);
  if (tag.includes('.')) {
    const [namespace, member, extra] = tag.split('.');
    const imp = info.imports.get(namespace);
    const file = imp && resolveImport(imp.spec, info.file, ctx.reader);
    const def = !extra && (ctx.m.memberControls ?? []).find((d) => d.file === file && d.export === imp?.name && d.member === member);
    if (def) return { part: `${def.export}.${member}`, def, optionTag: `${namespace}.${def.option}`, via: [], files: [info.file, file] };
  }
  if (ctx.m.controls[tag] && (!info.imports.has(tag) || info.imports.get(tag).spec.startsWith('@/') || info.imports.get(tag).spec.startsWith('.'))) {
    if (!info.comps.has(tag) || !/^[A-Z]/.test(tag)) {
      const imp = info.imports.get(tag);
      const from = imp ? resolveImport(imp.spec, info.file, ctx.reader) : null;
      return { part: tag, def: ctx.m.controls[tag], via: [], files: from ? [info.file, from] : [info.file] };
    }
  }
  // alias: const X = Y / memo(Y)
  const c = info.consts.get(tag);
  if (c && !c.prop) {
    const init = stripWrapperCall(c.init);
    if (init && ts.isIdentifier(init)) {
      const r = resolveTag(init.text, info, ctx, depth + 1, seen);
      if (r) return { ...r, via: [`alias:${tag}`, ...r.via], files: [...new Set([info.file, ...r.files])] };
    }
  }
  // wrapper defined in this file
  const local = info.comps.get(tag);
  if (local) return wrapperSummary(tag, local, info, ctx, depth, seen);
  const imp = info.imports.get(tag);
  if (imp) {
    if (ctx.m.controls[imp.name] && imp.name !== 'default') { const from = resolveImport(imp.spec, info.file, ctx.reader); return { part: imp.name, def: ctx.m.controls[imp.name], via: imp.name === tag ? [] : [`alias:${tag}`], files: from ? [info.file, from] : [info.file] }; }
    const f = resolveImport(imp.spec, info.file, ctx.reader);
    if (!f) return null;
    const other = analyseFile(f, ctx.reader, ctx.memo);
    if (!other) return null;
    const name = imp.name === 'default' ? [...other.comps.keys()].find((k) => /export default/.test(other.sf.text) && other.sf.text.includes(`export default ${k}`)) ?? tag : imp.name;
    const comp = other.comps.get(name);
    if (!comp) {
      // re-export through an index file
      const re = other.imports.get(name);
      if (re) return resolveTag(name, other, ctx, depth + 1, seen);
      return null;
    }
    const r = wrapperSummary(name, comp, other, ctx, depth, seen);
    return r ? { ...r, via: imp.name === tag || imp.name === 'default' ? r.via : [`alias:${tag}`, ...r.via], files: [...new Set([info.file, ...r.files])] } : null;
  }
  return null;
}

function wrapperSummary(name, comp, info, ctx, depth, seen) {
  const cacheKey = `${info.file}::${name}`;
  if (ctx.memo.wrappers.has(cacheKey)) return ctx.memo.wrappers.get(cacheKey);
  ctx.memo.wrappers.set(cacheKey, null);
  const fn = stripWrapperCall(comp);
  if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isFunctionDeclaration(fn))) return null;
  let found = null;
  const fnCtx = { ...ctx, isParam: paramSet(fn) };
  const visit = (n) => {
    if (found) return;
    if (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) {
      const tag = n.tagName.getText();
      if (/^(React\.)?Fragment$/.test(tag)) { ts.forEachChild(n, visit); return; }
      if (tag === 'input' && ctx.m.nativeInputTypesNotText.includes(jsxAttrs(n).type?.literal ?? 'text')) { ts.forEachChild(n, visit); return; }
      const r = resolveTag(tag, info, fnCtx, depth + 1, new Set(seen));
      if (r) { found = { r, el: n }; return; }
    }
    ts.forEachChild(n, visit);
  };
  ts.forEachChild(fn, visit);
  if (!found) return null;
  const attrs = jsxAttrs(found.el);
  // meaning fixed inside the wrapper: its own options source and what the options store
  const optExpr = attrs.options?.expression ?? attrs.loadOptions?.expression ?? attrs.serverSearch?.expression ?? null;
  let fixed = null;
  if (optExpr) {
    const t = traceOptions(optExpr, info, fnCtx);
    if (!t.unresolved || t.source) fixed = t;
  }
  const out = { part: found.r.part, def: found.r.def, via: [`wrapper:${name}`, ...found.r.via], files: [...new Set([info.file, ...found.r.files])], fixed, wrapperName: name };
  ctx.memo.wrappers.set(cacheKey, out);
  return out;
}

function paramSet(fn) {
  const names = new Set();
  const add = (p) => {
    if (ts.isIdentifier(p)) names.add(p.text);
    else if (ts.isObjectBindingPattern(p)) for (const el of p.elements) add(el.name);
    else if (ts.isArrayBindingPattern(p)) for (const el of p.elements) if (ts.isBindingElement(el)) add(el.name);
  };
  for (const p of fn.parameters ?? []) add(p.name);
  return (n) => names.has(n);
}

function jsxAttrs(el) {
  const out = {};
  for (const a of el.attributes.properties) {
    if (ts.isJsxAttribute(a)) {
      const name = a.name.getText();
      const init = a.initializer;
      out[name] = { expression: init && ts.isJsxExpression(init) ? init.expression : null, text: init ? init.getText() : 'true', literal: init && ts.isStringLiteral(init) ? init.text : null };
    } else if (ts.isJsxSpreadAttribute(a)) out.__spread = { expression: a.expression, text: a.getText() };
  }
  return out;
}

// ---------------------------------------------------------------- classification

function lookupBinding(m, file, keys) {
  return (m.bindings ?? []).find((b) => !b.boundedChoice && !b.readFilter && b.file === file && (!b.key || keys.includes(lowerFirst(b.key))));
}

function variableIn(scope, name) {
  return scope.statements.filter(ts.isVariableStatement).flatMap((s) => [...s.declarationList.declarations])
    .find((d) => ident(d.name) === name);
}

function constExpression(expr) {
  if (!ident(expr)) return expr;
  const name = expr.text;
  for (let scope = expr.parent; scope; scope = scope.parent) {
    if (scope.parameters?.some((p) => ident(p.name) === name)) return null;
    if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue;
    const declaration = variableIn(scope, name);
    if (declaration) return declaration.parent.flags & ts.NodeFlags.Const ? unwrap(declaration.initializer) : null;
  }
  return null;
}

// A finite choice needs all selectable values. The ordinary record tracer can stop at a
// likely source or at one branch of a conditional, which is insufficient here.
function literalChoices(expr, objectOptions) {
  const list = constExpression(expr);
  if (!list || !ts.isArrayLiteralExpression(list)) return null;
  return list.elements.map((entry) => {
    const e = unwrap(entry);
    if (!objectOptions) return string(e);
    if (!ts.isObjectLiteralExpression(e) || e.properties.some((p) => !p.name || ts.isComputedPropertyName(p.name))) return null;
    const value = e.properties.filter((p) => ts.isPropertyAssignment(p) && p.name.getText() === 'value');
    return value.length === 1 ? string(unwrap(value[0].initializer)) : null;
  });
}

function radioChoices(el, tag) {
  if (!ts.isJsxElement(el)) return null;
  const values = [];
  const sources = new Set();
  let generated = false;
  for (const child of el.children) {
    if (ts.isJsxText(child) && !child.getText().trim()) continue;
    const direct = opening(child);
    if (direct?.tagName.getText() === tag) {
      const attrs = jsxAttrs(direct);
      if (attrs.__spread) return null;
      values.push(attrs.value?.literal ?? string(unwrap(attrs.value?.expression)));
      sources.add('inline');
      continue;
    }
    if (!ts.isJsxExpression(child)) return null;
    let expr = unwrap(child.expression);
    if (!expr) continue; // JSX comment
    if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
        ident(unwrap(expr.left))) expr = unwrap(expr.right);
    if (!ts.isCallExpression(expr) || !ts.isPropertyAccessExpression(expr.expression) || expr.expression.name.text !== 'map') return null;
    const callback = unwrap(expr.arguments[0]);
    if (!callback || !ts.isArrowFunction(callback) || ts.isBlock(callback.body)) return null;
    const item = opening(unwrap(callback.body));
    const attrs = item && jsxAttrs(item);
    const param = ident(callback.parameters[0]?.name);
    const source = unwrap(expr.expression.expression);
    const choices = literalChoices(source, false);
    if (item?.tagName.getText() !== tag || attrs.__spread || !param || !choices) return null;
    values.push(...choices.map((value) => ident(unwrap(attrs.value?.expression)) === param ? value : null));
    sources.add(ident(source) ?? 'inline');
    generated = true;
  }
  return { values, source: sources.size === 1 ? [...sources][0] : null, generated };
}

function writesSelectedValue(handler, writer, extraArgs = []) {
  if (ident(handler) === writer) return extraArgs.length === 0;
  if (!handler || !(ts.isArrowFunction(handler) || ts.isFunctionExpression(handler))) return false;
  const param = ident(handler.parameters[0]?.name);
  const calls = nodes(handler.body, (n) => ts.isCallExpression(n) && ident(n.expression) === writer);
  return Boolean(param && calls.length === 1 && calls[0].arguments.length === 1 + extraArgs.length &&
    ident(unwrap(calls[0].arguments[0])) === param &&
    extraArgs.every((name, index) => ident(unwrap(calls[0].arguments[index + 1])) === name));
}

function preferenceState(info, ctx, key, expect) {
  const { state, writer, vocabulary } = expect;
  let current = info.consts.get(key);
  if (state.type || state.initial) {
    const init = unwrap(current?.init);
    const react = init && ts.isCallExpression(init) && info.imports.get(ident(init.expression));
    if (!current?.state || info.setters.get(writer) !== key || react?.spec !== 'react' || react.name !== 'useState') return false;
    if (state.type) return init.typeArguments?.[0]?.getText() === state.type;
    if (ident(unwrap(init.arguments[0])) !== state.initial) return false;
    current = info.consts.get(state.initial);
  } else {
    const setter = info.consts.get(writer);
    if (!setter || setter.prop !== writer || setter.init !== current?.init) return false;
  }
  const hook = unwrap(current?.init);
  const imp = hook && ts.isCallExpression(hook) && info.imports.get(ident(hook.expression));
  return Boolean(current?.prop === (state.initial ?? key) && imp?.name === state.hook &&
    resolveImport(imp.spec, info.file, ctx.reader) === vocabulary.file);
}

function classifyPreference(binding, r, n, attrs, info, ctx) {
  const { expect, preference, key } = binding;
  const { vocabulary } = expect;
  const dependency = analyseFile(vocabulary.file, ctx.reader, ctx.memo);
  const type = dependency?.sf.statements.find((s) => ts.isTypeAliasDeclaration(s) && s.name.text === vocabulary.type)?.type;
  const typeOptions = type && ts.isUnionTypeNode(type) ? type.types : type ? [type] : [];
  const allowed = typeOptions.map((t) => ts.isLiteralTypeNode(t) ? string(t.literal) : null);
  const data = { preference, preferenceKey: key, files: [vocabulary.file] };
  const fail = (rule, reason) => ({ ...data, status: 'invalid', rule, reason });
  if (!r.files.includes(expect.control) || r.def.kind !== expect.kind || r.via.some((v) => v.startsWith('wrapper:'))) {
    return fail('wrong-preference-control', `${preference} requires its governed select or radio group`);
  }
  if (binding.mount && !ctx.inside(binding.mount.loads)) {
    return fail('wrong-preference-control', `${preference} must be defined inside ${binding.mount.loads}`);
  }
  if (ident(unwrap(attrs.value?.expression)) !== key || attrs.__spread ||
      !writesSelectedValue(unwrap((attrs.onChange ?? attrs.onValueChange)?.expression), expect.writer) ||
      !preferenceState(info, ctx, key, expect)) {
    return fail('wrong-preference-writer', `${preference} must read ${key} and forward the selected value to ${expect.writer}`);
  }
  const expr = unwrap(attrs.options?.expression);
  const choices = r.def.kind === 'radio-group' ? radioChoices(n.parent, r.optionTag)
    : { values: literalChoices(expr, true), source: ident(expr) ?? 'inline' };
  if (choices && choices.source !== expect.optionSource) {
    return fail('wrong-preference-source', `${preference} requires options from ${expect.optionSource}`);
  }
  if (!allowed.length || allowed.includes(null)) {
    return fail('wrong-preference-values', `${vocabulary.type} must declare a finite string vocabulary`);
  }
  if (!choices?.values || choices.values.length !== allowed.length ||
      new Set(choices.values).size !== allowed.length || choices.values.some((value) => !allowed.includes(value))) {
    return fail('wrong-preference-values', `${preference} options must match ${vocabulary.type}: ${allowed.join(', ')}`);
  }
  return { ...data, status: 'ok', rule: 'governed-preference', reason: `options match ${vocabulary.type} and write ${key}`,
    source: choices.source, values: choices.values, generated: choices.generated };
}

// Compare parsed syntax for the equipment proof. Labels, comments, spacing and source
// positions do not participate. Scope the evidence to the function or property it describes.
function shape(n) {
  if (!n) return null;
  if (ts.isStringLiteral(n)) return [n.kind, n.text];
  const children = [];
  ts.forEachChild(n, (child) => { children.push(shape(child)); });
  if (ts.isVariableDeclarationList(n)) return [n.kind, n.flags & ts.NodeFlags.BlockScoped, children];
  if (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) return [n.kind, n.operator, children];
  return [n.kind, children.length ? children : n.getText().trim()];
}

function parseEvidence(source) {
  return ts.createSourceFile('evidence.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS).statements[0];
}

const signature = (n) => JSON.stringify(shape(unwrap(n)));
const parseExpression = (source) => unwrap(parseEvidence(`(${source});`).expression);
const matchesExpression = (n, source) => signature(n) === signature(parseExpression(source));
const hasExpression = (root, source) => {
  const expr = parseExpression(source);
  const expected = signature(expr);
  return nodes(root, (n) => n.kind === expr.kind && signature(n) === expected).length > 0;
};
const hasStatement = (root, source) => {
  const statement = parseEvidence(source);
  const expected = signature(statement);
  return nodes(root, (n) => n.kind === statement.kind && signature(n) === expected).length > 0;
};

function property(object, name) {
  const n = unwrap(object);
  if (!n || !ts.isObjectLiteralExpression(n)) return null;
  const props = n.properties.filter((p) => p.name && (ident(p.name) ?? string(p.name)) === name);
  if (props.length !== 1) return null;
  return ts.isPropertyAssignment(props[0]) ? props[0].initializer
    : ts.isShorthandPropertyAssignment(props[0]) ? props[0].name : null;
}

function importedFrom(info, local, exported, file, reader) {
  const imp = info?.imports.get(local);
  return imp?.name === exported && resolveImport(imp.spec, info.file, reader) === file;
}

function namedFunction(info, name) {
  return info?.sf.statements.find((n) => ts.isFunctionDeclaration(n) && ident(n.name) === name);
}

function oneJsx(root, name) {
  const elements = nodes(root, (n) => (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) &&
    n.tagName.getText() === name);
  return elements.length === 1 ? elements[0] : null;
}

function readFilterEditor(ctx) {
  const { chips, filters, editor, host, options } = ctx.m.readFilterRenderer;
  const read = (file) => analyseFile(file, ctx.reader, ctx.memo);
  const shared = read(chips);
  const filtersInfo = read(filters);
  const editors = read(editor);
  const component = stripWrapperCall(shared?.comps.get('ListFilterChips'));
  const jsx = oneJsx(component, 'Filters');
  const attrs = jsx && jsxAttrs(jsx);
  const map = unwrap(returned(namedFunction(shared, 'listFilterFields')?.body));
  const callback = map && ts.isCallExpression(map) && map.arguments[0];
  const field = unwrap(returned(callback?.body));
  const operators = unwrap(property(field, 'operators'));
  if (!jsx || !importedFrom(shared, 'Filters', 'Filters', filters, ctx.reader) || attrs.__spread || attrs.editors ||
      !matchesExpression(attrs.fields?.expression, 'fields') ||
      !hasStatement(component.body, 'const fields = useMemo(() => listFilterFields(defs, t), [defs, t]);') ||
      !matchesExpression(map?.expression, 'defs.map') ||
      !field || !ts.isObjectLiteralExpression(field) || field.properties.some((p) => !ts.isPropertyAssignment(p) ||
        ts.isComputedPropertyName(p.name)) ||
      !matchesExpression(property(field, 'id'), 'def.key') ||
      !matchesExpression(property(field, 'type'), "'select'") ||
      !matchesExpression(property(field, 'options'), 'def.options ?? []') ||
      !operators || !ts.isArrayLiteralExpression(operators) || operators.elements.length !== 1 ||
      !matchesExpression(property(operators.elements[0], 'arity'), "'one'")) return null;
  const override = property(field, 'editor');
  if (override && string(unwrap(override)) !== 'select') return null;

  const root = namedFunction(filtersInfo, 'Filters');
  const registry = editors?.consts.get('DEFAULT_FILTER_EDITORS')?.init;
  const select = oneJsx(namedFunction(editors, 'FilterSelectEditor'), 'OptionEditor');
  const optionEditor = namedFunction(editors, 'OptionEditor');
  const menu = oneJsx(optionEditor, 'FilterMenu');
  const menuProps = menu && jsxAttrs(menu);
  const list = namedFunction(editors, 'FilterMenu');
  const hostInfo = read(host);
  const hostFunction = namedFunction(hostInfo, 'FilterValueEditor');
  const optionService = namedFunction(editors, 'useFilterOptions');
  if (!importedFrom(filtersInfo, 'DEFAULT_FILTER_EDITORS', 'DEFAULT_FILTER_EDITORS', editor, ctx.reader) ||
      !importedFrom(filtersInfo, 'resolveFilterEditor', 'resolveFilterEditor', editor, ctx.reader) ||
      !hasExpression(root, '({ ...DEFAULT_FILTER_EDITORS, ...editorsProp })') ||
      !hasExpression(root, 'resolveFilterEditor(field, operator, editors)') ||
      !hasStatement(namedFunction(editors, 'resolveFilterEditor')?.body, 'return editors[field.type ?? "text"] ?? editors.text;') ||
      !matchesExpression(property(registry, 'select'), 'FilterSelectEditor') ||
      !select || !matchesExpression(jsxAttrs(select).multiple?.expression, 'false') || !jsxAttrs(select).__spread ||
      !hostFunction || !hasExpression(hostFunction, 'actions.resolveEditor(field, operator)') ||
      !importedFrom(hostInfo, 'useFilterOptions', 'useFilterOptions', editor, ctx.reader) ||
      !hasStatement(hostFunction.body, 'const options = useFilterOptions<V, O>(field, open);') ||
      !hasExpression(hostFunction, 'React.createElement(editor, editorProps)') ||
      !menuProps || menuProps.__spread || !matchesExpression(menuProps.items?.expression, 'options.items') ||
      !matchesExpression(menuProps.onQueryChange?.expression, 'options.setQuery') ||
      !oneJsx(list, 'CascaderInput') || !hasExpression(list, '!searchable && "sr-only"') ||
      !hasExpression(list, 'onSelectionChange(value ? [value] : [])') ||
      !importedFrom(editors, 'filterFilterOptions', 'filterFilterOptions', options, ctx.reader) ||
      !hasStatement(optionService?.body, 'const staticOptions = field?.options;') ||
      !hasExpression(optionService, 'filterFilterOptions(staticOptions ?? [], normalizedQuery)') ||
      !hasExpression(namedFunction(read(options), 'filterFilterOptions'), 'foldFilterText(option.label).includes(normalizedQuery)')) return null;
  const selected = menuProps.onSelectionChange?.expression;
  const wire = matchesExpression(attrs.onQueryChange?.expression, '(next) => { setLocalQuery(next); onChange(valuesFromFilterQuery(defs, next)); }') &&
    hasStatement(namedFunction(shared, 'valuesFromFilterQuery')?.body, 'const value = entry.value;') &&
    hasExpression(hostFunction, 'actions.updateRule(rule.id, { value: (next === undefined ? draft : next) as V })') &&
    hasStatement(selected, 'const values = applyFilterExclusiveSelection(raw, selected, (value) => Boolean(options.resolve(value)?.exclusive));') &&
    hasStatement(selected, 'const next = values[0];') && hasExpression(selected, 'commit(next as V)') &&
    nodes(list, (p) => ts.isPropertyAssignment(p) && ident(p.name) === 'value' &&
      matchesExpression(p.initializer, 'item.value')).length > 0;
  return { field, menuProps, wire };
}

// A configured select only knows its search setting after the field and editor are resolved.
function filterSearchSetting(field, menu, configuration) {
  const declared = property(configuration, 'searchable');
  const forwarded = property(field, 'searchable');
  const positive = (expr) => matchesExpression(expr, 'true');
  const negative = (expr) => matchesExpression(expr, 'false');
  const known = (expr) => positive(expr) || negative(expr);
  if (declared && (!known(declared) || !matchesExpression(forwarded, 'def.searchable'))) return null;
  const override = matchesExpression(forwarded, 'def.searchable') ? declared : forwarded;
  if (override && !known(override)) return null;
  const enabled = menu.searchable?.expression;
  if (known(enabled)) return positive(enabled);
  if (matchesExpression(enabled, 'field.searchable ?? true')) return !negative(override);
  if (matchesExpression(enabled, 'field.searchable ?? false')) return positive(override);
  return null;
}

function classifyReadFilter(binding, n, props, opt, info, ctx) {
  const expect = binding.readFilter;
  const renderer = ctx.m.readFilterRenderer;
  const data = { usage: 'read-filter', files: [...Object.values(renderer), expect.sourceFile] };
  const result = (status, rule, reason) => ({ ...data, status, rule, reason });
  if (!props.has('options') || !opt || (!opt.source && opt.unresolved)) {
    return result('unknown', 'filter-options-unresolved', 'the declared filter option source is missing or unresolved');
  }
  const defs = n.parent && ts.isArrayLiteralExpression(n.parent) && n.parent.parent?.parent;
  const rendered = defs && ts.isJsxAttribute(defs) && defs.name.getText() === 'defs' && defs.parent.parent;
  let slot = rendered && rendered.parent;
  while (slot && !ts.isJsxAttribute(slot)) slot = slot.parent;
  const listPage = slot?.parent?.parent;
  const owner = stripWrapperCall(info.comps.get(expect.owner));
  const insideOwner = owner && n.pos >= owner.pos && n.end <= owner.end;
  if (!rendered || !slot || slot.name.getText() !== 'filterBuilder' || !insideOwner ||
      !importedFrom(info, rendered.tagName.getText(), 'ListFilterChips', renderer.chips, ctx.reader) ||
      !importedFrom(info, listPage?.tagName?.getText(), 'ListPage', renderer.page, ctx.reader) ||
      n.properties.some((p) => !ts.isPropertyAssignment(p) || ts.isComputedPropertyName(p.name)) ||
      string(props.get('kind')) !== 'select' || props.has('editor')) {
    return result('advisory', 'filter-renderer-unresolved', 'the configuration is not linked to the supported shared filter slot');
  }
  if (!Object.hasOwn(ctx.memo, 'readFilterEditor')) ctx.memo.readFilterEditor = readFilterEditor(ctx);
  const shared = ctx.memo.readFilterEditor;
  const searched = shared && filterSearchSetting(shared.field, shared.menuProps, n);
  if (!shared || searched === null || jsxAttrs(rendered).__spread || jsxAttrs(rendered).editors) {
    return result('advisory', 'filter-renderer-unresolved', 'the configured filter editor or its search settings could not be proved');
  }
  if (!searched) return result('advisory', 'filter-search-disabled', 'the configured filter explicitly resolves to search off');

  // Choices loaded on demand: the declared loader takes the place of the list, and `optionFlow` proves its source and stored value.
  const loader = props.get('loadOptions');
  const sourced = expect.loadOptions
    ? matchesExpression(loader, expect.loadOptions) && matchesExpression(property(shared.field, 'loadOptions'), 'def.loadOptions') && expect.optionFlow?.length > 0
    : !loader && opt.source === expect.source;
  if (!sourced || !importedFrom(info, expect.source, expect.source, expect.sourceFile, ctx.reader) ||
      !hasStatement(owner.body, expect.sourceCall)) {
    return result('invalid', 'wrong-filter-source', 'the filter choices do not come from the declared read source');
  }
  const attrs = jsxAttrs(rendered);
  const writer = unwrap(attrs.onChange?.expression);
  const writeCall = writer && ts.isArrowFunction(writer) && unwrap(ts.isBlock(writer.body)
    ? writer.body.statements.filter(ts.isExpressionStatement).map((statement) => unwrap(statement.expression))
      .find((expression) => ts.isCallExpression(expression) && ident(expression.expression) === 'setFilters')
    : returned(writer.body));
  const next = writer && ts.isArrowFunction(writer) && ident(writer.parameters[0]?.name);
  const url = info.consts.get('values')?.init;
  const urlHook = url && ts.isCallExpression(url) && ident(url.expression);
  const urlFile = `${APP}/src/hooks/${urlHook}.ts`;
  const key = binding.key;
  const state = nodes(attrs.values?.expression, (p) => ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p));
  const valueWired = state.some((p) => ident(p.name) === key &&
    matchesExpression(ts.isPropertyAssignment(p) ? p.initializer : p.name, expect.local));
  if ((!expect.loadOptions && opt.valueKind !== expect.stores) || !matchesExpression(props.get('options'), expect.options) ||
      !(expect.optionFlow ?? []).every((statement) => hasStatement(owner.body, statement)) ||
      !['useUrlFilters', 'useDebouncedUrlFilters'].includes(urlHook) || !importedFrom(info, urlHook, urlHook, urlFile, ctx.reader) ||
      !literalChoices(unwrap(url.arguments[0]), false)?.includes(key) ||
      info.consts.get('setFilters')?.init !== url || !valueWired || !next ||
      !hasStatement(owner.body, `const ${expect.local} = values.${key};`) ||
      !writeCall || !ts.isCallExpression(writeCall) || ident(writeCall.expression) !== 'setFilters' ||
      !matchesExpression(property(writeCall.arguments[0], key), `${next}.${key} ?? ''`) ||
      !shared.wire || !expect.read.every((expr) => hasExpression(owner.body, expr))) {
    return result('invalid', 'wrong-filter-value', 'the option value does not match the declared URL filter and list read');
  }
  return { ...result('ok', 'searchable-read-filter', 'the shared editor searches the declared choices and passes the selected value to the list read'),
    entity: expect.entity, source: expect.source, stores: expect.stores, searchMode: 'local', files: [...data.files, urlFile] };
}

function verifyBoundedChoice(source, ctx) {
  const { reader, memo } = ctx;
  const hook = analyseFile(source.file, reader, memo);
  const catalog = analyseFile(source.catalog, reader, memo);
  const fn = hook?.sf.statements.find((n) => ts.isFunctionDeclaration(n) && ident(n.name) === source.hook);
  const output = unwrap(returned(fn?.body));
  const callback = output && ts.isCallExpression(output) && unwrap(output.arguments[0]);
  if (!importedFrom(hook, source.entries, source.entries, source.catalog, reader) ||
      !importedFrom(hook, source.groups, source.groups, source.catalog, reader) ||
      ident(output?.expression) !== 'useMemo' || hook?.imports.get('useMemo')?.spec !== 'react' ||
      !matchesExpression(fn?.parameters[1]?.initializer, source.groups) ||
      !matchesExpression(returned(callback?.body), source.options)) return null;
  const catalogueConst = (name) => {
    const declaration = catalog && variableIn(catalog.sf, name);
    return declaration && (declaration.parent.flags & ts.NodeFlags.Const) ? unwrap(declaration.initializer) : null;
  };
  const entries = catalogueConst(source.entries);
  const groupList = catalogueConst(source.groups);
  const groups = literalChoices(groupList, false);
  if (!groups?.length || groups.includes(null) || new Set(groups).size !== groups.length ||
      !entries || !ts.isArrayLiteralExpression(entries) || !entries.elements.length) return null;
  const keys = new Set();
  for (const entry of entries.elements) {
    if (!ts.isObjectLiteralExpression(entry) || entry.properties.some((p) => !ts.isPropertyAssignment(p) ||
        ts.isComputedPropertyName(p.name))) return null;
    const key = string(property(entry, 'key'));
    const tier = string(property(entry, 'tier'));
    if (!key || key.startsWith('__') || keys.has(key) || !groups.includes(tier)) return null;
    keys.add(key);
  }
  return groups;
}

function verifiedNativeChoices(source, ctx) {
  const barrel = analyseFile(source.control, ctx.reader, ctx.memo);
  const exported = barrel?.sf.statements.some((n) => ts.isExportDeclaration(n) && !n.exportClause &&
    string(n.moduleSpecifier) && resolveImport(n.moduleSpecifier.text, barrel.file, ctx.reader) === source.nativeSelect);
  if (!exported) return false;
  const select = analyseFile(source.nativeSelect, ctx.reader, ctx.memo)?.comps.get('SelectField');
  const options = nodes(select, (n) => ts.isCallExpression(n) && matchesExpression(n.expression, 'options.map'));
  if (options.length !== 1) return false;
  const cb = unwrap(options[0].arguments[0]);
  const option = opening(unwrap(returned(cb?.body)));
  let parent = options[0].parent;
  while (parent && !(ts.isJsxElement(parent) && parent.openingElement.tagName.getText() === 'select')) parent = parent.parent;
  const attrs = option && jsxAttrs(option);
  const native = parent && jsxAttrs(parent.openingElement);
  const row = ident(cb?.parameters?.[0]?.name);
  return row && option?.tagName.getText() === 'option' && !attrs.__spread &&
    matchesExpression(attrs.value?.expression, `${row}.value`) &&
    matchesExpression(attrs.disabled?.expression, `${row}.disabled`) &&
    matchesExpression(native?.onChange?.expression, '(e) => onChange(e.target.value)');
}

function classifyBoundedChoice(binding, r, attrs, info, ctx) {
  const { expect, boundedChoice } = binding;
  const source = ctx.m.boundedChoiceSources[boundedChoice];
  const data = { boundedChoice, choiceBinding: expect.owner + ':' + binding.key, tiers: expect.tiers,
    files: [source.file, source.catalog, source.nativeSelect] };
  const fail = (rule, reason) => ({ ...data, status: 'invalid', rule, reason });
  if (r.part !== 'SelectField' || r.def.kind !== 'native-select' || !r.files.includes(source.control) ||
      r.via.some((step) => step.startsWith('wrapper:')) || attrs.__spread) {
    return fail('wrong-bounded-choice-control', 'this field needs the governed select');
  }
  let call = constExpression(unwrap(attrs.options?.expression));
  if (expect.filter) {
    if (!matchesExpression(call, expect.filter)) return fail('wrong-bounded-choice-scope', 'the caller must preserve the option exclusion filter');
    const input = nodes(call, (n) => ident(n) === expect.input)[0];
    call = constExpression(input);
  }
  if (!call || !ts.isCallExpression(call) ||
      !importedFrom(info, ident(call.expression), source.hook, source.file, ctx.reader)) {
    return fail('wrong-bounded-choice-source', 'the choices must come from the declared option builder');
  }
  ctx.memo.boundedChoices ??= new Map();
  if (!ctx.memo.boundedChoices.has(boundedChoice)) ctx.memo.boundedChoices.set(boundedChoice, {
    tiers: verifyBoundedChoice(source, ctx), native: verifiedNativeChoices(source, ctx),
  });
  const proof = ctx.memo.boundedChoices.get(boundedChoice);
  if (!proof.native) return fail('wrong-bounded-choice-control', 'the select must forward option values and disabled headings');
  if (!proof.tiers) return fail('wrong-bounded-choice-source', 'the option builder must project catalogue keys with disabled headings');
  const tiers = call.arguments.length > 1 ? literalChoices(unwrap(call.arguments[1]), false) : proof.tiers;
  if (!tiers || tiers.length !== expect.tiers.length || !expect.tiers.every((tier) => tiers.includes(tier))) {
    return fail('wrong-bounded-choice-scope', 'the option builder must receive the caller’s declared tiers');
  }
  const owner = stripWrapperCall(info.comps.get(expect.owner));
  const value = attrs.value?.expression ?? (attrs.value?.literal != null ? parseExpression(JSON.stringify(attrs.value.literal)) : null);
  if (!matchesExpression(value, expect.value) || !matchesExpression(attrs.onChange?.expression, expect.writer) ||
      !(expect.flow ?? []).every((expr) => hasExpression(owner, expr))) {
    return fail('wrong-bounded-choice-value', 'the field must forward the catalogue key to its declared destination');
  }
  return { ...data, status: 'ok', rule: 'bounded-choice-stores-key', reason: 'governed choices from the declared catalogue and caller scope',
    source: source.hook, stores: 'key' };
}

function boundedContainer(bindings, r, attrs, info, m) {
  const binding = bindings.find((b) => b.expect.owner === r.wrapperName &&
    m.boundedChoiceSources[b.boundedChoice].hook === r.fixed?.source);
  if (!binding || Object.keys(attrs).some((key) => key !== '__spread')) return false;
  const params = stripWrapperCall(info.comps.get(r.wrapperName))?.parameters;
  if (!params || params.length !== 1 || !ts.isObjectBindingPattern(params[0].name)) return false;
  const props = params[0].name.elements;
  const fieldProps = new Set(['value', 'onChange', 'options', 'loadOptions', 'serverSearch']);
  return props.every((p) => !p.dotDotDotToken && !fieldProps.has((p.propertyName ?? p.name).getText()));
}

function verifyAssetSearch(asset, ctx) {
  const { reader, memo } = ctx;
  const { hook, repository, source } = asset;
  const files = [asset.file, asset.control, hook.file, repository.index, repository.file, source.file];
  const mismatch = (rule, reason) => ({ status: 'invalid', rule, reason, files });
  const read = (file) => analyseFile(file, reader, memo);
  const picker = read(asset.file);
  const component = stripWrapperCall(picker?.comps.get(asset.component));
  const el = opening(unwrap(returned(component?.body)));
  const tag = el?.tagName.getText();
  const attrs = el && jsxAttrs(el);
  const server = unwrap(attrs?.serverSearch?.expression);
  const wiring = { options: 'options', onQueryChange: 'search.onQueryChange', onOpenChange: 'search.onOpenChange',
    hasMore: 'search.hasMore', onLoadMore: 'search.onLoadMore' };
  if (!importedFrom(picker, tag, 'Combobox', asset.control, reader) || attrs.__spread || attrs.options || attrs.loadOptions ||
      !server || !ts.isObjectLiteralExpression(server) || server.properties.some(ts.isSpreadAssignment) ||
      !Object.entries(wiring).every(([key, expr]) => matchesExpression(property(server, key), expr))) {
    return mismatch('wrong-asset-search', 'the shared equipment field must use the Combobox server-search interface');
  }
  if (!importedFrom(picker, hook.name, hook.name, hook.file, reader) ||
      !hasStatement(component.body, `const search = ${hook.name}({ rentedOnly, excludeIds });`) ||
      !matchesExpression(attrs.required?.expression, 'required') ||
      !matchesExpression(attrs.clearable?.expression, '!required')) {
    return mismatch('wrong-asset-scope', 'the equipment picker must forward the rental and exclusion scope and preserve required choices');
  }
  const mapper = unwrap(picker.consts.get('toOption')?.init);
  const onChange = unwrap(attrs.onChange?.expression);
  if (!matchesExpression(property(returned(mapper?.body), 'value'), `${ident(mapper?.parameters?.[0]?.name)}.id`) ||
      !matchesExpression(attrs.value?.expression, 'value || null') ||
      !hasStatement(component.body, 'const options = useMemo(() => search.rows.map((r) => toOption(r, subRef.current?.(r))), [search.rows]);') ||
      !writesSelectedValue(onChange && ts.isArrowFunction(onChange) ? onChange : null, 'onChange', ['row'])) {
    return mismatch('wrong-asset-identity', 'the shared field must map an equipment row to its id and forward the selected id');
  }

  const hookInfo = read(hook.file);
  const hookBody = hookInfo?.sf.statements.find((n) => ts.isFunctionDeclaration(n) && ident(n.name) === hook.name)?.body;
  const query = hookBody && nodes(hookBody, (n) => ts.isVariableDeclaration(n) && ident(n.name) === 'q')[0]?.initializer;
  const queryOptions = query && ts.isCallExpression(query) ? query.arguments[0] : null;
  const queryFn = unwrap(property(queryOptions, 'queryFn'));
  const call = unwrap(returned(queryFn?.body));
  const input = call && ts.isCallExpression(call) ? unwrap(call.arguments[0]) : null;
  const repo = read(repository.file);
  const barrel = read(repository.index);
  const data = read(source.file);
  const dalBody = data?.sf.statements.find((n) => ts.isFunctionDeclaration(n) && ident(n.name) === source.method)?.body;
  const dalImport = repo?.sf.statements.find((n) => ts.isImportDeclaration(n) &&
    n.importClause?.namedBindings && ts.isNamespaceImport(n.importClause.namedBindings) &&
    ident(n.importClause.namedBindings.name) === 'dal');
  const repoForward = property(repo?.consts.get(repository.export)?.init, source.method);
  const equipmentRepo = property(barrel?.consts.get('repositories')?.init, 'equipment');
  if (hookInfo?.imports.get('useInfiniteQuery')?.spec !== '@tanstack/react-query' ||
      ident(query?.expression) !== 'useInfiniteQuery' ||
      !importedFrom(hookInfo, 'repositories', 'repositories', repository.index, reader) ||
      !matchesExpression(call?.expression, `repositories.equipment.${source.method}`) ||
      !matchesExpression(property(input, 'query'), 'search') || !matchesExpression(property(input, 'offset'), 'pageParam') ||
      !hasExpression(equipmentRepo, `import('./equipment').then((module) => module.${repository.export})`) ||
      !dalImport || resolveImport(string(dalImport.moduleSpecifier), repo.file, reader) !== source.file ||
      !matchesExpression(repoForward, `(input) => wrap(() => dal.${source.method}(input))`) ||
      !hasExpression(dalBody, `client.from('${source.table}').select(ASSET_PICKER_COLUMNS)`) ||
      !hasExpression(dalBody, 'q.order(\'code\', { ascending: true }).order(\'id\', { ascending: true }).range(input.offset, input.offset + ASSET_SEARCH_PAGE_SIZE)')) {
    return mismatch('wrong-asset-source', 'equipment options must come from the paged equipment register search');
  }
  const hookReturn = unwrap(returned(hookBody));
  const rowMemo = nodes(hookBody, (n) => ts.isVariableDeclaration(n) && ident(n.name) === 'rows')[0]?.initializer;
  if (!matchesExpression(property(hookReturn, 'rows'), 'rows') ||
      !matchesExpression(property(hookReturn, 'onQueryChange'), 'setTyped') ||
      !hasExpression(hookBody, 'setSearch(typed.trim())') ||
      !hasExpression(rowMemo, 'q.data?.pages.flatMap((p) => p.rows)') ||
      !matchesExpression(property(queryOptions, 'enabled'), 'Boolean(orgId) && open') ||
      !matchesExpression(property(queryOptions, 'queryKey'), "['equipment-assets', orgId, 'picker-search', scope.rentedOnly ? 'rented' : 'any', excludedKey, search]") ||
      !hasStatement(hookBody, "const excludedKey = [...new Set(scope.excludeIds ?? [])].sort().join(',');") ||
      !matchesExpression(input, "({ query: search, offset: pageParam, ...(scope.rentedOnly ? { ownership: 'rented' as const } : {}), ...(excludedKey ? { excludeIds: excludedKey.split(',') } : {}) })") ||
      !hasStatement(dalBody, `let q = client.from('${source.table}').select(ASSET_PICKER_COLUMNS).is('archived_at', null);`) ||
      !hasStatement(dalBody, "if (input.ownership) q = q.eq('ownership', input.ownership);") ||
      !hasStatement(dalBody, 'const excluded = [...new Set(input.excludeIds ?? [])].slice(0, LIST_LIMIT);') ||
      !hasStatement(dalBody, "if (excluded.length > 0) q = q.not('id', 'in', `(${excluded.join(',')})`);")) {
    return mismatch('wrong-asset-scope', 'the equipment search must retain live, rented and excluded-ID eligibility through pagination');
  }
  return { status: 'ok', rule: 'asset-search-stores-id', reason: 'server-searched equipment register with scoped ID choices',
    source: hook.name, entity: 'equipmentAsset', stores: 'id', searchMode: 'server', files };
}

function classifyAssetPicker(binding, r, attrs, info, ctx) {
  const asset = ctx.m.assetPicker;
  const scope = binding.assetPicker;
  const expect = binding.expect;
  const shared = scope === 'shared';
  const data = { assetPicker: asset.component, assetPickerKey: binding.key, scope };
  const fail = (rule, reason) => ({ ...data, status: 'invalid', rule, reason });
  const wrappers = r.via.filter((step) => step.startsWith('wrapper:'));
  if (r.part !== 'Combobox' || r.def.kind !== 'search-select' || !ctx.inside(expect.owner) ||
      (!shared && !(r.files.includes(asset.file) && wrappers.length === 1 && wrappers[0] === `wrapper:${asset.component}`))) {
    return fail('wrong-asset-control', 'this field must use the shared searchable equipment control');
  }
  if (!shared) {
    const owner = stripWrapperCall(info.comps.get(expect.owner));
    const flagsMatch = ['required', 'rentedOnly'].every((key) => expect[key]
      ? attrs[key]?.text === 'true' || matchesExpression(attrs[key]?.expression, 'true')
      : !attrs[key]);
    const scopeMatches = expect.excludeIds
      ? matchesExpression(attrs.excludeIds?.expression, expect.excludeIds) : !attrs.excludeIds;
    const module = attrs.module?.literal ?? string(unwrap(attrs.module?.expression));
    if (attrs.__spread || module !== expect.module || !flagsMatch || !scopeMatches ||
        !(expect.scopeFlow ?? []).every((statement) => hasStatement(owner, statement))) {
      return fail('wrong-asset-scope', 'the caller must retain its equipment selection scope');
    }
    const destination = expect.destination;
    const sinkMatches = !destination || nodes(owner, (n) => ts.isVariableDeclaration(n) &&
      ident(n.name) === destination.variable && n.type?.getText() === destination.type &&
      n.initializer && ts.isConditionalExpression(n.initializer) &&
      matchesExpression(property(n.initializer.whenFalse, destination.key), destination.value)).length === 1;
    if (!matchesExpression(attrs.value?.expression, expect.value) || !matchesExpression(attrs.onChange?.expression, expect.onChange) ||
        !expect.flow.every((expr) => hasExpression(owner, expr)) || !sinkMatches) {
      return fail('wrong-asset-identity', 'the caller must preserve the chosen equipment id through its read or write');
    }
  }
  ctx.memo.assetSearch ??= verifyAssetSearch(asset, ctx);
  return { ...data, ...ctx.memo.assetSearch };
}

function classifyUse(use, m) {
  const { def, attrs, keys, fixed, opt } = use;
  const id = (reason, status, rule, extra = {}) => ({ status, rule, reason, ...extra });
  const keyMeanings = keys.map((k) => m.keyMeaning.get(k.toLowerCase())).filter(Boolean);
  const readOnly = Boolean(attrs.readOnly || attrs.disabled);
  const kind = def.kind;
  const declared = use.declared;

  // a declared expectation for this exact use is checked first and fails on mismatch
  if (declared?.expect) {
    const x = declared.expect;
    const ent = opt?.entity ?? fixed?.entity ?? def.entity ?? null;
    if (x.entity && ent && ent !== x.entity) return id(`stores ${ent}, declared ${x.entity}`, 'invalid', 'wrong-source', { entity: ent, expected: x });
    if (x.sources && opt?.source && !x.sources.includes(opt.source)) return id(`options from ${opt.source}, declared ${x.sources.join(' or ')}`, 'invalid', 'wrong-source', { entity: ent, expected: x });
    if (x.stores && (opt?.valueKind ?? fixed?.valueKind) && x.stores !== (opt?.valueKind ?? fixed?.valueKind) && (opt?.valueKind ?? fixed?.valueKind) !== 'unknown') return id(`stores ${opt?.valueKind ?? fixed?.valueKind}, declared ${x.stores}`, 'invalid', 'label-saved-as-id', { entity: ent, expected: x });
    if (x.currencyFrom && !use.elementText.includes(x.currencyFrom)) return id(`currency is not taken from ${x.currencyFrom}`, 'invalid', 'wrong-currency', { expected: x });
  }

  if (kind === 'external-reference') return id('external document or record reference', 'ok', 'declared-external');
  if (['date', 'time', 'month'].includes(kind)) return id(`${kind} value`, 'ok', 'not-a-record-choice');
  if (kind === 'number') {
    const cur = keyMeanings.find((k) => k.type === 'currency');
    return cur ? id('a number stored under a currency key', 'advisory', 'currency-as-number') : id('numeric amount or quantity', 'ok', 'numeric');
  }

  if (kind === 'free-text' || kind === 'narrative') {
    const cur = keyMeanings.find((k) => k.type === 'currency');
    if (cur) return readOnly ? id('currency shown read-only', 'ok', 'readonly-currency') : id('currency typed as free text; it comes from its governing record', 'invalid', 'free-currency');
    const code = keyMeanings.find((k) => k.type === 'entity-code' || k.type === 'entity-id');
    if (code && kind === 'free-text') return readOnly ? id(`${code.entity} identity shown read-only`, 'ok', 'readonly-identity') : id(`typed ${code.entity} ${code.type === 'entity-code' ? 'code' : 'id'} used as an identity; choose the record from a search`, 'invalid', 'typed-internal-code', { entity: code.entity });
    if (keyMeanings.some((k) => k.type === 'narrative')) return id('narrative text', 'ok', 'narrative');
    if (kind === 'narrative') return id('narrative text area', 'ok', 'narrative');
    if (keyMeanings.some((k) => k.type === 'external')) return id('external reference text', 'ok', 'external-reference-text');
    if (keyMeanings.some((k) => k.type === 'numeric')) return id('an amount, quantity or time typed as text', 'ok', 'numeric-text');
    // a binding declared as legitimate free text, with its reason (a column that is plain text in the schema, an external title)
    if (declared?.freeText) return id(declared.reason ?? 'declared free text', 'ok', 'declared-free-text');
    const bounded = keyMeanings.find((k) => k.type === 'bounded');
    if (bounded) return readOnly ? id('bounded value shown read-only', 'ok', 'readonly-bounded') : id('a bounded choice typed as free text', 'advisory', 'bounded-as-free-text');
    return id(keys.length ? `free text under ${keys.join('/')} is not declared` : 'free text with no resolvable key', 'unknown', 'unclassified-free-text');
  }

  // select and search controls
  const t = fixed ?? opt;
  if (t?.derived) {
    // the entity was inferred through a helper function, so a mismatch is advisory, never a failure
    const r = classifyUse({ ...use, opt: t.derived ? { ...t, derived: undefined } : t, fixed: null }, m);
    return r.status === 'invalid' ? { ...r, status: 'advisory', rule: `derived-${r.rule}`, reason: `${r.reason} (through ${t.derived}())` } : { ...r, reason: `${r.reason} (through ${t.derived}())` };
  }
  const ownDef = def.entity ? { entity: def.entity, valueKind: def.stores ?? null } : null;
  const entity = t?.entity ?? ownDef?.entity ?? null;
  const valueKind = t?.valueKind ?? ownDef?.valueKind ?? null;
  const keyEntity = keyMeanings.find((k) => k.type === 'entity-id')?.entity ?? null;
  const keyIsCurrency = keyMeanings.some((k) => k.type === 'currency');

  if (keyIsCurrency && !readOnly) {
    // a currency choice must list the governed currencies; an options list of records is a wrong source
    if (entity) return id(`currency stored from a ${entity} list`, 'invalid', 'wrong-source', { entity });
    return id('currency choice: its governed list was not resolved', 'unknown', 'currency-choice-unresolved');
  }
  if (t?.literal) return id('bounded literal choices', 'ok', 'bounded-literal', { literals: t.literalValues });
  // A declared source: the options cannot be traced through the code (a caller's prop, a helper), so the binding names what they hold and why.
  // The declaration is checked against the stored key, and it never turns a mismatch into a pass.
  if (!entity && declared?.resolves && declared.reason) {
    const r = declared.resolves;
    if (keyEntity && keyEntity !== r.entity) return id(`stored under a ${keyEntity} key but declared ${r.entity} options`, 'invalid', 'wrong-source', { entity: r.entity, keyEntity });
    return id(`declared ${r.entity} ${r.stores ?? 'id'}: ${declared.reason}`, 'ok', 'declared-source', { entity: r.entity });
  }
  if (!entity) {
    if (t?.unresolved) return id(`options not resolved: ${t.unresolved}`, 'unknown', 'options-unresolved');
    return id('options source not found', 'unknown', 'options-unresolved');
  }
  if (valueKind === 'label') return id(`the option stores its label (${t?.valueText ?? 'text'}), not the ${entity} id`, 'invalid', 'label-saved-as-id', { entity });
  if (keyEntity && keyEntity !== entity) return id(`stored under a ${keyEntity} key but the options are ${entity} records`, 'invalid', 'wrong-source', { entity, keyEntity });
  const ent = m.entities[entity];
  if (valueKind !== 'id' && !def.entity) return id(`${entity} options, but the stored value is not resolved (${t?.valueText ?? 'unknown'})`, 'unknown', 'stored-value-unresolved', { entity });
  if (kind === 'native-select' && ent?.growing) return id(`${entity} records in a native list that grows with the organisation; use a searchable picker`, 'advisory', 'growing-native-select', { entity });
  if (kind === 'config-select' && ent?.growing) return id('record choices grow with the organisation; the configuration does not establish the renderer or search mode', 'advisory', 'filter-renderer-unresolved', { entity });
  if ((kind === 'native-select' || kind === 'config-select') && ent && !ent.growing) return id(`${entity} list bounded by ${ent.boundedBy ?? 'its parent'}`, 'ok', 'bounded-by-parent', { entity });
  return id(`${entity} id from a searchable picker`, 'ok', 'search-picker-stores-id', { entity });
}

function isPreferenceMount(binding, ctx) {
  const { mount } = binding;
  const info = analyseFile(mount.file, ctx.reader, ctx.memo);
  const component = info?.comps.get(mount.export);
  if (!component) return false;
  const rendered = new Set(nodes(component, (n) => ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n))
    .map((el) => el.tagName.getText()));
  return nodes(component, (n) => ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) &&
    n.expression.name.text === 'then').some((call) => {
    const load = unwrap(call.expression.expression);
    const spec = load && ts.isCallExpression(load) && load.expression.kind === ts.SyntaxKind.ImportKeyword && string(load.arguments[0]);
    if (!spec || resolveImport(spec, info.file, ctx.reader) !== binding.file) return false;
    const callback = unwrap(call.arguments[0]);
    if (!callback || !ts.isArrowFunction(callback)) return false;
    const module = ident(callback.parameters[0]?.name);
    return Boolean(module && nodes(callback.body, (n) => ts.isCallExpression(n) &&
      rendered.has(info.setters.get(ident(n.expression)))).some((set) => {
      const factory = unwrap(set.arguments[0]);
      const target = factory && ts.isArrowFunction(factory) && unwrap(returned(factory.body));
      return target && ts.isPropertyAccessExpression(target) &&
        ident(target.expression) === module && target.name.text === mount.loads;
    }));
  });
}

// ---------------------------------------------------------------- scanning a file

export function scanFile(file, reader, m, memo, mounts = []) {
  const info = analyseFile(file, reader, memo);
  if (!info) return [];
  const ctxBase = { m, reader, memo };
  const choices = m.bindings.filter((b) => b.boundedChoice && b.file === file);
  const records = [];
  const stack = [];
  const visit = (n) => {
    const isFn = ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n);
    if (isFn) stack.push(n);
    if (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) {
      const tag = n.tagName.getText();
      const ctx = { ...ctxBase, isParam: (x) => stack.some((f) => paramSet(f)(x)),
        inside: (name) => stack.includes(stripWrapperCall(info.comps.get(name))) };
      const imp = info.imports.get(tag);
      for (const binding of m.preferences) {
        if (!binding.mount || !imp || ![binding.mount.export, binding.mount.loads].includes(imp.name)) continue;
        const direct = imp.name === binding.mount.loads;
        const target = direct ? binding.file : binding.mount.file;
        if (resolveImport(imp.spec, info.file, reader) !== target) continue;
        mounts.push({ binding, file, line: lineOf(info, n), tag, direct });
      }
      let r = null;
      if (tag === 'input') {
        const attrs0 = jsxAttrs(n);
        const type = attrs0.type?.literal ?? 'text';
        if (!m.nativeInputTypesNotText.includes(type)) r = resolveTag('input', info, ctx);
      } else if (!/^[a-z]/.test(tag) || tag === 'select' || tag === 'textarea') r = resolveTag(tag, info, ctx);
      if (r && r.via.some((v) => v.startsWith('wrapper:'))) {
        // a component that merely contains a control (a page, a table footer) is not that control: the use must feed it
        const a0 = jsxAttrs(n);
        if (!(a0.value || a0.onChange || a0.options || a0.loadOptions || a0.serverSearch || a0.__spread ||
            (r.def.kind === 'radio-group' && a0.onValueChange))) r = null;
      }
      if (r) {
        const attrs = jsxAttrs(n);
        const generated = (() => { for (let p = n.parent; p; p = p.parent) if (ts.isCallExpression(p) && ts.isPropertyAccessExpression(p.expression) && /^(map|flatMap)$/.test(p.expression.name.text)) return true; return false; })();
        const optExpr = attrs.options?.expression ?? attrs.loadOptions?.expression ?? attrs.serverSearch?.expression ?? null;
        const opt = optExpr ? traceOptions(optExpr, info, ctx) : (r.part === 'select' ? optionsFromChildren(n.parent, info, ctx) : null);
        const keys = storedKeys(attrs, info);
        const use = { part: r.part, def: r.def, attrs, keys, fixed: r.fixed && !optExpr ? r.fixed : (r.fixed && optExpr && opt?.unresolved === 'passed-in-by-caller' ? r.fixed : null), opt, elementText: n.parent && ts.isJsxElement(n.parent) ? n.parent.getText() : n.getText() };
        use.declared = lookupBinding(m, file, keys);
        const choice = choices.find((b) => keys.includes(b.key) && ctx.inside(b.expect.owner) &&
          (!b.expect.anchor || matchesExpression(attrs.value?.expression, b.expect.value) ||
            matchesExpression(attrs.onChange?.expression, b.expect.writer)));
        const c = choice ? classifyBoundedChoice(choice, r, attrs, info, ctx)
          : boundedContainer(choices, r, attrs, info, m)
            ? { status: 'unknown', rule: 'wrapper-not-control', reason: 'record container renders its own field',
              fieldOccurrence: 'container' }
          : use.declared?.preference ? classifyPreference(use.declared, r, n, attrs, info, ctx)
          : use.declared?.assetPicker ? classifyAssetPicker(use.declared, r, attrs, info, ctx)
          : m.assetPicker && r.files.includes(m.assetPicker.file) && r.via.includes(`wrapper:${m.assetPicker.component}`)
            ? { status: 'unknown', rule: 'unregistered-asset-picker', reason: 'the equipment picker has no declared scope and ID destination here' }
          : keys.some((key) => m.preferenceKeys.has(key))
            ? { status: 'unknown', rule: 'unregistered-preference', reason: 'preference field has no matching binding here' }
            : classifyUse(use, m);
        const files = new Set([file, ...r.files, ...(opt?.files ?? []), ...(r.fixed?.files ?? []), ...(c.files ?? [])]);
        records.push({
          file, line: lineOf(info, n), component: tag, part: r.part, via: [...(generated || c.generated ? ['generated'] : []), ...r.via],
          control: r.def.kind, keys, entity: c.entity ?? opt?.entity ?? r.fixed?.entity ?? r.def.entity ?? null,
          source: c.source ?? opt?.source ?? r.fixed?.source ?? null, stores: c.stores ?? (c.values ? 'literal' : opt?.valueKind ?? r.fixed?.valueKind ?? r.def.stores ?? null),
          status: c.status, rule: c.rule, reason: c.reason, dependsOn: [...files].sort(),
          ...(c.preference && { preference: c.preference, preferenceKey: c.preferenceKey, values: c.values ?? null }),
          ...(c.assetPicker && { assetPicker: c.assetPicker, assetPickerKey: c.assetPickerKey, scope: c.scope, searchMode: c.searchMode ?? null }),
          ...(c.boundedChoice && { boundedChoice: c.boundedChoice, choiceBinding: c.choiceBinding, tiers: c.tiers }),
          ...(c.fieldOccurrence && { fieldOccurrence: c.fieldOccurrence }),
        });
      }
    }
    // controls declared by configuration: { key, kind: 'select', options }
    if (ts.isObjectLiteralExpression(n)) {
      const props = new Map(n.properties.filter(ts.isPropertyAssignment).map((p) => [p.name.getText().replace(/['"]/g, ''), p.initializer]));
      const kindProp = props.get('kind') ?? props.get('type');
      const kindText = kindProp && ts.isStringLiteral(kindProp) ? kindProp.text : null;
      const key = string(props.get('key'));
      const readFilter = key && m.bindings.find((b) => b.file === file && b.key === key && b.readFilter);
      const fieldConfig = kindText && /^(select|multiselect|text|number|string)$/.test(kindText) &&
        (props.has('options') || kindText === 'text' || kindText === 'string');
      if (!props.has('cell') && !props.has('header') && !props.has('accessorKey') && key && (fieldConfig || readFilter)) {
        const ctx = { ...ctxBase, isParam: (x) => stack.some((f) => paramSet(f)(x)) };
        const isSelect = Boolean(readFilter || (kindText && /select/.test(kindText)));
        const opt = props.has('options') ? traceOptions(props.get('options'), info, ctx) : null;
        const def = { kind: isSelect ? 'config-select' : 'free-text' };
        const keys = [lowerFirst(key)];
        const use = { part: 'config', def, attrs: {}, keys, fixed: null, opt, elementText: n.getText(), declared: lookupBinding(m, file, keys) };
        const preference = m.preferences.find((b) => keys.includes(b.key));
        const c = readFilter ? classifyReadFilter(readFilter, n, props, opt, info, ctx)
          : preference
          ? { status: 'unknown', rule: 'unregistered-preference', reason: 'configured preference field has no matching binding' }
          : classifyUse(use, m);
        records.push({ file, line: lineOf(info, n), component: `config:${key}`, part: 'config', via: ['config'], control: isSelect ? 'config-select' : 'config-text', keys,
          entity: c.entity ?? opt?.entity ?? null, source: c.source ?? opt?.source ?? null, stores: c.stores ?? opt?.valueKind ?? null,
          status: c.status, rule: c.rule, reason: c.reason, dependsOn: [...new Set([file, ...(opt?.files ?? []), ...(c.files ?? [])])].sort(),
          ...(c.usage && { usage: c.usage, searchMode: c.searchMode ?? null }) });
      }
    }
    ts.forEachChild(n, visit);
    if (isFn) stack.pop();
  };
  visit(info.sf);
  return records;
}

// ---------------------------------------------------------------- whole run

function listFiles(reader, roots = SCAN_ROOTS, ext = /\.tsx$/) {
  const out = [];
  const walk = (dir) => {
    const abs = join(reader.root, dir);
    if (!existsSync(abs)) return;
    if (statSync(abs).isFile()) {
      if (ext.test(dir) && !SKIP.test(dir)) out.push(dir);
      return;
    }
    for (const name of readdirSync(abs)) {
      const rel = `${dir}/${name}`;
      if (SKIP.test(rel)) continue;
      const st = statSync(join(reader.root, rel));
      if (st.isDirectory()) walk(rel);
      else if (ext.test(name)) out.push(rel);
    }
  };
  for (const r of roots) walk(r);
  return out;
}

/** Cheap import graph (regex, no parse) used to find the consumers of a changed file. */
function importGraph(files, reader) {
  const reverse = new Map();
  const re = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const f of files) {
    const text = reader.read(f);
    if (!text) continue;
    for (const mm of text.matchAll(re)) {
      const target = resolveImport(mm[1] ?? mm[2], f, reader);
      if (target) { if (!reverse.has(target)) reverse.set(target, new Set()); reverse.get(target).add(f); }
    }
  }
  return reverse;
}

/** Third-party packages a file imports (bare specifiers). */
export const importedPackages = (text) => new Set([...text.matchAll(/(?:from|import)\s*['"]((?:@[^/'"]+\/)?[^'"./@][^'"]*|@[^/'"]+\/[^'"]+)['"]/g)].map((x) => x[1].split('/').slice(0, x[1].startsWith('@') ? 2 : 1).join('/')));
/** Packages the new text imports that the old text did not: the first sign of a heavier opening path (bytes are measured by the central route comparison, #3576). */
export const addedPackages = (before, after) => { const b = importedPackages(before); return [...importedPackages(after)].filter((x) => !b.has(x)); };

const CONTROLISH = /<(SelectField|Combobox|TextField|TextArea|NumberField|DateField|TimeField|MonthField|select|input|textarea)\b|Picker|SearchField|Select\b|Combobox|RadioGroup|kind:\s*'select'/;

export function run({ reader = makeReader(), meanings = loadMeanings(), files = null, changed = null, roots = SCAN_ROOTS } = {}) {
  const t0 = performance.now();
  const memo = { files: new Map(), wrappers: new Map() };
  const all = files ?? listFiles(reader, roots);
  const result = { schema: 'field-bindings/v1', revision: git(['rev-parse', reader.rev ?? 'HEAD']).stdout.trim(), mode: changed ? 'incremental' : 'full', changed: changed ?? [], affected: [], records: [], counts: {}, importDelta: [], timing: {} };
  let scan = all;
  if (changed) {
    const t1 = performance.now();
    const universe = listFiles(reader, roots);
    // the import graph also covers hooks, helpers and barrel files, which the scan itself does not read for controls
    const reverse = importGraph(listFiles(reader, roots === SCAN_ROOTS ? [`${APP}/pages`, `${APP}/src`, `${APP}/App.tsx`, `${APP}/appRoutes.tsx`] : roots, /\.tsx?$/), reader);
    const touched = new Set(changed.filter((f) => /\.(tsx?|json|mjs)$/.test(f)));
    const sharedFiles = new Set([...meanings.preferences.flatMap((b) => b.mount ? [b.mount.file] : []),
      ...Object.values(meanings.readFilterRenderer ?? {})]);
    const affected = new Map();
    const queue = [];
    for (const f of touched) { affected.set(f, { file: f, reason: 'changed', via: [] }); queue.push([f, 0, []]); }
    // a declared control part, the declaration data or this checker changes the meaning of every use: scan everything
    const declChanged = [...touched].some((f) => f === 'scripts/field-meanings.json' || f === 'scripts/check-field-bindings.mjs');
    result.truncated = [];
    while (queue.length) {
      const [f, d, path] = queue.shift();
      if (d >= 4) continue;
      const importers = reverse.get(f);
      if (!importers) continue;
      const text = reader.read(f) ?? '';
      // expand through shared parts, wrappers and hooks; stop at leaf screens and very wide utilities
      const barrel = /^\s*export\s+(\*|\{[^}]*\})\s+from\s/m.test(text) && !/\b(const|function|class)\b/.test(text);
      const expand = d === 0 || barrel || sharedFiles.has(f) || CONTROLISH.test(text) || /\/hooks\/|\/lib\/db\//.test(f);
      if (expand && importers.size > 80) { result.truncated.push(f); continue; }
      if (!expand) continue;
      for (const imp of importers) {
        if (!affected.has(imp)) { affected.set(imp, { file: imp, reason: 'consumer-of-changed', via: [...path, f] }); queue.push([imp, d + 1, [...path, f]]); }
      }
    }
    // a widely imported file (more than 80 consumers) cannot be traced cheaply: say so and scan everything
    result.fallbackFull = declChanged || result.truncated.length > 0;
    scan = result.fallbackFull ? universe : [...affected.keys()].filter((f) => /\.tsx$/.test(f) && !SKIP.test(f) && reader.exists(f));
    result.affected = [...affected.values()];
    result.timing.graphMs = Math.round(performance.now() - t1);
    // an import a changed file adds that the base did not have: the first sign of a heavier opening path
    for (const f of touched) {
      if (!/\.tsx?$/.test(f)) continue;
      const now = reader.read(f) ?? '';
      const before = git(['show', `HEAD:${f}`]).stdout ?? '';
      const added = addedPackages(before, now);
      if (added.length) result.importDelta.push({ file: f, addedPackages: added });
    }
  }
  const t2 = performance.now();
  result.errors = [];
  memo.undeclared = new Map();
  const mounts = [];
  const scanned = new Map();
  const scanOne = (file) => {
    if (scanned.has(file)) return scanned.get(file);
    let records = [];
    // one file the check cannot read must never hide the rest, and never count as valid
    try { records = scanFile(file, reader, meanings, memo, mounts); }
    catch (err) { result.errors.push({ file, error: String(err?.message ?? err).slice(0, 200) }); }
    scanned.set(file, records);
    return records;
  };
  for (const file of scan) result.records.push(...scanOne(file));
  result.staleBindings = [];
  for (const binding of meanings.bindings.filter((b) => b.boundedChoice)) {
    if (!scanned.has(binding.file) && !changed?.includes(binding.file) && (files || changed || roots !== SCAN_ROOTS)) continue;
    const key = binding.expect.owner + ':' + binding.key;
    const matches = scanOne(binding.file).filter((r) => r.choiceBinding === key);
    if (!matches.length) result.staleBindings.push({ file: binding.file, key: binding.key, boundedChoice: binding.boundedChoice });
    if (matches.length > 1) for (const match of matches) {
      match.status = 'invalid';
      match.rule = 'ambiguous-bounded-choice';
      match.reason = `multiple controls match ${binding.key} in ${binding.expect.owner}`;
    }
  }
  for (const binding of meanings.bindings.filter((b) => b.assetPicker)) {
    if (!scanned.has(binding.file) && !changed?.includes(binding.file) && (files || changed || roots !== SCAN_ROOTS)) continue;
    const matches = scanOne(binding.file).filter((r) => r.assetPickerKey === binding.key);
    if (!matches.length) result.staleBindings.push({ file: binding.file, key: binding.key, scope: binding.assetPicker });
    if (matches.length > 1) for (const match of matches) {
      match.status = 'invalid';
      match.rule = 'ambiguous-asset-picker';
      match.reason = `multiple controls match ${binding.key} in this file`;
    }
  }
  const definitions = new Map();
  const mountChecks = new Map();
  for (const binding of meanings.preferences) {
    const mounted = mounts.some((m) => m.binding === binding);
    if (!scanned.has(binding.file) && !mounted && !changed?.includes(binding.file)) continue;
    const matches = scanOne(binding.file).filter((r) => r.preferenceKey === binding.key);
    if (matches.length === 1) definitions.set(binding, matches[0]);
    if (!matches.length) result.staleBindings.push({ file: binding.file, key: binding.key, preference: binding.preference });
    if (matches.length > 1) for (const match of matches) {
      match.status = 'invalid';
      match.rule = 'ambiguous-preference-binding';
      match.reason = `multiple controls match ${binding.key} in this file`;
    }
    if (mounted) mountChecks.set(binding, isPreferenceMount(binding, { reader, memo }));
  }
  for (const { binding, file, line, tag, direct } of mounts) {
    const shared = definitions.get(binding);
    const proved = shared && (direct || mountChecks.get(binding));
    const wrapper = direct ? [] : [binding.mount.file];
    result.records.push({
      ...shared, file, line, component: tag, preference: binding.preference, preferenceKey: binding.key,
      part: shared?.part ?? null, control: shared?.control ?? null, keys: shared?.keys ?? [binding.key],
      source: proved ? shared.source : null, stores: proved ? shared.stores : null, values: proved ? shared.values : null,
      via: [direct ? `consumer:${binding.mount.loads}` : `wrapper:${binding.mount.export}`, ...(shared?.via ?? [])], definitionFile: binding.file,
      status: proved ? shared.status : 'unknown',
      rule: proved ? shared.rule : 'preference-mount-unresolved',
      reason: proved ? shared.reason : `the mount could not be linked to one current ${binding.preference} control`,
      dependsOn: [...new Set([file, ...wrapper, binding.file, ...(shared?.dependsOn ?? [])])].sort(),
    });
  }
  result.timing.scanMs = Math.round(performance.now() - t2);
  result.timing.totalMs = Math.round(performance.now() - t0);
  result.timing.filesScanned = scan.length;
  result.records.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const counts = { ok: 0, invalid: 0, advisory: 0, unknown: 0 };
  for (const r of result.records) counts[r.status] += 1;
  result.counts = counts;
  result.undeclaredSources = Object.fromEntries([...memo.undeclared.entries()].sort((a, b) => b[1] - a[1]));
  // group by owning area (no CODEOWNERS file: the screen folder is the owner)
  const owner = (f) => f.split('/').slice(1, f.includes('/src/components/') ? 4 : 3).join('/');
  result.byOwner = {};
  for (const r of result.records) if (r.status !== 'ok') { (result.byOwner[owner(r.file)] ??= []).push(`${r.file}:${r.line}`); }
  if (changed) result.affectedRecords = result.records.filter((r) => r.dependsOn.some((d) => changed.includes(d))).map((r) => `${r.file}:${r.line}`);
  result.affectedFiles = [...new Set(result.records.filter((r) => r.status !== 'ok').map((r) => r.file))].sort();
  return result;
}

// ---------------------------------------------------------------- self-test (fixtures)

const FIXTURE_DIR = 'scripts/field-bindings-fixtures';

export function selfTest() {
  const manifest = JSON.parse(readFileSync(join(REPO, FIXTURE_DIR, 'expected.json'), 'utf8'));
  const m = loadMeanings(join(REPO, FIXTURE_DIR, manifest.meanings ?? '../field-meanings.json'));
  const reader = makeReader();
  const failures = [];
  for (const [file, expects] of Object.entries(manifest.fixtures)) {
    const res = run({ reader, meanings: m, files: [`${FIXTURE_DIR}/${file}`] });
    for (const x of expects) {
      const hit = res.records.find((r) => r.component === x.component && (x.line === undefined || r.line === x.line) && (!x.key || r.keys.includes(x.key)));
      if (!hit) failures.push(`${file}: no record for ${x.component}${x.key ? ` (${x.key})` : ''}`);
      else if (hit.status !== x.status || (x.rule && hit.rule !== x.rule)) failures.push(`${file}: ${x.component}${x.key ? ` (${x.key})` : ''} expected ${x.status}/${x.rule ?? '*'} got ${hit.status}/${hit.rule}: ${hit.reason}`);
    }
    const code = res.counts.invalid > 0 ? 1 : 0;
    if (code !== manifest.exit[file]) failures.push(`${file}: expected exit ${manifest.exit[file]} got ${code}`);
  }
  return failures;
}

function main(argv) {
  const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
  if (argv.includes('--self-test')) {
    const failures = selfTest();
    if (failures.length) { console.error(`check-field-bindings self-test FAILED:\n  ${failures.join('\n  ')}`); return 1; }
    console.log('check-field-bindings self-test passed');
    if (argv.length === 1) return 0;
  }
  const reader = makeReader(arg('--rev'));
  const meanings = loadMeanings(arg('--meanings') ?? undefined);
  let changed = null;
  const since = arg('--changed');
  if (arg('--changed-files')) changed = arg('--changed-files').split(',');
  else if (since) {
    const diff = git(['diff', '--name-only', since]).stdout.split('\n').filter(Boolean);
    const dirty = git(['status', '--porcelain']).stdout.split('\n').filter(Boolean).map((l) => l.slice(3));
    changed = [...new Set([...diff, ...dirty])];
  }
  const files = arg('--files') ? arg('--files').split(',') : null;
  const res = run({ reader, meanings, files, changed, roots: arg('--roots') ? arg('--roots').split(',') : undefined });
  if (arg('--json')) writeFileSync(arg('--json'), `${JSON.stringify(res, null, 1)}\n`);
  const quiet = argv.includes('--quiet');
  if (!quiet) {
    for (const r of res.records) if (r.status === 'invalid' || r.status === 'advisory') console.log(`${r.status.toUpperCase().padEnd(8)} ${r.file}:${r.line} ${r.component} [${r.rule}] ${r.reason}`);
  }
  for (const e of res.errors) console.log(`UNREAD   ${e.file}: ${e.error}`);
  for (const b of res.staleBindings) console.log(`STALE    ${b.file} [${b.key}] has no matching declared control`);
  console.log(`field bindings (${res.mode}, ${res.timing.filesScanned} files, ${res.timing.totalMs} ms): ${res.counts.invalid} invalid, ${res.counts.advisory} advisory, ${res.counts.unknown} unknown, ${res.counts.ok} ok`);
  if (argv.includes('--no-fail')) return 0;
  if (res.counts.invalid > 0 || res.staleBindings.length > 0) return 1;
  if (argv.includes('--strict') && res.counts.advisory > 0) return 1;
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
