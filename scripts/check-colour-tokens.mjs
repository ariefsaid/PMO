#!/usr/bin/env node
/**
 * The design token check. A component takes its colour, text size, radius and spacing from a token
 * (bg-primary, text-control, rounded-md, gap-2, hsl(var(--chart-1))), never from a value of its own.
 * This check counts, per file, the ways a value gets in: a hex literal, a raw palette class
 * (bg-red-500), an arbitrary colour value (bg-[#fff]), a one-off text size, radius or shadow
 * (text-[13px], rounded-[10px]), a one-off spacing value (p-[13px], gap-[0.7rem]), an inline
 * fontSize or borderRadius number, and a thick stripe on one side of a card (border-l-4).
 * A file may not go above its count in the baseline, and a new file starts at zero. Lower a count
 * by fixing the file, then run with --write.
 * An inline text colour of its own (style={{ color: 'hsl(0 72% 42%)' }}) fails outright, because it cannot follow dark mode.
 * It also checks pmo-portal/index.css: every highlight role (--hl-*) points at a colour scale step
 * (--scale-*) that exists, so a role never holds a colour of its own.
 *
 *   node scripts/check-colour-tokens.mjs            check against scripts/colour-tokens-baseline.json
 *   node scripts/check-colour-tokens.mjs --write    rewrite the baseline (only ever to lower it)
 *   node scripts/check-colour-tokens.mjs --self-test
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HUES = 'red|blue|green|yellow|amber|emerald|violet|purple|pink|orange|slate|gray|zinc|neutral|stone|sky|indigo|teal|cyan|rose|lime|fuchsia';
const PATTERNS = [
  // a hex literal in a string. Three digits count only with a letter in them, so an issue number (#903) is not a colour.
  /(?<=['"`(:\s])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|(?=[0-9]{0,2}[a-fA-F])[0-9a-fA-F]{3})\b(?!;)/g,
  new RegExp(`\\b(?:bg|text|border|ring|fill|stroke|from|to|via|outline|decoration|shadow)-(?:${HUES})-\\d{2,3}\\b`, 'g'),
  /\[(?:#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\((?!var\())/g, // an arbitrary value that is not a token  // a type size, radius or shadow written as a one-off value: text-[13px], rounded-[10px], shadow-[0_1px_2px...]
  /\b(?:text|rounded(?:-[a-z]+)?|leading|tracking)-\[\d[\d.]*(?:px|rem|em)\]|\bshadow-\[/g,
  // a one-off spacing value: p-[13px], mx-[0.7rem], gap-x-[5px]. A var() or calc() value is a token or a layout; a width is layout.
  /\b(?:p|px|py|pt|pb|pl|pr|ps|pe|m|mx|my|mt|mb|ml|mr|ms|me|gap|gap-x|gap-y|space-x|space-y)-\[\d[\d.]*(?:px|rem|em)\]/g,
  // an inline style that sets a text size or radius as a bare number or px string
  /\b(?:fontSize|borderRadius)\s*:\s*['"]?\d/g,
  // a thick stripe on one side of a card or row (the "side-tab accent border"): border-l-4, border-s-[3px]
  /(?<![\w:-])border-(?:l|r|s|e)-(?:[2-9]|\[\d[\d.]*px\])(?![\w-])/g,
];
/** How many hard-coded colours a source text holds. */
export const count = (text) => PATTERNS.reduce((n, p) => n + (text.match(p)?.length ?? 0), 0);

/** Sign-in text colours still to move to a token, each at its known count. Only ever lower or remove an entry. */
const LITERAL_TEXT_KNOWN = { 'src/auth/UpdatePasswordPage.tsx': 1, 'src/auth/authFormPrimitives.tsx': 1 };
/** The line of each inline text colour that does not follow the theme: color: 'hsl(0 72% 42%)', or style={{ color: 'red' }}. */
export const literalTextColours = (text) => {
  const fn = /(?<![\w-])color\s*:[^,;}\n]*?['"`]\s*(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\((?!\s*var\()/g;
  const named = /style=\{\{[^}]*?(?<![\w-])color\s*:[^,;}\n]*?['"`](?!(?:inherit|currentColor|transparent|unset|initial)['"`])[a-zA-Z]+['"`]/g;
  return [...text.matchAll(fn), ...text.matchAll(named)].map((m) => text.slice(0, m.index + m[0].length).split('\n').length);
};

/** Problems in the role layer of index.css: a --hl-* role that is not a var(--scale-*) step, or a step that is not defined. */
export const roleProblems = (css) => {
  const defined = new Set([...css.matchAll(/^\s*(--scale-[\w-]+)\s*:/gm)].map((m) => m[1]));
  const bad = [];
  for (const m of css.matchAll(/^\s*(--hl-[\w-]+)\s*:\s*([^;]+);/gm)) {
    const step = /^var\((--scale-[\w-]+)\)(?:\s*\/\s*[\d.]+%)?$/.exec(m[2].trim())?.[1];
    if (!step) bad.push(`${m[1]} is not a var(--scale-*) step: ${m[2].trim()}`);
    else if (!defined.has(step)) bad.push(`${m[1]} points at ${step}, which is not defined`);
  }
  return bad;
};

if (process.argv.includes('--self-test')) {
  const eq = (a, b, what) => { if (a !== b) { console.error(`colour-tokens self-test: ${what}: got ${a}, want ${b}`); process.exit(1); } };
  eq(count('<div className="bg-primary text-muted-foreground border-border" />'), 0, 'semantic classes');
  eq(count('fill="hsl(var(--chart-1))" className="bg-[hsl(var(--primary))]"'), 0, 'token values');
  eq(count('const c = "#1a2b3c"; const d = "#fff"; <p className="text-red-500 bg-[#0f0]" />'), 4, 'hex, palette class, arbitrary value');
  eq(count('<p className="text-[13px] rounded-[10px] text-sm rounded-md w-[320px]" />'), 2, 'one-off type size and radius; a width is layout, not a token');
  eq(count('<div className="border border-l border-l-4 border-s-[3px] border-b-2 border-l-primary" />'), 2, 'a thick side stripe; a hairline, a bottom rule and a side colour alone are not one');
  eq(count('<div className="shadow-[inset_3px_0_0_hsl(var(--warning))]" />'), 1, 'a side stripe drawn as an inset shadow');
  eq(count('see issue #3430, #903 and &#8203; and id="#top"'), 0, 'an issue number and an entity are not colours');
  eq(count('<p className="text-[13px]" />'), 1, 'planted raw text size');
  eq(count('<p className="rounded-[7px]" />'), 1, 'planted raw radius');
  eq(count('<p className="p-[13px] gap-x-[0.7rem]" />'), 2, 'planted raw spacing');
  eq(count('<p style={{ fontSize: 13, borderRadius: 7 }} />'), 2, 'planted inline text size and radius');
  eq(count('<p className="p-[var(--panel-inset)] mt-[calc(1rem+2px)] gap-2 w-[13px] h-[13px]" />'), 0, 'a token, a calc and a width are not spacing breaches');
  eq(literalTextColours("<p style={{ color: 'hsl(0 72% 42%)' }}>{error}</p>").length, 1, 'planted inline text colour');
  eq(literalTextColours("<p style={{ marginTop: 4, color: bad ? 'rgb(200, 0, 0)' : undefined }} />").length, 1, 'planted conditional inline text colour');
  eq(literalTextColours("<p\n  style={{\n    color: 'red',\n  }}\n/>").join(), '3', 'planted named text colour, with its line');
  eq(literalTextColours("<p style={{ color: 'hsl(var(--destructive-text))' }} /> <p style={{ color: 'inherit' }} /> <p style={{ color: 'var(--color-warning)' }} />").length, 0, 'a token or inherited text colour');
  eq(literalTextColours("<p style={{ backgroundColor: 'hsl(0 0% 100%)' }} /> const event = { color: 'blue' };").length, 0, 'a background or a named event colour is not a text colour');
  const css = ':root {\n  --scale-red-50: 0 85% 97%;\n  --hl-badge-danger: var(--scale-red-50);\n  --hl-bar-danger: var(--scale-red-50) / 14%;\n}';
  eq(roleProblems(css).length, 0, 'roles on scale steps');
  eq(roleProblems(css.replace('--hl-badge-danger: var(--scale-red-50)', '--hl-badge-danger: 0 85% 97%')).length, 1, 'planted role with its own colour');
  eq(roleProblems(css.replace('--hl-badge-danger: var(--scale-red-50)', '--hl-badge-danger: var(--scale-red-999)')).length, 1, 'planted role on a missing step');
  console.log('colour-tokens self-test: ok');
  process.exit(0);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'pmo-portal');
const baselinePath = join(dirname(fileURLToPath(import.meta.url)), 'colour-tokens-baseline.json');
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  if (statSync(p).isDirectory()) return f === 'node_modules' ? [] : walk(p);
  return /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
});
const found = {};
const literalText = [];
for (const file of ['pages', 'src'].flatMap((d) => walk(join(root, d))).concat(join(root, 'App.tsx'), join(root, 'appRoutes.tsx'))) {
  const text = readFileSync(file, 'utf8');
  const name = relative(root, file);
  const n = count(text);
  if (n) found[name] = n;
  const lines = literalTextColours(text);
  if (lines.length > (LITERAL_TEXT_KNOWN[name] ?? 0)) literalText.push(...lines.map((line) => `${name}:${line}`));
}
if (process.argv.includes('--write')) {
  writeFileSync(baselinePath, `${JSON.stringify(Object.fromEntries(Object.entries(found).sort()), null, 2)}\n`);
  console.log(`colour-tokens: baseline written, ${Object.keys(found).length} files, ${Object.values(found).reduce((a, b) => a + b, 0)} values`);
  process.exit(0);
}
const problems = roleProblems(readFileSync(join(root, 'index.css'), 'utf8'));
if (problems.length) {
  for (const p of problems) console.error(`colour-tokens: index.css: ${p}`);
  process.exit(1);
}
if (literalText.length) {
  for (const where of literalText) console.error(`colour-tokens: ${where} sets a text colour that does not follow the theme`);
  console.error('Use a class such as text-destructive-text or text-success-text, or hsl(var(--token)).');
  process.exit(1);
}
const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
const over = Object.entries(found).filter(([f, n]) => n > (baseline[f] ?? 0));
if (over.length) {
  for (const [f, n] of over) console.error(`colour-tokens: ${f} has ${n} hard-coded colour value(s), baseline ${baseline[f] ?? 0}`);
  console.error('A thick side stripe (border-l-4) is not allowed on a card: show status with a badge or an icon.');
  console.error('Use a semantic token: a class such as bg-primary or text-destructive-text, or hsl(var(--token)). Tokens are in pmo-portal/index.css.');
  process.exit(1);
}
console.log(`colour-tokens: ok (${Object.values(found).reduce((a, b) => a + b, 0)} existing values in ${Object.keys(found).length} files, none new)`);
