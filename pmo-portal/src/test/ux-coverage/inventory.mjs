import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { buildCoverageReport } from './coverage.mjs';
import { componentSourceRevision } from './componentRevision.mjs';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const root = resolve(scriptDirectory, '../../../..');
const appDirectory = join(root, 'pmo-portal');
// App.tsx declares the public routes; appRoutes.tsx holds the signed-in route table.
const appFile = join(appDirectory, 'App.tsx');
const routeTableIndex = process.argv.indexOf('--route-table');
const routeTableFile = routeTableIndex === -1
  ? join(appDirectory, 'appRoutes.tsx')
  : resolve(process.argv[routeTableIndex + 1] ?? '');
const navigationFile = join(appDirectory, 'src/components/shell/navRegistry.ts');
const rolesFile = join(appDirectory, 'types.ts');
const policyFile = join(appDirectory, 'src/auth/policy.ts');

const readSource = (path) => ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const appSource = readSource(appFile);
const routeTableSource = readSource(routeTableFile);
const repoPath = (path) => path.replace(`${root}/`, '');
const navSource = readSource(navigationFile);
const rolesSource = readSource(rolesFile);

function propertyName(node) {
  if (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node)) return node.text;
  return null;
}

function propertyOf(node, name) {
  if (!node || !ts.isObjectLiteralExpression(node)) return null;
  return node.properties.find((property) => ts.isPropertyAssignment(property) && propertyName(property.name) === name)?.initializer ?? null;
}

function literal(node) {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isIdentifier(node)) return node.text;
  return null;
}

function declarationInitializer(source, name) {
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === name) return declaration.initializer ?? null;
    }
  }
  return null;
}

function unwrapExpression(node) {
  let current = node;
  while (current && (ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isParenthesizedExpression(current))) {
    current = current.expression;
  }
  return current;
}

function arrayElements(node) {
  const value = unwrapExpression(node);
  return value && ts.isArrayLiteralExpression(value) ? [...value.elements] : [];
}

function lineOf(source, node) {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

function enumValues(source, name) {
  const values = {};
  for (const statement of source.statements) {
    if (!ts.isEnumDeclaration(statement) || statement.name.text !== name) continue;
    for (const member of statement.members) {
      const key = propertyName(member.name);
      const value = literal(member.initializer);
      if (key && typeof value === 'string') values[key] = value;
    }
  }
  return values;
}

const roleEnum = enumValues(rolesSource, 'UserRole');
const allRoles = Object.values(roleEnum);

function roleValues(expression, constants = {}) {
  if (!expression) return [];
  if (ts.isStringLiteral(expression) && expression.text === 'everyone') return allRoles;
  if (ts.isIdentifier(expression)) return constants[expression.text] ?? [];
  if (ts.isArrayLiteralExpression(expression)) {
    return expression.elements.flatMap((element) => {
      if (ts.isPropertyAccessExpression(element) && element.expression.getText() === 'UserRole') {
        const value = roleEnum[element.name.text];
        return value ? [value] : [];
      }
      const direct = literal(element);
      return typeof direct === 'string' ? [direct] : [];
    });
  }
  return [];
}

const roleConstants = {};
for (const statement of navSource.statements) {
  if (!ts.isVariableStatement(statement)) continue;
  for (const declaration of statement.declarationList.declarations) {
    if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
    if (ts.isArrayLiteralExpression(declaration.initializer)) {
      roleConstants[declaration.name.text] = roleValues(declaration.initializer, roleConstants);
    } else if (ts.isAsExpression(declaration.initializer) && declaration.initializer.expression.getText(navSource) === 'APPROVER_ROLES') {
      // #1072: the Approvals entry reads its roles from the one list in policy.ts.
      roleConstants[declaration.name.text] = roleValues(declarationInitializer(readSource(policyFile), 'APPROVER_ROLES'), roleConstants);
    }
  }
}

function parseNavigationEntry(node) {
  if (!ts.isObjectLiteralExpression(node)) return null;
  const path = literal(propertyOf(node, 'path'));
  if (!path) return null;
  const audience = propertyOf(node, 'audience');
  const roles = roleValues(audience, roleConstants);
  const detail = propertyOf(node, 'detail');
  return {
    path,
    pathKey: path.split('?')[0],
    module: literal(propertyOf(node, 'module')) ?? 'unknown',
    label: literal(propertyOf(node, 'label')) ?? 'unknown',
    placement: literal(propertyOf(node, 'placement')) ?? 'unknown',
    audience: audience?.getText(navSource) ?? 'unknown',
    roles,
    detailPattern: detail ? literal(propertyOf(detail, 'pattern')) : null,
    feature: literal(propertyOf(node, 'feature')),
    unlessFeature: literal(propertyOf(node, 'unlessFeature')),
    roleOnly: literal(propertyOf(node, 'realRoleOnly')) === true,
    permission: propertyOf(node, 'permission')?.getText(navSource) ?? null,
  };
}

const navEntries = arrayElements(declarationInitializer(navSource, 'NAV_REGISTRY')).map(parseNavigationEntry).filter(Boolean);
const adminEntries = arrayElements(declarationInitializer(navSource, 'ADMINISTRATION_ENTRIES')).map((node) => {
  if (!ts.isObjectLiteralExpression(node)) return null;
  return {
    id: literal(propertyOf(node, 'id')),
    label: literal(propertyOf(node, 'label')),
    audienceCategory: literal(propertyOf(node, 'audience')),
    group: literal(propertyOf(node, 'group')),
    navPermission: literal(propertyOf(node, 'navPermission')),
    gate: literal(propertyOf(node, 'gate')),
  };
}).filter(Boolean);

function collectJsxTags(node) {
  const tags = [];
  const visit = (current) => {
    if ((ts.isJsxOpeningElement(current) || ts.isJsxSelfClosingElement(current)) && ts.isIdentifier(current.tagName)) {
      tags.push(current.tagName.text);
    }
    ts.forEachChild(current, visit);
  };
  if (node) visit(node);
  return [...new Set(tags)];
}

const JSX_WRAPPERS = new Set([
  'AfterFirstData', 'AnalyticsPlanSync', 'AnalyticsProvider', 'BillingPlanAccessRoute', 'CanWrite', 'FeatureRoute',
  'FinanceAccessRoute', 'InAdministration', 'LoadingFallback', 'Outlet', 'RequireAuth', 'RequireInviteAccepted',
  'Suspense', 'WorkInHandAccessRoute',
]);
const REDIRECT_COMPONENTS = new Set(['AdministrationEntryRedirect', 'FinanceLegacyRedirect', 'LegacyHomeRedirect', 'SalesDetailRedirect']);

function routeComponent(element) {
  const tags = collectJsxTags(element);
  const redirect = tags.includes('Navigate') || tags.some((tag) => REDIRECT_COMPONENTS.has(tag) || tag.endsWith('Redirect'));
  const component = tags.find((tag) => !JSX_WRAPPERS.has(tag) && tag !== 'Navigate') ?? 'Unknown';
  return { component, redirect };
}

function routePath(node) {
  return literal(propertyOf(node, 'path'));
}

function collectAppRoutes() {
  const routes = [];
  const routeArray = declarationInitializer(routeTableSource, 'appRouteConfig');
  for (const node of arrayElements(routeArray)) {
    if (!ts.isObjectLiteralExpression(node)) continue;
    const path = routePath(node);
    if (path == null) continue;
    const element = propertyOf(node, 'element');
    const { component, redirect } = routeComponent(element);
    routes.push({
      path,
      source: 'authenticated-route-table',
      component,
      redirect,
      sourceLine: lineOf(routeTableSource, node),
      file: routeTableFile,
    });
  }
  if (routes.length === 0) {
    throw new Error(`No signed-in route found: ${repoPath(routeTableFile)} has no routes in appRouteConfig. If the route table moved, update routeTableFile in inventory.mjs.`);
  }

  for (const statement of appSource.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== 'createAppRouter' || !declaration.initializer) continue;
      const visit = (node) => {
        if (ts.isObjectLiteralExpression(node)) {
          const path = routePath(node);
          if (path !== null) {
            const element = propertyOf(node, 'element');
            const { component, redirect } = routeComponent(element);
            routes.push({
              path,
              source: 'public-router',
              component,
              redirect,
              sourceLine: lineOf(appSource, node),
              file: appFile,
            });
            if (path === '/*') return;
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(declaration.initializer);
    }
  }
  return routes;
}

function normalPath(path) {
  if (!path) return '';
  try { return new URL(path, 'https://local.invalid').pathname; } catch { return path.split('?')[0]; }
}

function isParamPrefix(prefix, path) {
  const prefixParts = normalPath(prefix).split('/').filter(Boolean);
  const pathParts = normalPath(path).split('/').filter(Boolean);
  if (prefixParts.length > pathParts.length) return false;
  return prefixParts.every((part, index) => part.startsWith(':') || pathParts[index] === part);
}

function navigationMatches(path) {
  const exact = navEntries.filter((entry) => normalPath(entry.path) === normalPath(path)
    || entry.detailPattern === path
    || (entry.detailPattern && isParamPrefix(entry.detailPattern, path)));
  if (exact.length) return { entries: exact, direct: true };
  const parents = navEntries
    .filter((entry) => !entry.pathKey.includes('?') && entry.pathKey !== '/' && isParamPrefix(entry.pathKey, path))
    .sort((a, b) => normalPath(b.pathKey).length - normalPath(a.pathKey).length);
  if (parents.length) {
    const longest = normalPath(parents[0].pathKey).length;
    return { entries: parents.filter((entry) => normalPath(entry.pathKey).length === longest), direct: false };
  }
  return { entries: [], direct: false };
}

function adminSectionFor(path) {
  if (!path.startsWith('/administration/')) return null;
  const sectionId = path.split('/')[2];
  return adminEntries.find((entry) => entry.id === sectionId) ?? null;
}

function moduleFor(path, navigation) {
  if (path === '/') return { module: 'dashboard', label: 'Dashboard', group: 'top' };
  if (path.startsWith('/administration')) return { module: 'administration', label: 'Administration', group: 'foot' };
  const match = navigation.entries[0];
  if (match) return { module: match.module, label: match.label, group: match.placement };
  const first = path.split('/').filter(Boolean)[0] ?? 'unknown';
  return { module: first.replaceAll('-', ' '), label: first, group: 'unknown' };
}

function rolesForRoute(route, navigation, adminSection) {
  if (route.source === 'public-router') {
    return route.path === '/oauth/consent' ? ['Authenticated member'] : ['Unauthenticated visitor'];
  }
  if (adminSection) {
    if (adminSection.audienceCategory === 'organization') return ['Admin', 'Platform Operator'];
    if (adminSection.audienceCategory === 'finance') return ['Admin', 'Finance'];
    if (adminSection.audienceCategory === 'operator') return ['Platform Operator'];
    return ['unknown'];
  }
  const candidates = [...new Set(navigation.entries.flatMap((entry) => entry.roles))];
  return candidates.length ? candidates : ['unknown'];
}

function routeEntryPoint(route, navigation, adminSection) {
  if (adminSection) return `Administration → ${adminSection.label} (runtime entry and role gate unverified)`;
  if (navigation.entries.length && navigation.direct) return navigation.entries.map((entry) => `${entry.label} (${entry.path})`).join(' / ');
  if (navigation.entries.length) return `Nested under ${navigation.entries.map((entry) => entry.label).join(' / ')}; in-product entry needs confirmation`;
  if (route.source === 'public-router') return 'Public/auth route; check start state and redirect context';
  return 'unknown (menu or in-product entry not statically mapped)';
}

function getImportModules(source) {
  const modules = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const module = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (!clause) continue;
    if (clause.name) modules.set(clause.name.text, module);
    if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const element of clause.namedBindings.elements) modules.set(element.name.text, module);
    }
  }
  return modules;
}

function dynamicImports(source) {
  const imports = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const sourcePath = literal(node.arguments[0]);
      if (sourcePath) imports.push(sourcePath);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return [...new Set(imports)];
}

function lazyComponentModules(source) {
  const modules = new Map();
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !declaration.initializer || !ts.isCallExpression(declaration.initializer)) continue;
      const callName = ts.isIdentifier(declaration.initializer.expression)
        ? declaration.initializer.expression.text
        : ts.isPropertyAccessExpression(declaration.initializer.expression)
          ? declaration.initializer.expression.name.text
          : '';
      if (callName !== 'lazy' && callName !== 'lazyWithPreload') continue;
      const modulePath = dynamicImports(declaration.initializer)[0];
      if (modulePath) modules.set(declaration.name.text, modulePath);
    }
  }
  return modules;
}

const routeSources = new Map([[appFile, appSource], [routeTableFile, routeTableSource]].map(([file, source]) => [
  file,
  { imports: getImportModules(source), lazyModules: lazyComponentModules(source) },
]));

function resolveModuleFile(specifier, importer) {
  if (!specifier) return null;
  let base;
  if (specifier.startsWith('@/')) base = join(appDirectory, specifier.slice(2));
  else if (specifier.startsWith('.')) base = resolve(dirname(importer), specifier);
  else return null;
  for (const suffix of ['', '.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts']) {
    const candidate = `${base}${suffix}`;
    if (existsSync(candidate) && statSync(candidate).isFile() && !candidate.endsWith('.d.ts')) return candidate;
  }
  return null;
}

function importFootprint(moduleFile) {
  if (!moduleFile) return { lazyImports: [], packageConsumers: [], importScan: 'component source unavailable' };
  const source = readSource(moduleFile);
  const packages = new Set();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const specifier = statement.moduleSpecifier.text;
    if (specifier.startsWith('@/src/components/')) packages.add(specifier);
    else if (specifier.startsWith('@')) packages.add(specifier.split('/').slice(0, 2).join('/'));
    else if (/components\/(shadcn|reui|ui|shell|forms|shared)/.test(specifier)) packages.add(specifier);
  }
  return { lazyImports: dynamicImports(source), packageConsumers: [...packages].sort(), importScan: 'direct component imports' };
}

function gitBlob(path) {
  try { return execFileSync('git', ['rev-parse', `HEAD:${repoPath(path)}`], { cwd: root, encoding: 'utf8' }).trim(); } catch { return 'unknown'; }
}

function fileRevision(path) {
  if (!path) return 'unknown';
  try { return componentSourceRevision(readFileSync(path, 'utf8')); } catch { return 'unknown'; }
}

function lazyModuleForExport(exportName, lazyModuleFile) {
  if (!lazyModuleFile) return null;
  const source = readSource(lazyModuleFile);
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== exportName || !declaration.initializer) continue;
      const moduleSpecifier = dynamicImports(declaration.initializer)[0];
      if (moduleSpecifier) return resolveModuleFile(moduleSpecifier, lazyModuleFile);
    }
  }
  return null;
}

function sourceModuleForComponent({ component, file }) {
  const { imports, lazyModules } = routeSources.get(file);
  const inlineLazyModule = lazyModules.get(component);
  if (inlineLazyModule) return resolveModuleFile(inlineLazyModule, file);
  const importerFile = resolveModuleFile(imports.get(component), file);
  return lazyModuleForExport(component, importerFile) ?? importerFile;
}

function isRedirect(route) {
  return route.redirect || route.component === 'Unknown';
}

const rawRoutes = collectAppRoutes();
const pageRoutes = rawRoutes.filter((route) => route.path !== '/*' && !isRedirect(route));
const componentRouteCounts = new Map();
for (const route of pageRoutes) componentRouteCounts.set(route.component, (componentRouteCounts.get(route.component) ?? 0) + 1);

const routeRecords = rawRoutes.map((route) => {
  const routeIsRedirect = isRedirect(route);
  const path = route.path;
  const navigation = navigationMatches(path);
  const adminSection = adminSectionFor(path);
  const module = moduleFor(path, navigation);
  const roles = routeIsRedirect ? ['not_applicable (redirect)'] : rolesForRoute(route, navigation, adminSection);
  const componentFile = sourceModuleForComponent(route);
  const imports = importFootprint(componentFile);
  const routeKind = route.path === '/*' ? 'shell_entry' : routeIsRedirect ? 'redirect' : path.startsWith('/administration/') ? 'administration_section_route' : 'page';
  const sharedComponentId = !routeIsRedirect && route.path !== '/*' && (componentRouteCounts.get(route.component) ?? 0) > 1
    ? `component:${route.component}`
    : null;
  const id = `route:${path}`;
  return {
    id,
    path,
    routeKind,
    component: route.component,
    componentFile: componentFile ? componentFile.replace(`${root}/`, '') : 'local App route helper or unresolved',
    module: module.module,
    moduleLabel: module.label,
    navigationGroup: module.group,
    source: route.source,
    sourceFile: repoPath(route.file),
    sourceLine: route.sourceLine,
    sourceRevision: gitBlob(route.file),
    componentRevision: fileRevision(componentFile ?? route.file),
    componentRevisionSource: componentFile ? componentFile.replace(`${root}/`, '') : `${repoPath(route.file)} (component source unresolved)`,
    roles,
    roleEvidenceSource: route.source === 'public-router' ? 'outer router declaration; runtime gate not exercised' : adminSection ? `administration audience category: ${adminSection.audienceCategory}` : navigation.entries.length ? `navigation audience candidate; route policy not runtime checked` : 'unknown',
    entryPoint: routeEntryPoint(route, navigation, adminSection),
    navigationEntries: navigation.entries.map(({ path: navPath, module: navModule, label, placement, audience, roles: navRoles, feature, unlessFeature, permission }) => ({
      path: navPath,
      module: navModule,
      label,
      placement,
      audience,
      roles: navRoles,
      feature,
      unlessFeature,
      permission,
    })),
    adminSection: adminSection ?? null,
    sharedComponentId,
    sharedPackageConsumers: imports.packageConsumers,
    affectedLazyImports: imports.lazyImports,
    lazyImportReview: componentFile ? 'actual direct or route-file lazy component source revision; production manifest still needs #3526 reconciliation' : 'unknown',
    matching3526Evidence: { status: 'not matched', ticket: 3526, route: path, roles, evidence: null },
    status: routeIsRedirect || route.path === '/*' ? 'not_a_surface' : 'untested',
    unknowns: routeIsRedirect || route.path === '/*' ? [] : [
      'control purpose and nested actions require running-product reconciliation',
      navigation.entries.length ? 'role candidate from navigation is not a route permission proof' : 'applicable roles are unknown',
      'owner and exact requirement are unassigned in this inventory',
      'no build/role/surface result evidence is attached',
      'matching #3526 evidence is not linked',
    ],
  };
});

const sharedGroups = [...componentRouteCounts.entries()]
  .filter(([, count]) => count > 1)
  .map(([component, routeCount]) => ({
    component,
    routeCount,
    routes: pageRoutes.filter((route) => route.component === component).map(({ path }) => path),
    sharedSurfaceId: `component:${component}`,
    proofStatus: 'untested; retain one consumer context per listed route',
  }))
  .sort((a, b) => a.component.localeCompare(b.component));

const surfacesByRoute = [];
for (const route of routeRecords) {
  if (route.status === 'not_a_surface') continue;
  const surfaceId = `surface:${route.path}`;
  const consumers = [{
    id: route.id,
    route: route.path,
    module: route.moduleLabel,
    roles: route.roles,
    entryPoint: route.entryPoint,
    entryPoints: route.navigationEntries.map(({ path, label, module, roles }) => ({ path, label, module, roles })),
    revision: route.componentRevision,
    ...(route.sharedComponentId ? { sharedProofId: route.sharedComponentId } : {}),
  }];
  surfacesByRoute.push({
    id: surfaceId,
    module: route.moduleLabel,
    type: route.routeKind === 'administration_section_route' ? 'administration section' : 'page',
    purpose: 'unknown',
    roles: route.roles,
    entryPoint: route.entryPoint,
    requirement: 'R9 route and surface coverage; exact criterion unclassified',
    owner: 'unknown',
    revision: route.componentRevision,
    parentId: null,
    consumers,
  });
}

const coverage = buildCoverageReport({
  build: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  roles: [...allRoles, 'Unauthenticated visitor', 'Authenticated member', 'Platform Operator'],
  routes: routeRecords.filter(({ status }) => status !== 'not_a_surface').map((route) => ({
    path: route.path,
    kind: route.routeKind === 'redirect' ? 'redirect' : 'page',
    surfaceId: `surface:${route.path}`,
    sharedComponentId: route.sharedComponentId,
    module: route.moduleLabel,
    revision: route.componentRevision,
  })),
  surfaces: surfacesByRoute,
  evidence: [],
});

const routePageRecords = routeRecords.filter(({ status }) => status !== 'not_a_surface');
const expectedRoleCounts = new Map();
for (const route of routePageRecords) {
  for (const role of route.roles) expectedRoleCounts.set(role, (expectedRoleCounts.get(role) ?? 0) + 1);
}
const reportedRoleCounts = new Map();
for (const entry of coverage.entries) reportedRoleCounts.set(entry.role, (reportedRoleCounts.get(entry.role) ?? 0) + 1);
const roleKeys = new Set([...expectedRoleCounts.keys(), ...reportedRoleCounts.keys()]);
const mismatchedRoles = [...roleKeys].filter((role) => expectedRoleCounts.get(role) !== reportedRoleCounts.get(role));
const expectedEligible = [...expectedRoleCounts.values()].reduce((sum, value) => sum + value, 0);
if (coverage.summary.eligible !== expectedEligible || mismatchedRoles.length > 0) {
  throw new Error(`Coverage totals do not reconcile to the route-role inventory: eligible ${coverage.summary.eligible}/${expectedEligible}; role mismatches ${mismatchedRoles.join(', ') || 'none'}`);
}
const moduleInventory = [...new Set(routePageRecords.map(({ moduleLabel }) => moduleLabel))].sort().map((moduleLabel) => {
  const moduleRoutes = routePageRecords.filter((route) => route.moduleLabel === moduleLabel);
  return {
    module: moduleLabel,
    routeCount: moduleRoutes.length,
    distinctComponents: new Set(moduleRoutes.map(({ component }) => component)).size,
    sharedComponentRoutes: moduleRoutes.filter(({ sharedComponentId }) => sharedComponentId).length,
    directMenuRoutes: moduleRoutes.filter(({ entryPoint, navigationEntries }) => navigationEntries.length > 0 && !entryPoint.startsWith('Nested under')).length,
    routesNeedingEntryPointReconciliation: moduleRoutes.filter(({ entryPoint }) => entryPoint.startsWith('unknown') || entryPoint.startsWith('Nested under')).length,
    routeRows: moduleRoutes.map(({ path, component, roles, roleEvidenceSource, entryPoint, routeKind }) => ({ path, component, roles, roleEvidenceSource, entryPoint, routeKind })),
  };
});

const roleGaps = {
  untestedRoleEntries: coverage.summary.untested,
  entriesWithUnknownRole: coverage.entries.filter(({ role }) => role === 'unknown').length,
  routesWithNoStaticNavigationCandidate: routePageRecords.filter((route) => route.navigationEntries.length === 0 && !adminSectionFor(route.path)).map(({ path, routeKind }) => ({ path, routeKind })),
  routesWithOnlyParentMenuCandidate: routePageRecords.filter(({ entryPoint }) => entryPoint.startsWith('Nested under')).map(({ path, entryPoint }) => ({ path, entryPoint })),
  declaredNavigationRolesRequiringRuntimeConfirmation: [...new Set(routePageRecords.flatMap(({ roles }) => roles.filter((role) => role !== 'unknown' && !role.startsWith('not_applicable'))))].sort(),
  administrationSections: adminEntries.map((section) => ({
    ...section,
    routePattern: `/administration/${section.id}`,
    roleStatus: 'audience category only; verify the actual organization and platform roles in the running app',
  })),
  nestedControls: 'Not inventoried by route parsing; friction walk must open menus, panels, tabs, forms, dialogs, inline editors and generated forms for each applicable role.',
};

const routePathKeys = new Set(routeRecords.map(({ path }) => normalPath(path)));
const navigationAudit = navEntries.map((entry) => {
  const candidatePaths = [entry.pathKey, entry.detailPattern].filter(Boolean);
  const matched = routeRecords.filter(({ path }) => candidatePaths.some((candidate) =>
    normalPath(candidate) === normalPath(path)
      || (candidate.includes(':') && (isParamPrefix(candidate, path) || isParamPrefix(path, candidate)))
      || (path.includes(':') && isParamPrefix(path, candidate))));
  const sections = entry.pathKey === '/administration' ? adminEntries : [];
  const sectionMatches = sections.map((section) => {
    const sectionPath = `/administration/${section.id}`;
    const direct = routePathKeys.has(normalPath(sectionPath));
    const generic = routePathKeys.has('/administration/:section');
    return {
      section: section.id,
      route: sectionPath,
      classification: direct ? 'dedicated route' : generic ? 'generic administration route; verify section resolution' : 'no matching route',
    };
  });
  return {
    path: entry.path,
    module: entry.module,
    label: entry.label,
    placement: entry.placement,
    audience: entry.audience,
    roles: entry.roles,
    feature: entry.feature,
    unlessFeature: entry.unlessFeature,
    permission: entry.permission,
    routes: matched.map(({ path, routeKind, component }) => ({ path, routeKind, component })),
    classification: matched.length > 0 ? 'matched' : 'navigation entry has no static route match',
    administrationSections: sectionMatches,
  };
});

const administrationSectionAudit = navigationAudit.flatMap(({ administrationSections }) => administrationSections)
  .filter((section) => section.classification !== 'not applicable');
const administrationSectionClassification = new Map(administrationSectionAudit.map((section) => [section.section, section.classification]));
roleGaps.administrationSections = roleGaps.administrationSections.map((section) => ({
  ...section,
  routeClassification: administrationSectionClassification.get(section.id) ?? 'not linked from navigation registry',
}));

const fictionalRoleCases = [
  {
    ticket: 3571,
    id: 'fake-purchase-approval-handover',
    build: coverage.build,
    roles: [
      { label: 'Fictional requester', candidateRole: 'Engineer', fictionalPerson: 'Nadia Demo' },
      { label: 'Fictional approver', candidateRole: 'Finance', fictionalPerson: 'Bima Demo' },
    ],
    record: { label: 'PPE restock request DEMO-01', supplier: 'Fictional Safety Supply', project: 'Demo project only' },
    checks: [
      'Requester starts from the normal menu and sees the assigned approval created from the purchase.',
      'The next owner and stage are visible to each role.',
      'Supplier prerequisites are explicit before submission.',
      'The intended approver receives the item in the assigned queue.',
      'A disallowed viewer cannot see the record or attachment.',
    ],
    result: 'untested: fictional scenario only; role/access/recipient behavior not inferred from source inventory',
  },
  {
    ticket: 3571,
    id: 'fake-crew-attendance-handover',
    build: coverage.build,
    roles: [
      { label: 'Fictional attendance recorder', candidateRole: 'Engineer', fictionalPerson: 'Sari Demo' },
      { label: 'Fictional attendance reviewer', candidateRole: 'Project Manager', fictionalPerson: 'Danu Demo' },
    ],
    record: { label: 'North site morning crew DEMO-02', worker: 'Worker Example 1', date: '2026-12-15' },
    checks: [
      'Recorder starts from the normal menu and records attendance for the fictional crew.',
      'The reviewer can find the saved attendance from their own role entry point.',
      'A disallowed viewer cannot open the attendance record.',
      'The first action and its result are visible while other sections load.',
    ],
    result: 'untested: fictional scenario only; attendance visibility not inferred from source inventory',
  },
  {
    ticket: 3571,
    id: 'fake-claim-evidence-handover',
    build: coverage.build,
    roles: [
      { label: 'Fictional claimant', candidateRole: 'Engineer', fictionalPerson: 'Tono Demo' },
      { label: 'Fictional reviewer', candidateRole: 'Finance', fictionalPerson: 'Ayu Demo' },
    ],
    record: { label: 'Travel claim DEMO-03', attachment: 'sample-receipt-demo.pdf', amount: 'fictional placeholder; no money assertion' },
    checks: [
      'Claimant adds synthetic evidence from the normal claim workflow.',
      'The intended reviewer can see the evidence on the claim.',
      'A disallowed viewer cannot view the evidence.',
      'The saved outcome and retry path are recorded without using real customer data.',
    ],
    result: 'untested: fictional scenario only; evidence access not inferred from source inventory',
  },
];

const runningProductCommands = {
  start: 'cd pmo-portal && npm run dev -- --host 127.0.0.1',
  routeRoleRender: 'node scripts/proof.mjs <route> --ref <matching-live-ReUI-reference> --as <seed-email-for-this-role> --base http://localhost:5173 --out docs/private/proof/renders/<role>/<surface>',
  nestedState: 'Repeat the routeRoleRender command with one or more --click <visible-control-selector> options for each menu, tab, panel, dialog, generated form and inline editor; save separate evidence per resulting surface id.',
  affectedBrowserList: 'node scripts/affected-e2e.mjs --base origin/dev',
  centralPerformanceReconciliation: 'Run matched route-role checks with #3526 evidence on the exclusive test box; this worker did not run a browser, box or performance comparison.',
  constraint: 'Use a real seed account for the candidate role. If no seed role exists, leave it untested; do not substitute Admin or infer access from menu metadata.',
};
const coverageByRole = Object.fromEntries([...new Set(coverage.entries.map(({ role }) => role))].sort().map((role) => [
  role,
  {
    eligible: coverage.entries.filter((entry) => entry.role === role).length,
    verified: coverage.entries.filter((entry) => entry.role === role && entry.status === 'verified').length,
    failed: coverage.entries.filter((entry) => entry.role === role && entry.status === 'failed').length,
    untested: coverage.entries.filter((entry) => entry.role === role && entry.status === 'untested').length,
    excepted: coverage.entries.filter((entry) => entry.role === role && entry.status === 'excepted').length,
  },
]));

const report = {
  generatedAt: new Date().toISOString(),
  build: coverage.build,
  sourceRevision: gitBlob(routeTableFile),
  navigationRevision: gitBlob(navigationFile),
  routeSource: 'pmo-portal/appRoutes.tsx appRouteConfig and pmo-portal/App.tsx createAppRouter public route declarations',
  navigationSource: 'pmo-portal/src/components/shell/navRegistry.ts NAV_REGISTRY and ADMINISTRATION_ENTRIES',
  evidenceFields: coverage.requiredEvidenceFields,
  routeCounts: {
    declaredRoutes: rawRoutes.length,
    redirectRoutes: routeRecords.filter(({ routeKind }) => routeKind === 'redirect').length,
    shellEntries: routeRecords.filter(({ routeKind }) => routeKind === 'shell_entry').length,
    eligibleRoutePatterns: routePageRecords.length,
    uniqueRouteSurfaces: surfacesByRoute.length,
    uniquePageComponents: new Set(routePageRecords.map(({ component }) => component)).size,
    sharedComponents: sharedGroups.length,
    administrationSectionRoutes: routePageRecords.filter(({ routeKind }) => routeKind === 'administration_section_route').length,
    administrationMenuSections: adminEntries.length,
  },
  coverageSummary: coverage.summary,
  coverageEntries: coverage.entries,
  coverageByRole,
  coverageByModule: coverage.byModule,
  coverageScope: {
    eligibleUnit: 'one unique declared route surface per statically identified candidate role',
    totalAssertedAgainstRouteRows: expectedEligible,
    reconciliation: 'coverage entries and candidate role counts equal routeRows.roles exactly',
    nestedSurfaces: 'unknown and excluded until running-product reconciliation identifies each menu, panel, tab, dialog, generated form and inline editor',
  },
  openSurfaceIds: coverage.openSurfaceIds,
  navigationAudit,
  moduleInventory,
  routes: routeRecords,
  sharedGroups,
  roleGaps,
  fictionalRoleCases,
  runningProductCommands,
  performanceGaps: {
    ticket: 3526,
    routeRolePairsMissingMatchedEvidence: coverage.summary.eligible,
    status: 'unmatched until central route/role/build comparison; inventory lists direct component import footprint only',
    affectedLazyImportLimitation: 'Nested dynamic imports and actual production transfer require the current build manifest and network trace.',
    existingOverages: 'unknown until matched to the accepted #3526 baseline',
    newlyIntroducedOverages: 'unknown until matched candidate comparison is run',
  },
  limitations: [
    'Static source extraction does not establish what the running application exposes or what a role can do.',
    'Navigation audiences are candidates; feature, permission, data and organization gates require live checks.',
    'No evidence file, observed result or owner-approved exception is included, so all eligible entries remain untested.',
    'Component sharing is a candidate grouping; inspect distinct tabs and role variants before treating routes as aliases.',
  ],
};

const json = `${JSON.stringify(report, null, 2)}\n`;
const outputDirectoryIndex = process.argv.indexOf('--out-dir');
if (outputDirectoryIndex !== -1) {
  const outputDirectory = resolve(process.argv[outputDirectoryIndex + 1] ?? '');
  if (outputDirectory === root || outputDirectory.startsWith(`${root}/`)) {
    throw new Error('Private inventory outputs must be outside the tracked repository.');
  }
  mkdirSync(outputDirectory, { recursive: true });
  writeFileSync(join(outputDirectory, 'source-inventory.json'), json, { mode: 0o600 });
  writeFileSync(join(outputDirectory, 'module-inventory.json'), `${JSON.stringify({ build: report.build, modules: moduleInventory, routes: routeRecords, coverageEntries: coverage.entries }, null, 2)}\n`, { mode: 0o600 });
  writeFileSync(join(outputDirectory, 'role-gaps.json'), `${JSON.stringify({ build: report.build, summary: report.coverageSummary, coverageScope: report.coverageScope, coverageByRole, coverageByModule: report.coverageByModule, openSurfaceIds: report.openSurfaceIds, roleGaps, navigationAudit, performanceGaps: report.performanceGaps }, null, 2)}\n`, { mode: 0o600 });
  writeFileSync(join(outputDirectory, 'fictional-3571-cases.json'), `${JSON.stringify(fictionalRoleCases, null, 2)}\n`, { mode: 0o600 });
  const commands = Object.entries(runningProductCommands).map(([label, command]) => `- **${label}:** \`${command}\``).join('\n');
  writeFileSync(join(outputDirectory, 'reconciliation-commands.md'), `# Central running-product reconciliation\n\nSource build: \`${report.build}\`. The source inventory is a candidate map, not a runtime result. All ${report.coverageSummary.eligible} route-role entries are currently untested; nested surfaces are an additional unknown denominator pending the product walk.\n\n${commands}\n\nFor each route and candidate role, begin from the role's actual menu or a documented in-product link. Visit every listed entry point for that route, then follow the task goal without route hints. Open every nested menu, tab, panel, drawer, dialog, generated form and inline editor. Record one evidence file per build, role, surface and consumer with: build, role, surfaceId, consumerId, revision, file, checksRun, observedResults and result. Capture the route's shared package consumers and affected lazy imports. Link matched #3526 evidence; leave old and new overages separately unknown until the same baseline and candidate comparison is complete.\n\nA redirect is reconciled to its destination and excluded from the unique surface denominator. Aliases on one route contribute once to that surface-role entry while each entry point is checked. A shared component keeps consumer-specific checks. A role-only nested form is counted for its applicable role only. A changed actual page component source changes its revision and invalidates earlier proof.\n\n## Fixture role handovers for #3571\n\nThe synthetic scenarios in \`fictional-3571-cases.json\` are test prompts only. They do not assert product access or approval policy. Do not replace an unavailable candidate-role seed with an administrator; leave that evidence untested.\n`, { mode: 0o600 });
  const roleRows = Object.entries(coverageByRole).map(([role, counts]) => `| ${role} | ${counts.eligible} | ${counts.verified} | ${counts.failed} | ${counts.untested} | ${counts.excepted} |`).join('\n');
  const moduleRows = moduleInventory.map(({ module, routeCount, distinctComponents, sharedComponentRoutes, directMenuRoutes, routesNeedingEntryPointReconciliation }) =>
    `| ${module} | ${routeCount} | ${distinctComponents} | ${sharedComponentRoutes} | ${directMenuRoutes} | ${routesNeedingEntryPointReconciliation} |`).join('\n');
  const directAdmin = roleGaps.administrationSections.filter(({ routeClassification }) => routeClassification === 'dedicated route').length;
  const genericAdmin = roleGaps.administrationSections.filter(({ routeClassification }) => routeClassification.startsWith('generic administration route')).length;
  writeFileSync(join(outputDirectory, 'module-inventory.md'), `# Initial route and module inventory\n\nBuild: \`${report.build}\` · route-table source: \`${report.sourceRevision}\` · navigation source: \`${report.navigationRevision}\`. Generated from \`${report.routeSource}\` and \`${report.navigationSource}\`. This is static source evidence; actual role access, nested controls and runtime navigation remain unverified.\n\n## Counts\n\n- ${report.routeCounts.declaredRoutes} route declarations, including ${report.routeCounts.redirectRoutes} redirects and ${report.routeCounts.shellEntries} shell entry.\n- ${report.routeCounts.eligibleRoutePatterns} eligible route patterns, each held as a distinct candidate surface; ${report.routeCounts.uniquePageComponents} page components and ${report.routeCounts.sharedComponents} components reused across route patterns.\n- ${report.routeCounts.administrationSectionRoutes} administration route patterns and ${report.routeCounts.administrationMenuSections} administration menu sections (${directAdmin} dedicated route matches, ${genericAdmin} through the generic section route).\n- ${report.coverageSummary.eligible} route-role entries: ${report.coverageSummary.verified} verified, ${report.coverageSummary.failed} failed, ${report.coverageSummary.untested} untested, ${report.coverageSummary.excepted} accepted exceptions. Counts reconcile to eligible.\n- ${Object.keys(moduleInventory).length} candidate module groups; route families without a navigation item remain visible as their top-level route group.\n\n## Candidate role totals\n\n| Role candidate | Eligible | Verified | Failed | Untested | Excepted |\n|---|---:|---:|---:|---:|---:|\n${roleRows}\n\n## Route groups\n\n| Module or route family | Route patterns | Components | Shared component routes | Direct menu candidates | Entry point gaps |\n|---|---:|---:|---:|---:|---:|\n${moduleRows}\n\nSee \`source-inventory.json\` for every route, candidate roles, navigation entries, section, source line/revision, component import footprint, lazy imports and unmatched #3526 evidence. See \`role-gaps.json\` for unknown roles and entries without a static menu candidate.\n`, { mode: 0o600 });
  for (const filename of ['source-inventory.json', 'module-inventory.json', 'role-gaps.json', 'fictional-3571-cases.json', 'reconciliation-commands.md', 'module-inventory.md']) {
    chmodSync(join(outputDirectory, filename), 0o600);
  }
  process.stdout.write(`Wrote private inventory outputs to ${outputDirectory}\n`);
} else {
  process.stdout.write(json);
}
