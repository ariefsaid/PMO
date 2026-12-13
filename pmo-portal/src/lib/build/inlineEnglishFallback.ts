import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import type { Plugin } from 'vite';

type Catalogues = Record<string, unknown>;
type Binding = { name: string; namespace: string; scope: ts.Node; declaration: ts.VariableDeclaration };

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

function bindsName(binding: ts.BindingName, name: string): boolean {
  return ts.isIdentifier(binding) ? binding.text === name : binding.elements.some((element) =>
    ts.isBindingElement(element) && bindsName(element.name, name));
}

function functionScope(node: ts.Node): ts.Node {
  let current: ts.Node | undefined = node.parent;
  while (current && !ts.isFunctionLike(current) && !ts.isSourceFile(current)) current = current.parent;
  return current ?? node.getSourceFile();
}

function lookup(catalogue: unknown, key: string): unknown {
  if (!catalogue || typeof catalogue !== 'object') return undefined;
  const direct = (catalogue as Record<string, unknown>)[key];
  if (direct !== undefined) return direct;
  return key.split('.').reduce<unknown>((value, part) =>
    value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined, catalogue);
}

/** Inline the existing English source text at static translation calls, so an unloaded namespace can render without its network response. */
export function inlineEnglishFallbacks(code: string, id: string, catalogues: Catalogues): string | null {
  const source = ts.createSourceFile(id, code, ts.ScriptTarget.Latest, true, id.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const bindings: Binding[] = [];
  walk(source, (node) => {
    if (!ts.isVariableDeclaration(node) || !ts.isObjectBindingPattern(node.name) || !node.initializer || !ts.isCallExpression(node.initializer)) return;
    const call = node.initializer;
    if (!ts.isIdentifier(call.expression) || call.expression.text !== 'useTranslation') return;
    const arg = call.arguments[0];
    const first = arg && ts.isArrayLiteralExpression(arg) ? arg.elements[0] : arg;
    const namespace = first && ts.isStringLiteral(first) ? first.text : 'common';
    for (const element of node.name.elements) {
      if (!ts.isIdentifier(element.name)) continue;
      const exported = element.propertyName && ts.isIdentifier(element.propertyName) ? element.propertyName.text : element.name.text;
      if (exported === 't') bindings.push({ name: element.name.text, namespace, scope: functionScope(node), declaration: node });
    }
  });
  const edits: Array<{ pos: number; text: string }> = [];
  walk(source, (node) => {
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression) || !node.arguments[0] || !ts.isStringLiteral(node.arguments[0])) return;
    const name = node.expression.text;
    const binding = bindings.filter((item) => item.name === name && item.scope.pos <= node.pos && item.scope.end >= node.end)
      .sort((a, b) => (a.scope.end - a.scope.pos) - (b.scope.end - b.scope.pos))[0];
    if (!binding) return;
    // A nested function parameter can shadow the translation function.
    let parent: ts.Node | undefined = node.parent;
    while (parent && parent !== binding.scope) {
      if (ts.isFunctionLike(parent) && parent.parameters.some((parameter) => bindsName(parameter.name, name))) return;
      if (ts.isBlock(parent) && parent.statements.some((statement) => ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some((declaration) => declaration !== binding.declaration && bindsName(declaration.name, name)))) return;
      parent = parent.parent;
    }
    const options = node.arguments[1];
    if (options && !ts.isObjectLiteralExpression(options)) return;
    if (options?.properties.some((property) => ts.isSpreadAssignment(property) ||
      ('name' in property && property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) && /^defaultValue(?:_|$)/.test(property.name.text)))) return;
    const nsOption = options?.properties.find((property) => ts.isPropertyAssignment(property) &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) && property.name.text === 'ns');
    if (nsOption && (!ts.isPropertyAssignment(nsOption) || !ts.isStringLiteral(nsOption.initializer))) return;
    const key = node.arguments[0].text;
    const separator = key.indexOf(':');
    const namespace = separator > 0 ? key.slice(0, separator)
      : nsOption && ts.isPropertyAssignment(nsOption) && ts.isStringLiteral(nsOption.initializer) ? nsOption.initializer.text : binding.namespace;
    const bare = separator > 0 ? key.slice(separator + 1) : key;
    let value: unknown;
    let one: unknown;
    let other: unknown;
    for (const ns of [namespace, 'common', 'commonPages']) {
      const direct = lookup(catalogues[ns], bare);
      const singular = lookup(catalogues[ns], bare + '_one');
      const plural = lookup(catalogues[ns], bare + '_other');
      if (typeof direct === 'string' && direct !== '') { value = direct; break; }
      if (typeof singular === 'string' && singular !== '' && typeof plural === 'string' && plural !== '') {
        one = singular; other = plural; break;
      }
    }
    const defaults = typeof value === 'string' ? [`defaultValue: ${JSON.stringify(value)}`]
      : typeof one === 'string' && typeof other === 'string' ? [`defaultValue_one: ${JSON.stringify(one)}`, `defaultValue_other: ${JSON.stringify(other)}`] : [];
    if (!defaults.length) return;
    if (!options && typeof value === 'string') edits.push({ pos: node.arguments[0].end, text: `, ${JSON.stringify(value)}` });
    else if (!options) edits.push({ pos: node.arguments[0].end, text: `, { ${defaults.join(', ')} }` });
    else edits.push({ pos: options.end - 1, text: `${options.properties.length && !options.properties.hasTrailingComma ? ',' : ''} ${defaults.join(', ')}` });
  });
  if (!edits.length) return null;
  for (const edit of edits.sort((a, b) => b.pos - a.pos)) code = code.slice(0, edit.pos) + edit.text + code.slice(edit.pos);
  return code;
}

/** Fill missing call-site defaults from the existing English files at build/dev time, without shipping unused namespaces. */
export function inlineEnglishFallback(root: string): Plugin {
  const dir = path.join(root, 'public/locales/en');
  let catalogues: Catalogues | undefined;
  const load = () => Object.fromEntries(fs.readdirSync(dir).filter((name) => name.endsWith('.json'))
    .map((name) => [name.slice(0, -5), JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))]));
  return {
    name: 'inline-english-fallback',
    enforce: 'pre',
    apply: (_config, environment) => environment.mode !== 'test',
    buildStart() { catalogues = load(); },
    watchChange(id) { if (id.startsWith(dir + path.sep)) catalogues = undefined; },
    transform(code, id) {
      const file = id.split('?')[0];
      if (!file.startsWith(root + path.sep) || file.includes('/node_modules/') || !/\.[cm]?[jt]sx?$/.test(file) || !code.includes('useTranslation')) return null;
      const result = inlineEnglishFallbacks(code, file, catalogues ??= load());
      return result === null ? null : { code: result, map: null };
    },
  };
}
