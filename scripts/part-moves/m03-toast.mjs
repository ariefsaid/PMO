#!/usr/bin/env node
// Move only the toast surface. Other part moves may run on the same files later.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const rootArg = process.argv.indexOf('--root');
const root = rootArg < 0 ? defaultRoot : resolve(process.argv[rootArg + 1]);
const app = join(root, 'pmo-portal');
const target = '@/src/components/blocks/Toast';
const owned = new Set(['ToastProvider', 'useToast', 'useOptionalToast', 'ToastKind']);
const skipped = [];
let changed = 0;

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!['node_modules', 'dist', 'coverage', 'e2e'].includes(entry.name)) yield* files(join(dir, entry.name));
    } else if (/\.[cm]?[jt]sx?$/.test(entry.name)) yield join(dir, entry.name);
  }
}

function oldPath(source, file) {
  const resolved = source.startsWith('@/') ? join(app, source.slice(2)) : source.startsWith('.') ? resolve(dirname(file), source) : '';
  const name = relative(app, resolved).split(sep).join('/');
  if (name === 'src/components/ui/Toast') return 'direct';
  if (name === 'src/components/ui' || name === 'src/components/ui/index') return 'barrel';
  return null;
}

// Find the end of a JS expression, ignoring balanced delimiters and quoted text.
function expressionEnd(text, start, stop) {
  const stack = [];
  let quote = '';
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); if (i < 0) return text.length; continue; }
    if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2); if (i < 0) return text.length; i++; continue; }
    if (!stack.length && stop.includes(c)) return i;
    if ('([{'.includes(c)) stack.push(c);
    else if (')]}'.includes(c)) stack.pop();
  }
  return text.length;
}

function hasOtherOverrides(factory, propertyAt) {
  const stack = [];
  let quote = '';
  for (let i = 0; i < propertyAt; i++) {
    const c = factory[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) stack.push([c, i]);
    else if (')]}'.includes(c)) stack.pop();
  }
  const object = stack.findLast(([kind]) => kind === '{');
  if (!object) return true;
  let pos = object[1] + 1;
  while (pos < factory.length) {
    const end = expressionEnd(factory, pos, ',}');
    const part = factory.slice(pos, end).trim();
    if (part && !part.startsWith('...')) {
      const name = /^(?:['"])?([\w$]+)(?:['"])?\s*:/.exec(part)?.[1];
      if (!name || !owned.has(name)) return true;
    }
    if (factory[end] !== ',') break;
    pos = end + 1;
  }
  return false;
}

function transform(text, file) {
  text = text.replace(/\bimport\s+(type\s+)?\{([^}]+)\}\s+from\s+(['"])([^'"]+)\3[ \t]*;?/g, (whole, typeOnly, specifiers, quote, source) => {
    if (!oldPath(source, file)) return whole;
    const pieces = specifiers.split(',');
    const moved = pieces.filter((part) => owned.has(part.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]));
    if (!moved.length) return whole;
    const remaining = pieces.filter((part) => !moved.includes(part));
    const ending = whole.endsWith(';') ? ';' : '';
    if (!remaining.some((part) => part.trim())) return whole.replace(source, target);
    const newImport = `import ${typeOnly ?? ''}{ ${moved.map((part) => part.trim()).join(', ')} } from ${quote}${target}${quote}${ending}`;
    let kept = remaining.join(',');
    const trailing = specifiers.match(/\s*$/)[0];
    if (trailing && !kept.endsWith(trailing)) kept += trailing;
    return `${whole.replace(`{${specifiers}}`, `{${kept}}`)}\n${newImport}`;
  });

  // Direct-path mocks, including their type queries, move with the module.
  text = text.replace(/(['"])([^'"]+)\1/g, (whole, quote, source) => oldPath(source, file) === 'direct' ? `${quote}${target}${quote}` : whole);

  const mock = /\bvi\.mock\(\s*(['"])([^'"]+)\1\s*,/g;
  let match;
  while ((match = mock.exec(text))) {
    if (oldPath(match[2], file) !== 'barrel') continue;
    const end = expressionEnd(text, mock.lastIndex, ')');
    if (end >= text.length) throw new Error(`Unclosed mock in ${file}`);
    const factory = text.slice(mock.lastIndex, end);
    const property = /\b(useToast|useOptionalToast|ToastProvider)\s*:\s*/.exec(factory);
    if (!property) continue;
    const valueStart = property.index + property[0].length;
    const valueEnd = expressionEnd(factory, valueStart, ',}');
    const value = factory.slice(valueStart, valueEnd).trim();
    // A mixed factory still mocks the barrel for its other exports. Add only the
    // toast override to a separate mock, preserving both factories' behaviour.
    const otherOverride = hasOtherOverrides(factory, property.index);
    if (otherOverride) {
      const callEnd = end + 1 + (text[end + 1] === ';' ? 1 : 0);
      if (!text.includes(`vi.mock('${target}'`) && !text.includes(`vi.mock("${target}"`)) {
        const added = `\nvi.mock('${target}', async (original) => ({ ...await original<typeof import('${target}')>(), ${property[1]}: ${value} }));`;
        text = text.slice(0, callEnd) + added + text.slice(callEnd);
        mock.lastIndex = callEnd + added.length;
      } else mock.lastIndex = callEnd;
      continue;
    }
    const call = text.slice(match.index, end + 1);
    const replacement = call.replaceAll(match[2], target);
    text = text.slice(0, match.index) + replacement + text.slice(end + 1);
    mock.lastIndex = match.index + replacement.length;
  }
  return text;
}

for (const file of files(app)) {
  const name = relative(app, file).split(sep).join('/');
  if (name === 'src/components/ui/index.ts' || name === 'src/components/ui/Toast.tsx' || name === 'src/components/blocks/Toast.tsx') continue;
  const before = readFileSync(file, 'utf8');
  if (!/ToastProvider|useToast|useOptionalToast|ToastKind/.test(before)) continue;
  if (/^src\/auth\/|(?:login|sign.?in|lightshell)/i.test(name)) { skipped.push(name); continue; }
  const after = transform(before, file);
  if (after !== before) { writeFileSync(file, after); changed++; }
}
console.log(`Toast move: changed ${changed} files; skipped ${skipped.length} sign-in or permission files.`);
for (const file of skipped) console.log(`  skipped: ${file}`);
