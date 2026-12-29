/* global document, location, window, innerHeight, MutationObserver, requestAnimationFrame, XMLHttpRequest */
/** Count the sweep's data endpoints, including RPC POSTs, excluding auth/static/preflight. */
export function readName(url, method, origin) {
  const u = new URL(url);
  if (u.origin !== new URL(origin).origin || method === 'OPTIONS') return null;
  return /^\/(rest|functions|storage)\/v1\//u.test(u.pathname) ? u.pathname : null;
}

export function isUnsettled(ceiling) {
  return ceiling.status === 'unsettled' && ceiling.first === null && ceiling.total === null && /^#\d+$/u.test(ceiling.issue ?? '');
}

export function selectBudgetRows(rows, { full = false, release = false } = {}) {
  const ranked = [...rows].sort((a, b) => (b.total ?? 0) - (a.total ?? 0) || (b.first ?? 0) - (a.first ?? 0));
  return full || release ? ranked : ranked.filter((row) => !row.route.includes(':') && row.role !== 'field').slice(0, 20);
}

/** Existing pairs use their measured ceilings; pairs absent from the baseline start at the target. */
export function applyBaseline(catalogue, baseline) {
  const byPair = new Map(baseline.map((row) => [JSON.stringify([row.route, row.role]), row]));
  return catalogue.map((row) => {
    const recorded = byPair.get(JSON.stringify([row.route, row.role]));
    return { ...row, first: recorded?.first ?? 8, total: recorded?.total ?? 15, status: 'measured' };
  });
}

export function validateCatalogueCoverage(catalogue, baseline) {
  const keys = new Set(catalogue.map((row) => JSON.stringify([row.route, row.role])));
  for (const row of baseline) {
    if (!keys.has(JSON.stringify([row.route, row.role]))) throw new Error(`missing from route catalogue: ${row.route} ${row.role}`);
  }
}

export function compareBudget(actual, ceiling) {
  if (isUnsettled(ceiling)) return [`unsettled: ${ceiling.issue}; measurement required`];
  if (![ceiling.first, ceiling.total].every(Number.isInteger)) throw new Error('unmeasured ceiling');
  const limits = { first: ceiling.first, total: ceiling.total };
  const failures = ['first', 'total'].filter((phase) => actual[phase] > limits[phase])
    .map((phase) => `${phase}=${actual[phase]} ceiling=${limits[phase]}`);
  return failures.length ? [...failures, `reads: ${(actual.names ?? []).join(', ')}`] : [];
}

/** Report target gaps separately from the adopted ceiling; blocking enforces the ceiling. */
export function reportBudget(actual, ceiling, hasBaseline, blocking = false) {
  const label = `${ceiling.role} ${ceiling.route}`;
  const messages = [];
  if (actual.first > 8 || actual.total > 15) messages.push(`${label}: over budget first=${actual.first} total=${actual.total} target=8/15`);
  if (!hasBaseline) messages.push(`${label}: no baseline`);
  const regressions = compareBudget(actual, ceiling);
  if (regressions.length) messages.push(`${label}: ${regressions.join('; ')}`);
  return { messages, failed: blocking && (!hasBaseline || regressions.length > 0) };
}

/** A baseline is usable only if every selected role and route was measured exactly once. */
export function capturedBaseline(selected, results, failures) {
  const key = (row) => JSON.stringify([row.route, row.role]);
  const byPair = new Map(results.map((row) => [key(row), row]));
  if (failures.length || results.length !== selected.length || byPair.size !== selected.length
      || selected.some((row) => !byPair.has(key(row)))) throw new Error('incomplete baseline sweep');
  return { routes: selected.map((row) => {
    const result = byPair.get(key(row));
    if (![result.first, result.total].every((value) => Number.isInteger(value) && value >= 0)) throw new Error('incomplete baseline sweep');
    return { route: row.route, role: row.role, first: result.first, total: result.total, scrolled: true };
  }) };
}

export function lowerBudget(ceiling, actual) {
  if (isUnsettled(ceiling)) {
    const updated = { ...ceiling, first: actual.first, total: actual.total, status: 'measured' };
    delete updated.issue; delete updated.reason;
    return updated;
  }
  compareBudget(actual, ceiling);
  return { ...ceiling, first: Math.min(ceiling.first, actual.first), total: Math.min(ceiling.total, actual.total) };
}

const redirectBudgetRenames = new Map([
  ['/administration/clearance', '/clearance'],
  ['/administration/clearance/:personId', '/clearance/:personId'],
  ['/equipment/expiring', '/expiring-documents'],
  ['/equipment/people/:personId', '/people/:personId'],
]);

export function validateRatchet(before, after) {
  const keys = new Set();
  for (const row of after.routes) {
    if (row.status === 'unsettled' && !isUnsettled(row)) throw new Error(`unsettled requires null ceilings and an issue: ${row.route} ${row.role}`);
    if (!isUnsettled(row) && ![row.first, row.total].every((n) => Number.isInteger(n) && n >= 0)) throw new Error(`unmeasured: ${row.route} ${row.role}`);
    const key = `${row.route}\u0000${row.role}`;
    if (keys.has(key)) throw new Error(`duplicate budget: ${row.route} ${row.role}`);
    keys.add(key);
    const existed = before.routes.some((previous) => previous.role === row.role
      && (previous.route === row.route || redirectBudgetRenames.get(previous.route) === row.route));
    if (!existed && (isUnsettled(row) || row.first > 8 || row.total > 15)) {
      throw new Error(`new route over budget: ${row.route} ${row.role}`);
    }
  }
  for (const previous of before.routes) {
    const current = after.routes.find((row) => row.route === previous.route && row.role === previous.role)
      ?? (redirectBudgetRenames.has(previous.route)
        ? after.routes.find((row) => row.route === redirectBudgetRenames.get(previous.route) && row.role === previous.role)
        : undefined);
    if (!current) throw new Error(`removed budget: ${previous.route} ${previous.role}`);
    const renamed = current.route !== previous.route;
    if (renamed && (current.first !== previous.first || current.total !== previous.total || current.expectedOutcome !== previous.expectedOutcome)) {
      throw new Error(`redirect rename changed ceiling: ${previous.route} -> ${current.route} ${previous.role}`);
    }
    if ((Number.isInteger(previous.first) && current.first > previous.first)
      || (Number.isInteger(previous.total) && current.total > previous.total)
      || (!isUnsettled(previous) && isUnsettled(current))) {
      throw new Error(`ceiling increase: ${previous.route} ${previous.role}`);
    }
  }
}

/** Fixed rich-seed access contract: legacy Engineer/field roles do not see prices.
 * PurchaseOrderPrint reads purchase_orders, whose shipped restrictive price gate denies these roles.
 */
export function expectedOutcome(route, role) {
  // App.WorkInHandAccessRoute + policy.workInHand: Finance/Executive/Admin/PM only.
  if (['/projects/work-in-hand', '/finance/work-in-hand'].includes(route) && ['engineer', 'field'].includes(role)) return 'denied';
  // ViewBuilder + policy.userView: the fixed saved-view fixture is Admin-owned (seed W.5).
  if (route === '/views/:viewId/edit' && role !== 'admin') return 'denied';
  // Administration's operator-only panels; the performance seed roles are not platform operators.
  if (['/administration/features', '/administration/usage'].includes(route)) return 'denied';
  if (role === 'executive' && ['/administration/document-categories', '/administration/exchange-rates', '/administration/scheduled-reports'].includes(route)) return 'denied';
  return route === '/procurement/:procurementId/purchase-orders/:orderId/print'
    && ['engineer', 'field'].includes(role) ? 'denied' : 'content';
}

export function screenReady(expected = 'content') {
  const options = typeof expected === 'object' && expected !== null ? expected : { outcome: expected };
  const outcome = options.outcome ?? 'content';
  const activityMarkerViewport = options.activityMarkerViewport !== false;
  const activityRoute = /^\/projects\/[^/]+\/(?:activity|history)\/?$/u.test(globalThis.location?.pathname ?? '');
  if (activityRoute) {
    const visible = (el, requireViewport = true) => {
      if (!el || el.isConnected === false) return false;
      for (let node = el; node; node = node.parentElement) {
        if (node.hidden || node.inert || node.hasAttribute?.('hidden') || node.hasAttribute?.('inert')
          || node.getAttribute?.('aria-hidden') === 'true') return false;
        const style = globalThis.getComputedStyle?.(node);
        if (style?.display === 'none' || ['hidden', 'collapse'].includes(style?.visibility)
          || (style?.opacity !== '' && Number(style?.opacity) === 0)) return false;
      }
      const rect = el.getBoundingClientRect();
      const right = rect.right ?? rect.left + rect.width;
      const bottom = rect.bottom ?? rect.top + rect.height;
      const width = globalThis.innerWidth ?? globalThis.document?.documentElement?.clientWidth ?? Infinity;
      const height = globalThis.innerHeight ?? globalThis.document?.documentElement?.clientHeight ?? Infinity;
      return rect.width > 0 && rect.height > 0 && (!requireViewport
        || (right > 0 && bottom > 0 && rect.left < width && rect.top < height));
    };
    const dialogs = globalThis.document?.querySelectorAll?.('[role="dialog"]') ?? [];
    return [...dialogs].some((dialog) => visible(dialog)
      && [...dialog.querySelectorAll('[data-testid="record-history"]')].some((history) =>
        visible(history, activityMarkerViewport) && history.getAttribute('data-first-content') === 'ready'));
  }
  const root = document.querySelector('main') ?? document.body;
  if (!root) return false;
  const visible = (el) => el.getBoundingClientRect().height >= 2 && el.getBoundingClientRect().width >= 2;
  const text = (root.innerText ?? root.textContent ?? '').trim();
  const alert = [...root.querySelectorAll('[role="alert"]')].some(visible);
  const headings = [...root.querySelectorAll('h1:not(.sr-only)')].filter(visible);
  if (headings.some((el) => /^(something went wrong|ada yang salah|terjadi kesalahan)$/iu.test((el.textContent ?? '').trim()))) return false;
  const denied = /you cannot edit this view|you don't have access|access denied|operator-only access|work in hand is available to finance, executive, admin,\s+and project managers|tidak.*akses|anda tidak dapat mengedit/iu.test(text);
  if (outcome === 'denied') return alert || denied;
  if (alert || denied) return true;
  const firstContent = root.querySelector?.('[data-first-content]');
  if (firstContent) return visible(firstContent) && firstContent.getAttribute('data-first-content') === 'ready';
  const inView = (el) => {
    const rect = el.getBoundingClientRect();
    return rect.height > 0 && rect.width > 0 && rect.bottom > 0 && rect.top < innerHeight;
  };
  const loading = [...root.querySelectorAll('[aria-busy="true"],.animate-pulse,[data-testid*="loading"],[data-testid*="skeleton"]')].some(inView)
    || [...root.querySelectorAll('[role="status"]')].some((el) => inView(el) && /loading|memuat/iu.test(el.textContent ?? ''));
  return !loading && (headings.length > 0 || text.length > 80);
}

/** Installed before navigation. The mutation callback snapshots started reads at first content,
 * independently of pending background requests and the later settle/scroll phase. */
export function installReadObserver(apiOrigin, outcome, ready, nameOfRead) {
  const state = window.__readBudget = { first: null, started: 0 };
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const value = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(value, window.location?.href ?? apiOrigin).href;
    const method = init?.method ?? input?.method ?? 'GET';
    if (nameOfRead(url, method, apiOrigin)) state.started++;
    return originalFetch(input, init);
  };
  if (typeof XMLHttpRequest !== 'undefined') {
    const requests = new WeakMap();
    const open = XMLHttpRequest.prototype.open;
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url, ...args) {
      requests.set(this, { method, url: new URL(url, location.href).href });
      return open.call(this, method, url, ...args);
    };
    XMLHttpRequest.prototype.send = function (...args) {
      const request = requests.get(this);
      if (request && nameOfRead(request.url, request.method, apiOrigin)) state.started++;
      return send.apply(this, args);
    };
  }
  const observer = new MutationObserver(check);
  function check() {
    if (state.first !== null || !ready(outcome)) return;
    state.first = state.started;
    observer.disconnect();
  }
  observer.observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
  function frame() { check(); if (state.first === null) requestAnimationFrame(frame); }
  requestAnimationFrame(frame);
}

/** A bad route must not prevent measurement of the remaining catalogue pairs. */
export async function measurePairs(pairs, measure) {
  const results = [];
  const failures = [];
  let cursor = 0;
  await Promise.all([0, 1].map(async () => {
    while (cursor < pairs.length) {
      const row = pairs[cursor++];
      try { results.push({ route: row.route, role: row.role, ...await measure(row) }); }
      catch (error) { failures.push(`${row.route} ${row.role}: ${error.message}`); }
    }
  }));
  return { results, failures };
}

/** Walk rendered scroll surfaces; Activity walks its ready dialog, not the page behind it. */
export function scrollPage() {
  const activityRoute = /^\/projects\/[^/]+\/(?:activity|history)\/?$/u.test(globalThis.location?.pathname ?? '');
  let surfaces;
  if (activityRoute) {
    const visible = (el, requireViewport = true) => {
      if (!el || el.isConnected === false) return false;
      for (let node = el; node; node = node.parentElement) {
        if (node.hidden || node.inert || node.hasAttribute?.('hidden') || node.hasAttribute?.('inert')
          || node.getAttribute?.('aria-hidden') === 'true') return false;
        const style = globalThis.getComputedStyle?.(node);
        if (style?.display === 'none' || ['hidden', 'collapse'].includes(style?.visibility)
          || (style?.opacity !== '' && Number(style?.opacity) === 0)) return false;
      }
      const rect = el.getBoundingClientRect();
      const right = rect.right ?? rect.left + rect.width;
      const bottom = rect.bottom ?? rect.top + rect.height;
      const width = globalThis.innerWidth ?? document.documentElement?.clientWidth ?? Infinity;
      const height = globalThis.innerHeight ?? document.documentElement?.clientHeight ?? Infinity;
      return rect.width > 0 && rect.height > 0 && (!requireViewport
        || (right > 0 && bottom > 0 && rect.left < width && rect.top < height));
    };
    const dialog = [...document.querySelectorAll('[role="dialog"]')].find((candidate) => visible(candidate)
      && [...candidate.querySelectorAll('[data-testid="record-history"]')].some((history) =>
        visible(history, false) && history.getAttribute('data-first-content') === 'ready'));
    if (!dialog) return false;
    surfaces = [dialog, ...dialog.querySelectorAll('*')];
  } else {
    surfaces = [document.scrollingElement, ...document.querySelectorAll('main, main *, body, body *')];
  }
  let changed = false;
  for (const el of new Set(surfaces)) {
    if (!el || el.clientHeight < 2 || el.scrollHeight <= el.clientHeight) continue;
    const before = el.scrollTop;
    el.scrollTop += Math.max(1, el.clientHeight * 0.8);
    changed ||= el.scrollTop !== before;
  }
  return changed;
}

/** Fail on incomplete loads; never turn a timeout into a misleading low count. */
export async function measureReads(page, url, apiOrigin, outcome = 'content') {
  if (!['content', 'denied'].includes(outcome)) throw new Error(`invalid expected outcome: ${outcome}`);
  const activityRoute = /^\/projects\/[^/]+\/(?:activity|history)\/?$/u.test(new URL(url).pathname);
  await page.addInitScript(`(${installReadObserver.toString()})(${JSON.stringify(apiOrigin)}, ${JSON.stringify(outcome)}, ${screenReady.toString()}, ${readName.toString()});`);
  const reads = [];
  let walkSteps = 0;
  const pending = new Set();
  let last = Date.now();
  const started = (request) => {
    if (!['fetch', 'xhr'].includes(request.resourceType())) return;
    const name = readName(request.url(), request.method(), apiOrigin);
    if (!name) return;
    reads.push(`${request.method()} ${name}`); pending.add(request); last = Date.now();
  };
  const finished = (request) => { if (pending.delete(request)) last = Date.now(); };
  page.on('request', started); page.on('requestfinished', finished); page.on('requestfailed', finished);
  const settle = async () => {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const ready = await page.evaluate(() => window.__readBudget?.first !== null && window.__readBudget?.first !== undefined);
      const outcomeReady = !activityRoute || await page.evaluate(screenReady, { outcome, activityMarkerViewport: false });
      if (ready && outcomeReady && reads.length && !pending.size && Date.now() - last >= 800) return;
      await page.waitForTimeout(100);
    }
    const shell = await page.evaluate(() => document.querySelector('main')?.innerText.slice(0, 300) ?? 'no main').catch(() => '?');
    throw new Error(`data did not settle: ${url} pending=${pending.size} main=${JSON.stringify(shell)}: ${reads.join(', ')}`);
  };
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    if (outcome === 'denied') {
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline) {
        const first = await page.evaluate(() => window.__readBudget?.first);
        if (Number.isInteger(first)) {
          if (new URL(page.url()).pathname !== new URL(url).pathname || first > reads.length) throw new Error(`invalid denied snapshot: ${url}`);
          return { first, total: first, names: reads.slice(0, first), walkSteps: 0 };
        }
        await page.waitForTimeout(100);
      }
      throw new Error(`expected denied state did not appear: ${url}`);
    }
    await settle();
    if (new URL(page.url()).pathname !== new URL(url).pathname) throw new Error(`redirected: ${page.url()}`);
    const first = await page.evaluate(() => window.__readBudget?.first);
    if (!Number.isInteger(first) || first > reads.length) throw new Error(`missing/invalid first-content snapshot: ${url}`);
    for (let step = 0; step < 1000; step++) {
      walkSteps = step + 1;
      const moved = await page.evaluate(scrollPage);
      await page.waitForTimeout(100); await settle();
      if (!moved) return { first, total: reads.length, names: reads, walkSteps };
    }
    throw new Error(`scroll did not reach bottom: ${url} reads=${reads.length}`);
  } catch (error) {
    error.walkSteps = walkSteps;
    throw error;
  } finally {
    page.off('request', started); page.off('requestfinished', finished); page.off('requestfailed', finished);
  }
}
