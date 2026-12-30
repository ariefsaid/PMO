import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import type { Plugin } from 'vite';

function visit(node: ts.Node, callback: (node: ts.Node) => void): void {
  callback(node);
  ts.forEachChild(node, (child) => visit(child, callback));
}

function runtimeImport(node: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isImportDeclaration(node)) {
    if (node.importClause?.isTypeOnly) return false;
    const bindings = node.importClause?.namedBindings;
    return !bindings || !ts.isNamedImports(bindings) || Boolean(node.importClause?.name) || bindings.elements.some((item) => !item.isTypeOnly);
  }
  return !node.isTypeOnly && (!node.exportClause || !ts.isNamedExports(node.exportClause) || node.exportClause.elements.some((item) => !item.isTypeOnly));
}

/** The module of a domain, or of each method when the domain is one namespace over several modules (#2993). */
type DomainModules = { lazy: Map<string, string | Map<string, string>>; eager: Set<string> };

const lazyImport = (node: ts.Node): string | undefined => {
  let found: string | undefined;
  visit(node, (child) => {
    if (ts.isCallExpression(child) && child.expression.kind === ts.SyntaxKind.ImportKeyword && child.arguments[0] && ts.isStringLiteral(child.arguments[0])) found = child.arguments[0].text;
  });
  return found;
};

/** The names a top-level statement declares. A statement without a name runs on import, so it always counts as used. */
function declaredNames(statement: ts.Statement): string[] {
  if (ts.isVariableStatement(statement)) {
    const names: string[] = [];
    for (const declaration of statement.declarationList.declarations) visit(declaration.name, (node) => { if (ts.isIdentifier(node)) names.push(node.text); });
    return names;
  }
  if (ts.isExportAssignment(statement)) return ['default'];
  if (!ts.isFunctionDeclaration(statement) && !ts.isClassDeclaration(statement)) return [];
  const isDefault = statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);
  return [...(statement.name ? [statement.name.text] : []), ...(isDefault ? ['default'] : [])];
}

/** The top-level statements that the wanted exports reach inside their own file. */
function usedStatements(source: ts.SourceFile, wanted: readonly string[]): ts.Statement[] {
  const names = new Set(wanted);
  const used = new Set<ts.Statement>();
  for (let size = -1; size !== used.size;) {
    size = used.size;
    for (const statement of source.statements) {
      if (used.has(statement) || ts.isImportDeclaration(statement)) continue;
      const declared = declaredNames(statement);
      if (declared.length && !declared.some((name) => names.has(name))) continue;
      used.add(statement);
      if (ts.isExportDeclaration(statement)) {
        for (const item of statement.exportClause && ts.isNamedExports(statement.exportClause) ? statement.exportClause.elements : []) if (names.has(item.name.text)) names.add((item.propertyName ?? item.name).text);
      } else visit(statement, (node) => { if (ts.isIdentifier(node)) names.add(node.text); });
    }
  }
  return [...used];
}

/** The runtime source graph, excluding other lazy destinations and type-only imports. */
export class RouteRepositoryGraph {
  private readonly options: ts.CompilerOptions;
  private readonly index: string;
  private readonly files = new Map<string, { imports: { file: string; names?: string[] }[]; domains: string[] }>();
  private readonly trees = new Map<string, ts.SourceFile>();
  private domains: DomainModules | undefined;

  constructor(readonly root: string) {
    this.index = path.join(root, 'src/lib/repositories/index.ts');
    const config = path.join(root, 'tsconfig.json');
    this.options = fs.existsSync(config)
      ? ts.parseJsonConfigFileContent(ts.readConfigFile(config, ts.sys.readFile).config, ts.sys, root).options
      : { moduleResolution: ts.ModuleResolutionKind.Bundler, baseUrl: root, paths: { '@/*': ['./*'] }, allowJs: true };
  }

  clear(): void { this.files.clear(); this.trees.clear(); this.domains = undefined; }

  resolve(specifier: string, importer: string): string | undefined {
    const file = ts.resolveModuleName(specifier, importer, this.options, ts.sys).resolvedModule?.resolvedFileName;
    return file && file.startsWith(this.root + path.sep) && !file.includes(path.sep + 'node_modules' + path.sep)
      && /\.[cm]?[jt]sx?$/.test(file) && !file.endsWith('.d.ts') ? path.normalize(file) : undefined;
  }

  private source(file: string): ts.SourceFile {
    let source = this.trees.get(file);
    if (!source) {
      source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      this.trees.set(file, source);
    }
    return source;
  }

  private domainModules(): DomainModules {
    if (this.domains) return this.domains;
    const lazy: DomainModules['lazy'] = new Map();
    const eager = new Set<string>();
    const source = this.source(this.index);
    const staticImports = new Set<string>();
    for (const statement of source.statements) {
      if (ts.isImportDeclaration(statement) && runtimeImport(statement) && statement.importClause?.namedBindings && ts.isNamedImports(statement.importClause.namedBindings)) {
        for (const element of statement.importClause.namedBindings.elements) {
          if (!element.isTypeOnly) staticImports.add(element.name.text);
        }
      }
    }
    visit(source, (node) => {
      if (!ts.isVariableDeclaration(node) || node.name.getText() !== 'repositories' || !node.initializer || !ts.isObjectLiteralExpression(node.initializer)) return;
      for (const property of node.initializer.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        const domainName = property.name.getText().replaceAll(/['"]/g, '');
        if (ts.isIdentifier(property.initializer) && staticImports.has(property.initializer.text)) {
          eager.add(domainName);
          continue;
        }
        const moduleOf = (node: ts.Node) => {
          const specifier = lazyImport(node);
          const file = specifier && this.resolve(specifier, this.index);
          return file ? '/' + path.relative(this.root, file).split(path.sep).join('/') : undefined;
        };
        if (ts.isObjectLiteralExpression(property.initializer)) {
          const methods = new Map<string, string>();
          for (const part of property.initializer.properties) {
            if (!ts.isSpreadAssignment(part) || !ts.isCallExpression(part.expression)) continue;
            const module = moduleOf(part.expression);
            const shape = part.expression.arguments[1];
            if (module && shape && ts.isObjectLiteralExpression(shape)) for (const method of shape.properties) if (method.name) methods.set(method.name.getText().replaceAll(/['"]/g, ''), module);
          }
          lazy.set(domainName, methods);
          continue;
        }
        const module = moduleOf(property.initializer);
        if (module) lazy.set(domainName, module);
      }
    });
    this.domains = { lazy, eager };
    return this.domains;
  }

  private read(file: string, wanted?: string[]): { imports: { file: string; names?: string[] }[]; domains: string[] } {
    const cacheKey = file + ':' + (wanted?.slice().sort().join(',') ?? '*');
    const cached = this.files.get(cacheKey);
    if (cached) return cached;
    const source = this.source(file);
    const imports: { file: string; names?: string[] }[] = [];
    const aliases = new Set<string>();
    for (const node of source.statements) {
      if (!(ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) || !runtimeImport(node) || !node.moduleSpecifier || !ts.isStringLiteral(node.moduleSpecifier)) continue;
      let names: string[] | undefined;
      if (ts.isImportDeclaration(node)) {
        const clause = node.importClause;
        if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
          names = clause.namedBindings.elements.filter((item) => !item.isTypeOnly).map((item) => (item.propertyName ?? item.name).text);
          if (clause.name) names.push('default');
        } else if (clause?.name && !clause.namedBindings) names = ['default'];
      } else if (node.exportClause && ts.isNamedExports(node.exportClause)) {
        const selected = node.exportClause.elements.filter((item) => !item.isTypeOnly && (!wanted || wanted.includes(item.name.text)));
        if (!selected.length) continue;
        names = selected.map((item) => (item.propertyName ?? item.name).text);
      } else names = wanted;
      const target = this.resolve(node.moduleSpecifier.text, file);
      if (target === this.index) {
        if (ts.isImportDeclaration(node) && node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
          for (const binding of node.importClause.namedBindings.elements) {
            if ((binding.propertyName ?? binding.name).text === 'repositories') aliases.add(binding.name.text);
          }
        }
      } else if (target) imports.push({ file: target, names });
    }
    const domains = new Set<string>();
    let used: ts.Statement[] | undefined;
    /** A domain of several modules is named with its method, and only where the wanted exports reach it. */
    const add = (domain: string, node: ts.Expression) => {
      if (typeof this.domainModules().lazy.get(domain) !== 'object') { domains.add(domain); return; }
      if (wanted) {
        used ??= usedStatements(source, wanted);
        if (!used.some((statement) => node.pos >= statement.pos && node.end <= statement.end)) return;
      }
      const call = node.parent;
      domains.add(ts.isPropertyAccessExpression(call) && call.expression === node ? domain + '.' + call.name.text : domain);
    };
    visit(source, (node) => {
      if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && aliases.has(node.expression.text)) add(node.name.text, node);
      if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) && aliases.has(node.expression.text)) {
        if (!ts.isStringLiteral(node.argumentExpression)) throw new Error('Name the repository domain used by ' + path.relative(this.root, file));
        add(node.argumentExpression.text, node);
      }
    });
    const result = { imports, domains: [...domains] };
    this.files.set(cacheKey, result);
    return result;
  }

  modulesFor(file: string, shell = false): string[] {
    const pending: { file: string; names?: string[] }[] = shell ? [{ file }, { file: path.join(this.root, 'App.tsx') }] : [{ file }];
    const seen = new Set<string>();
    const modules = new Set<string>();
    while (pending.length) {
      const current = pending.pop()!;
      const key = current.file + ':' + (current.names?.slice().sort().join(',') ?? '*');
      if (seen.has(key) || current.file === this.index || !fs.existsSync(current.file)) continue;
      seen.add(key);
      const source = this.read(current.file, current.names);
      pending.push(...source.imports);
      const { lazy, eager } = this.domainModules();
      for (const domain of source.domains) {
        if (eager.has(domain)) continue;
        const [name, method] = domain.split('.');
        const found = lazy.get(name);
        const wanted = typeof found !== 'object' ? [found] : method ? [found.get(method)] : [...found.values()];
        for (const module of wanted) {
          if (!module) throw new Error('No implementation module for repository ' + domain);
          modules.add(module);
        }
      }
    }
    return [...modules].sort();
  }
}

/**
 * Route/section code and its implementation modules download in the SAME wave, and the route shows as soon as its own code
 * is here (#3289). A repository file that is late keeps only the reads that need it in their loading state. One that fails
 * is noted here: `lazyRepository` asks for it again, and `queryClient` takes a read that still misses it to the reload message.
 * The shell's own extras (menu, search, notices) are never noted: they must not take the page away.
 */
export function transformRouteImports(code: string, file: string, graph: RouteRepositoryGraph): string | null {
  if (file.includes('/src/lib/repositories/') || file.includes('/src/lib/build/')) return null;
  // These two entry boundaries load code. Bulk implementation warming here queues unrelated
  // modules ahead of first-paint catalogues; actual page/section prefetches retain ownership.
  if (['Startup.tsx', 'routePreload.ts'].some((entry) => file === path.join(graph.root, entry))) return null;
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const edits: { from: number; to: number; code: string }[] = [];
  const loaders = new Map<string, number>();
  let prefix = '__pmoOwnedRepositories';
  while (code.includes(prefix)) prefix += '_';
  visit(source, (node) => {
    if (!ts.isCallExpression(node) || node.expression.kind !== ts.SyntaxKind.ImportKeyword || !node.arguments[0] || !ts.isStringLiteral(node.arguments[0])) return;
    const target = graph.resolve(node.arguments[0].text, file);
    if (!target || target.includes('/src/lib/repositories/')) return;
    // The route table and preloader span every area. Warming its entire repository graph here
    // blocks navigation on unrelated reads. Individual page imports own their preloads.
    if (target === path.join(graph.root, 'appRoutes.tsx') || target === path.join(graph.root, 'routePreload.ts')) return;
    // The overview's first query already starts at navigation. Its optional panels must not
    // make the overview module wait for every repository they may need later.
    if (target === path.join(graph.root, 'pages/project-detail/OverviewContent.tsx')) return;
    // These two files hold the first reads of about 60 pages. Only the open page's own repository is needed, and calling it loads it.
    if (/\/src\/lib\/routeQueries\/(page|list)FirstReads\.ts$/.test(target.replaceAll('\\', '/'))) return;
    let modules = graph.modulesFor(target, file === path.join(graph.root, 'App.tsx'));
    // Budget renders its version lines first. Its other repository consumers belong to the
    // deferred actuals, drawers and editing flows; warming them here crowds the catalogue
    // and the budget reader out of the first network wave.
    if (target === path.join(graph.root, 'pages/project-detail/tabs/BudgetTab.tsx')) {
      modules = modules.filter((module) => module === '/src/lib/repositories/budget.ts');
    }
    if (!modules.length) return;
    const indices = modules.map((module) => {
      if (!loaders.has(module)) loaders.set(module, loaders.size);
      return loaders.get(module)!;
    });
    edits.push({ from: node.getStart(source), to: node.getEnd(), code: prefix + '(' + node.getText(source) + ', ' + JSON.stringify(indices) + ')' });
  });
  if (!edits.length) return null;
  for (const edit of edits.sort((a, b) => b.from - a.from)) code = code.slice(0, edit.from) + edit.code + code.slice(edit.to);
  // Each implementation import is emitted once per source module, even when many
  // routes share it. Repeating Vite's preload dependency arrays would inflate first load.
  const factories = [...loaders.keys()].map((module) => '() => import(' + JSON.stringify(module) + ')');
  const optional = file === path.join(graph.root, 'App.tsx') || (/\/src\/(lib|components\/(shell|panel|blocks))\//.test(file.replaceAll('\\', '/')) && !file.endsWith('lightPages.ts'));
  const missed = optional ? '() => undefined' : '(error) => { globalThis.__pmoMissedPageFiles?.add(error?.message); }';
  return 'const ' + prefix + 'Loaders = [' + factories.join(',') + '];\n'
    + 'const ' + prefix + ' = (route, ids) => { for (const id of ids) ' + prefix + 'Loaders[id]().catch(' + missed + '); return route; };\n' + code;
}

export function routeRepositoryPreload(root: string): Plugin {
  const graph = new RouteRepositoryGraph(root);
  return {
    name: 'route-owned-repositories',
    enforce: 'pre',
    // Component fixtures exercise repositories separately; the production transform has its own contract tests.
    apply: (_config, environment) => environment.mode !== 'test',
    watchChange: () => graph.clear(),
    transform(code, id) {
      const file = id.split('?')[0];
      if (!file.startsWith(root + path.sep) || !/\.[cm]?[jt]sx?$/.test(file) || file.includes('/node_modules/')) return null;
      const result = transformRouteImports(code, file, graph);
      return result === null ? null : { code: result, map: null };
    },
  };
}

/** #3757: the data files that at least this share of the pages can read through. One chunk replaces about 40 small files on every page. */
export function sharedRepositories(root: string, share: number): string[] {
  const graph = new RouteRepositoryGraph(root);
  const pages = new Set([...fs.readFileSync(path.join(root, 'routePreload.ts'), 'utf8').matchAll(/import\('(\.\/pages\/[^']+)'\)/g)].map((match) => graph.resolve(match[1], path.join(root, 'routePreload.ts'))!));
  const uses = new Map<string, number>();
  for (const page of pages) for (const module of graph.modulesFor(page)) uses.set(module, (uses.get(module) ?? 0) + 1);
  return [...uses].filter(([, count]) => count >= pages.size * share).map(([module]) => module);
}
