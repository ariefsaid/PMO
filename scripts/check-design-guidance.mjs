#!/usr/bin/env node

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'CLAUDE.md',
  'AGENTS.md',
  'GEMINI.md',
  'PRODUCT.md',
  'docs/README.md',
  'DESIGN.md',
  'docs/ux/screen-rules.md',
  'docs/ui-catalog.md',
  'docs/ux/screen-workflow.md',
  '.claude/skill-overrides/restructure/SKILL.md',
  '.claude/skill-overrides/chief-of-staff/ux-delivery.md',
];

function fail(message) {
  console.error(`Design guidance check failed: ${message}`);
  process.exitCode = 1;
}

function read(root, relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!existsSync(absolutePath)) {
    fail(`required source is missing: ${relativePath}`);
    return '';
  }
  return readFileSync(absolutePath, 'utf8');
}

function slug(heading) {
  return heading
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

function checkLinks(root, relativePath, content) {
  const links = content.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g);
  for (const [, rawDestination] of links) {
    const destination = rawDestination.trim().replace(/^<|>$/g, '').split(/\s+/, 1)[0];
    if (!destination || /^(?:[a-z][a-z\d+.-]*:|\/\/|#|<)/i.test(destination)) continue;

    let decoded;
    try {
      decoded = decodeURIComponent(destination);
    } catch {
      fail(`${relativePath} has an invalid encoded link: ${destination}`);
      continue;
    }

    const [target, anchor] = decoded.split('#', 2);
    const absoluteTarget = path.resolve(root, path.dirname(relativePath), target.split('?')[0]);
    if (!absoluteTarget.startsWith(`${path.resolve(root)}${path.sep}`) && absoluteTarget !== path.resolve(root)) {
      fail(`${relativePath} links outside the checkout: ${destination}`);
      continue;
    }
    if (!existsSync(absoluteTarget)) {
      fail(`${relativePath} links to a missing path: ${destination}`);
      continue;
    }
    if (!anchor || !absoluteTarget.endsWith('.md')) continue;

    const targetContent = readFileSync(absoluteTarget, 'utf8');
    const headings = [...targetContent.matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)].map(([, text]) => slug(text));
    if (!headings.includes(anchor.toLowerCase())) {
      fail(`${relativePath} links to a missing heading: ${destination}`);
    }
  }
}

function requireText(source, file, phrases) {
  for (const phrase of phrases) {
    if (!source.toLowerCase().includes(phrase.toLowerCase())) fail(`${file} is missing required guidance: ${phrase}`);
  }
}

function checkExtractedTokens(root) {
  const css = read(root, 'pmo-portal/index.css');
  const design = read(root, 'DESIGN.md');
  const lightTheme = css.match(/:root\s*\{([^{}]*)\}/s)?.[1];
  if (!lightTheme) {
    fail('the light theme token block is missing from pmo-portal/index.css');
    return;
  }

  const tokens = [
    ['canvas', '--surface-canvas'],
    ['surface', '--card'],
    ['ink', '--foreground'],
    ['muted-ink', '--muted-foreground'],
    ['border', '--border'],
    ['action', '--primary'],
    ['link', '--primary-text'],
    ['success', '--success'],
    ['warning', '--warning'],
    ['danger', '--destructive'],
  ];
  for (const [designName, cssName] of tokens) {
    const value = lightTheme.match(new RegExp(`${cssName}:\\s*([^;]+);`))?.[1]?.trim();
    if (!value) {
      fail(`${cssName} was not found in the light theme`);
      continue;
    }
    const expected = `  ${designName}: "hsl(${value})"`;
    if (!design.includes(expected)) fail(`DESIGN.md ${designName} color differs from ${cssName}`);
  }
  if (!css.includes("font-family: 'Hanken Grotesk'")) fail('the established Hanken Grotesk font is missing from the app stylesheet');
  if (!design.includes('Hanken Grotesk')) fail('DESIGN.md does not name the established Hanken Grotesk font');
}

function check(root) {
  const contentByPath = new Map(files.map((file) => [file, read(root, file)]));
  for (const [file, content] of contentByPath) checkLinks(root, file, content);

  const currentGuidance = [...contentByPath.entries()]
    .filter(([file]) => file !== '.claude/skill-overrides/chief-of-staff/ux-delivery.md')
    .map(([, content]) => content)
    .join('\n');

  for (const retired of [
    /repair in small moves/i,
    /copy the reference pixel for pixel/i,
    /every screen must load (?:all|every) shared (?:component|part|library)/i,
  ]) {
    if (retired.test(currentGuidance)) fail(`obsolete guidance is present: ${retired}`);
  }

  requireText(contentByPath.get('DESIGN.md') ?? '', 'DESIGN.md', [
    '## Colors',
    '## Typography',
    '## Components',
    'pmo-portal/index.css',
  ]);
  requireText(contentByPath.get('docs/ux/screen-rules.md') ?? '', 'docs/ux/screen-rules.md', [
    'DESIGN.md` owns shared visual choices and tokens',
    'unknown is not zero',
    'English and Indonesian',
    'similar names',
  ]);
  requireText(contentByPath.get('docs/ui-catalog.md') ?? '', 'docs/ui-catalog.md', [
    'authoritative for reusable parts',
    'route imports remain scoped',
  ]);
  requireText(contentByPath.get('docs/ux/screen-workflow.md') ?? '', 'docs/ux/screen-workflow.md', [
    'For a known defect, make a focused correction',
    'For a redesign, compose the whole screen once',
    '#3526',
    '#3534',
    'sparse and busy states',
    'domain owner',
    'product owner',
  ]);

  for (const file of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md']) {
    requireText(contentByPath.get(file) ?? '', file, [
      'DESIGN.md',
      'docs/ux/screen-rules.md',
      'docs/ui-catalog.md',
      'docs/ux/screen-workflow.md',
    ]);
  }
  requireText(contentByPath.get('PRODUCT.md') ?? '', 'PRODUCT.md', ['docs/ux/screen-workflow.md']);
  requireText(contentByPath.get('docs/README.md') ?? '', 'docs/README.md', ['ux/screen-workflow.md']);

  checkExtractedTokens(root);

  return process.exitCode !== 1;
}

const args = process.argv.slice(2);
let root = repoRoot;
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--root') {
    const value = args[index + 1];
    if (!value) {
      console.error('Usage: node scripts/check-design-guidance.mjs [--root <checkout>]');
      process.exit(2);
    }
    root = path.resolve(value);
    index += 1;
  } else {
    console.error(`Unknown option: ${args[index]}`);
    process.exit(2);
  }
}

if (check(root)) console.log(`Design guidance links and authority checks passed (${root}).`);
