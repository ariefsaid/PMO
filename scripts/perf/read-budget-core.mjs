/* global document, location */
/** Count the sweep's data endpoints, including RPC POSTs, excluding auth/static/preflight. */
export function readName(url, method, origin) {
  const u = new URL(url);
  if (u.origin !== new URL(origin).origin || method === 'OPTIONS') return null;
  return /^\/(rest|functions|storage)\/v1\//u.test(u.pathname) ? u.pathname : null;
}

export function compareBudget(actual, ceiling) {
  if (![ceiling.first, ceiling.total].every(Number.isInteger)) throw new Error('unmeasured ceiling');
  const failures = ['first', 'total'].filter((phase) => actual[phase] > ceiling[phase])
    .map((phase) => `${phase}=${actual[phase]} ceiling=${ceiling[phase]}`);
  return failures.length ? [...failures, `reads: ${(actual.names ?? []).join(', ')}`] : [];
}

export function lowerBudget(ceiling, actual) {
  compareBudget(actual, ceiling);
  return { ...ceiling, first: Math.min(ceiling.first, actual.first), total: Math.min(ceiling.total, actual.total) };
}

export function validateRatchet(before, after) {
  for (const row of after.routes) {
    if (![row.first, row.total].every((n) => Number.isInteger(n) && n >= 0)) throw new Error(`unmeasured: ${row.route} ${row.role}`);
  }
  for (const previous of before.routes) {
    const current = after.routes.find((row) => row.route === previous.route && row.role === previous.role);
    if (!current) throw new Error(`removed budget: ${previous.route} ${previous.role}`);
    if ((current.first > previous.first || current.total > previous.total)
      && (!current.reason?.trim() || current.reason === previous.reason)) {
      throw new Error(`ceiling increase requires a new written reason: ${previous.route} ${previous.role}`);
    }
  }
}

export function screenReady() {
const main = document.querySelector('main');
if (!main || main.querySelector('[aria-busy="true"],.animate-pulse,[data-testid*="loading"],[data-testid*="skeleton"]')) return false;
if ([...main.querySelectorAll('[role="status"]')].some((el) => /loading|memuat/iu.test(el.textContent ?? ''))) return false;
const heading = [...main.querySelectorAll('h1:not(.sr-only)')].some((el) => el.getBoundingClientRect().height > 0);
// Only these two sweep routes lack an h1. Do not accept the empty auth/suspense shell.
return heading || (['/', '/finance'].includes(location.pathname) && main.textContent.trim().length > 200);
}

/** Fail on incomplete loads; never turn a timeout into a misleading low count. */
export async function measureReads(page, url, apiOrigin) {
  const reads = [];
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
      const ready = await page.evaluate(screenReady);
      if (ready && reads.length && !pending.size && Date.now() - last >= 800) return;
      await page.waitForTimeout(100);
    }
    const shell = await page.evaluate(() => document.querySelector('main')?.innerText.slice(0, 300) ?? 'no main').catch(() => '?');
    throw new Error(`data did not settle: ${url} pending=${pending.size} main=${JSON.stringify(shell)}: ${reads.join(', ')}`);
  };
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await settle();
    if (new URL(page.url()).pathname !== new URL(url).pathname) throw new Error(`redirected: ${page.url()}`);
    const first = reads.length;
    for (let step = 0; step < 1000; step++) {
      const moved = await page.evaluate(() => {
        let changed = false;
        for (const el of [document.scrollingElement, ...document.querySelectorAll('main, main *')]) {
          if (!el || el.clientHeight < 1 || el.scrollHeight <= el.clientHeight) continue;
          const before = el.scrollTop;
          el.scrollTop += Math.max(1, el.clientHeight * 0.8);
          changed ||= el.scrollTop !== before;
        }
        return changed;
      });
      await page.waitForTimeout(100); await settle();
      if (!moved) return { first, total: reads.length, names: reads };
    }
    throw new Error(`scroll did not reach bottom: ${url} reads=${reads.length}`);
  } finally {
    page.off('request', started); page.off('requestfinished', finished); page.off('requestfailed', finished);
  }
}
