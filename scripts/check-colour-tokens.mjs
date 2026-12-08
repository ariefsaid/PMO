#!/usr/bin/env node
/**
 * A component takes its colour from a semantic token (bg-primary, text-muted-foreground,
 * hsl(var(--chart-1))), never from a value of its own. This check counts, per file, the three ways
 * a value gets in: a hex literal, a raw palette class (bg-red-500), and an arbitrary colour value
 * (bg-[#fff], text-[rgb(...)]). It also counts a one-off type size, radius or shadow (text-[13px]), and a thick stripe on one side of a card (border-l-4). A file may not go above its count in the baseline, and a new file
 * starts at zero. Lower a count by fixing the file, then run with --write.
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
  // a thick stripe on one side of a card or row (the "side-tab accent border"): border-l-4, border-s-[3px]
  /(?<![\w:-])border-(?:l|r|s|e)-(?:[2-9]|\[\d[\d.]*px\])(?![\w-])/g,
];
/** How many hard-coded colours a source text holds. */
export const count = (text) => PATTERNS.reduce((n, p) => n + (text.match(p)?.length ?? 0), 0);

if (process.argv.includes('--self-test')) {
  const eq = (a, b, what) => { if (a !== b) { console.error(`colour-tokens self-test: ${what}: got ${a}, want ${b}`); process.exit(1); } };
  eq(count('<div className="bg-primary text-muted-foreground border-border" />'), 0, 'semantic classes');
  eq(count('fill="hsl(var(--chart-1))" className="bg-[hsl(var(--primary))]"'), 0, 'token values');
  eq(count('const c = "#1a2b3c"; const d = "#fff"; <p className="text-red-500 bg-[#0f0]" />'), 4, 'hex, palette class, arbitrary value');
  eq(count('<p className="text-[13px] rounded-[10px] text-sm rounded-md w-[320px]" />'), 2, 'one-off type size and radius; a width is layout, not a token');
  eq(count('<div className="border border-l border-l-4 border-s-[3px] border-b-2 border-l-primary" />'), 2, 'a thick side stripe; a hairline, a bottom rule and a side colour alone are not one');
  eq(count('<div className="shadow-[inset_3px_0_0_hsl(var(--warning))]" />'), 1, 'a side stripe drawn as an inset shadow');
  eq(count('see issue #3430, #903 and &#8203; and id="#top"'), 0, 'an issue number and an entity are not colours');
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
for (const file of ['pages', 'src'].flatMap((d) => walk(join(root, d))).concat(join(root, 'App.tsx'))) {
  const n = count(readFileSync(file, 'utf8'));
  if (n) found[relative(root, file)] = n;
}
if (process.argv.includes('--write')) {
  writeFileSync(baselinePath, `${JSON.stringify(Object.fromEntries(Object.entries(found).sort()), null, 2)}\n`);
  console.log(`colour-tokens: baseline written, ${Object.keys(found).length} files, ${Object.values(found).reduce((a, b) => a + b, 0)} values`);
  process.exit(0);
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
