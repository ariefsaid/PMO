#!/usr/bin/env node
// Move only the fields assigned to m05. Re-running is safe after other part moves.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = process.argv[2] ? resolve(process.argv[2]) : resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const app = join(repo, 'pmo-portal');
const ui = join(app, 'src/components/ui');
const target = '@/src/components/blocks/fields';
const owned = new Set(['TextField', 'TextFieldProps', 'TextArea', 'TextAreaProps', 'SelectField', 'SelectFieldProps', 'SelectOption', 'Combobox', 'ComboboxProps', 'ComboboxOption', 'ComboboxServerSearch', 'DateField', 'DateFieldProps']);
const values = ['TextField', 'TextArea', 'SelectField', 'Combobox', 'DateField'];
const protectedPath = (path) => /(?:^|\/)(?:SpendApprovers|AdministrationFeatures)\./.test(path) || /(?:^|\/)(?:auth|admin-users)(?:\/|$)/i.test(path) || /(?:^|\/)[^/]*(?:auth|signin|sign-in|login|log-in|password|permission|role|invite|rbac|sso|accesscontrol)[^/]*\.[cm]?[jt]sx?$/i.test(path);
const isLegacy = (file, source) => {
  const dest = source.startsWith('@/') ? join(app, source.slice(2)) : source.startsWith('.') ? resolve(dirname(file), source) : '';
  return [ui, join(ui, 'index'), join(ui, 'FormFields'), join(ui, 'Combobox'), join(ui, 'DateField')].includes(dest);
};
const files = [];
function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) { if (!['node_modules', 'dist', 'e2e'].includes(entry.name)) walk(join(dir, entry.name)); }
    else if (/\.[jt]sx?$/.test(entry.name)) files.push(join(dir, entry.name));
  }
}
walk(app);
let changed = 0;
const skipped = [];
for (const file of files.sort()) {
  const rel = relative(app, file).replaceAll('\\', '/');
  if (/^src\/components\/(?:blocks\/fields\/|ui\/(?:index\.ts|FormFields\.tsx|Combobox\.tsx|DateField\.tsx)$)/.test(rel)) continue;
  let source = readFileSync(file, 'utf8');
  const original = source;
  if (protectedPath(rel)) {
    if (/\b(?:TextField|TextArea|SelectField|Combobox|DateField)\b/.test(source) && /components\/ui|[.][.]?\/ui\//.test(source)) skipped.push(rel);
    continue;
  }
  source = source.replace(/import\s+(type\s+)?\{([^{}]*)\}\s+from\s+(['"])([^'"]+)\3[ \t]*;?/g, (statement, typeOnly, specifiers, quote, from) => {
    if (!isLegacy(file, from)) return statement;
    const parts = specifiers.split(',').map((s) => s.trim()).filter(Boolean);
    const moved = [], kept = [];
    for (const part of parts) {
      const name = /^(?:type\s+)?([\w$]+)/.exec(part)?.[1];
      (owned.has(name) ? moved : kept).push(part);
    }
    if (!moved.length) return statement;
    const make = (names, dest) => `import ${typeOnly || ''}{ ${names.join(', ')} } from ${quote}${dest}${quote};`;
    return [kept.length && make(kept, from), make(moved, target)].filter(Boolean).join('\n');
  });
  // Copy a factory that replaces a field to the new barrel. Calling the old mock from the new
  // one deadlocks: the old barrel itself loads some migrated imports.
  if (/\bvi\.mock\(\s*['"]@\/src\/components\/ui['"]/.test(source) && !/\bvi\.mock\(\s*['"]@\/src\/components\/blocks\/fields['"]/.test(source)) {
    const mocked = values.filter((name) => new RegExp(`\\b${name}\\s*:`).test(source));
    if (mocked.length) {
      const start = source.search(/\bvi\.mock\(\s*['"]@\/src\/components\/ui['"]/);
      let depth = 0, quote = '', end = start;
      for (let i = source.indexOf('(', start); i < source.length; i++) {
        const ch = source[i];
        if (quote) {
          if (ch === '\\') i++;
          else if (ch === quote) quote = '';
        } else if (ch === "'" || ch === '"' || ch === '`') quote = ch;
        else if (ch === '(') depth++;
        else if (ch === ')' && --depth === 0) { end = i + 1; break; }
      }
      if (end === start) throw new Error(`Could not copy the ui mock in ${rel}`);
      const factory = source.slice(start, end).replace(/(['\"])@\/src\/components\/ui\1/g, (_, q) => `${q}${target}${q}`);
      source += `\n${factory};\n`;
    }
  }
  if (source !== original) { writeFileSync(file, source); changed++; }
}
console.log(`m05-fields: ${changed} files changed`);
if (skipped.length) console.log(`Skipped security files:\n${skipped.join('\n')}`);
