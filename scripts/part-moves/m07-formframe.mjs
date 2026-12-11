#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootArg = process.argv.indexOf('--root');
const root = rootArg < 0 ? resolve(dirname(fileURLToPath(import.meta.url)), '../..') : resolve(process.argv[rootArg + 1]);
const app = join(root, 'pmo-portal');
const old = join(app, 'src/components/ui');
const target = '@/src/components/blocks/form';
const owned = new Set(['FormGrid', 'FormGridProps', 'FormSection', 'FormSectionProps', 'FieldError', 'FieldErrorProps', 'FormErrorStrip', 'FormErrorStripProps', 'SubmitError', 'FormFooter', 'FormFooterProps', 'FormFooterCustomProps', 'useEntityForm', 'UseEntityForm', 'UseEntityFormOptions', 'ValidateFn', 'FieldProps']);
const shims = new Set(['src/components/ui/index.ts', 'src/components/ui/FormFields.tsx', 'src/components/ui/FormFooter.tsx', 'src/components/ui/useEntityForm.ts', 'src/components/ui/EntityFormModal.tsx']);
const protectedFiles = new Set([
  'pages/AdminUsers.tsx', 'pages/admin-users/UserForms.tsx',
  'pages/admin/DailyReportValidateRoles.tsx', 'pages/admin/SpendApprovers.tsx',
  'pages/materialRequests/ApproverInboxSetting.tsx',
  'src/components/__tests__/authDialogRefresh.test.tsx',
  'src/components/admin/OrgSwitchSetting.tsx',
  'src/components/integrations/ConnectCredentialsModal.tsx',
]);

function oldSource(source, file) {
  const path = source.startsWith('@/') ? join(app, source.slice(2)) : resolve(dirname(file), source);
  return [old, join(old, 'index'), join(old, 'FormFields'), join(old, 'FormFooter'), join(old, 'useEntityForm'), join(old, 'EntityFormModal')].includes(path);
}

function splitImports(text, file) {
  return text.replace(/import\s+(type\s+)?\{([^{}]*)\}\s+from\s+(['"])([^'"]+)\3[ \t]*;?/gs, (whole, isType, content, quote, source) => {
    if (!oldSource(source, file)) return whole;
    const parts = content.split(',').map(s => s.trim()).filter(Boolean);
    const selected = parts.filter(p => owned.has(p.replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim()));
    if (!selected.length) return whole;
    const rest = parts.filter(p => !selected.includes(p));
    const statement = (names, src) => `import ${isType || ''}{ ${names.join(', ')} } from ${quote}${src}${quote};`;
    return [rest.length && statement(rest, source), statement(selected, target)].filter(Boolean).join('\n');
  });
}

// Split at top-level commas while retaining nested function and object values.
function propertiesOf(content) {
  const parts = [];
  let start = 0, depth = 0, quote = '';
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if ('({['.includes(c)) depth++;
    else if (')}]'.includes(c)) depth--;
    else if (c === ',' && depth === 0) { parts.push(content.slice(start, i).trim()); start = i + 1; }
  }
  parts.push(content.slice(start).trim());
  return parts.filter(Boolean);
}

function closing(text, start, open, close) {
  let depth = 0, quote = '';
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
    if (c === open) depth++;
    else if (c === close && --depth === 0) return i;
  }
  return -1;
}

function splitMocks(text) {
  const pattern = /vi\.mock\((['"])@\/src\/components\/ui\1\s*,/g;
  let match;
  while ((match = pattern.exec(text))) {
    const end = closing(text, text.indexOf('(', match.index), '(', ')');
    if (end < 0) break;
    const call = text.slice(match.index, end + 1);
    const body = call.match(/=>\s*\(\s*\{|\breturn\s*\{/);
    if (!body) { pattern.lastIndex = end + 1; continue; }
    const start = body.index + body[0].lastIndexOf('{');
    const finish = closing(call, start, '{', '}');
    if (finish < 0) { pattern.lastIndex = end + 1; continue; }
    const properties = propertiesOf(call.slice(start + 1, finish));
    const selected = properties.filter(p => owned.has(p.match(/^([A-Za-z_$][\w$]*)(?=\s*(?:[:(]|$))/)?.[1]));
    if (!selected.length) { pattern.lastIndex = end + 1; continue; }
    const rest = properties.filter(p => !selected.includes(p));
    const spreads = rest.filter(p => p.startsWith('...'));
    const replaceBody = values => call.slice(0, start + 1) + ` ${values.join(', ')} ` + call.slice(finish);
    const source = replaceBody(rest);
    const moved = replaceBody([...spreads, ...selected]).replaceAll('@/src/components/ui', target);
    const replacement = `${source};\n${moved}`;
    text = text.slice(0, match.index) + replacement + text.slice(end + 1);
    pattern.lastIndex = match.index + replacement.length;
  }
  return text;
}

let changed = 0;
function walk(dir) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'coverage', '.git'].includes(ent.name)) continue;
    const file = join(dir, ent.name);
    if (ent.isDirectory()) { walk(file); continue; }
    if (!/\.[cm]?[jt]sx?$/.test(ent.name)) continue;
    const path = relative(app, file).replaceAll('\\', '/');
    if (shims.has(path) || protectedFiles.has(path) || path.startsWith('src/auth/') || /(?:^|\/)(?:auth|permissions?)(?:\/|[.\-_])/i.test(path) || /(?:login|sign.?in)/i.test(path)) continue;
    const input = readFileSync(file, 'utf8');
    const output = splitMocks(splitImports(input, file));
    if (output !== input) { writeFileSync(file, output); changed++; console.log(path); }
  }
}
walk(app);
console.log(`Changed ${changed} files`);
