/** Shared browser observer for route sweeps and paired startup probes. */
export function routeSweepObserver(apiOrigin = '127.0.0.1:54321') {
  return `(() => {
  const S = window.__sw = { reads: [], inflight: 0, peak: 0, lastApi: 0, lastMut: 0, shell: null, heading: null, first: null, firstViewport: null };
  const ORIGIN = ${JSON.stringify(apiOrigin)};
  const of = window.fetch.bind(window);
  window.fetch = function (input, init) {
    let url = ''; let method = 'GET';
    try { url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url; method = (init && init.method) || (input && input.method) || 'GET'; } catch {}
    if (!url.includes(ORIGIN) || url.includes('/auth/v1')) return of(input, init);
    const u = new URL(url); const rec = { m: method, u: u.pathname.replace(/^\\/rest\\/v1\\//, '') + (u.pathname.includes('/rpc/') ? '' : ''), s: performance.now(), e: null, q: u.search.slice(0,200) };
    S.reads.push(rec); S.inflight++; S.peak = Math.max(S.peak, S.inflight); S.lastApi = rec.s;
    const done = () => { rec.e = performance.now(); S.inflight--; S.lastApi = rec.e; };
    return of(input, init).then((r) => { done(); return r; }, (err) => { done(); throw err; });
  };
  const LOAD = /loading|memuat/i;
  function visible(el) { const r = el.getBoundingClientRect(); return r.height > 0 && r.width > 0; }
  function busy(main) {
    if (main.querySelector('[aria-busy="true"],.animate-pulse,[data-testid*="loading"],[data-testid*="skeleton"]')) return true;
    for (const s of main.querySelectorAll('[role="status"]')) if (LOAD.test(s.textContent || '')) return true;
    return false;
  }
  function check() {
    const now = performance.now();
    if (S.shell === null && document.querySelector('nav') && visible(document.querySelector('nav'))) S.shell = now;
    const main = document.querySelector('main');
    if (!main) return;
    const h = [...main.querySelectorAll('h1:not(.sr-only)')].find(visible);
    if (h && S.heading === null) S.heading = now;
    if (h && S.first === null && !busy(main)) S.first = now;
    // A deferred section below the screen must not hold the first-screen milestone.
    // Keep the original whole-main milestone above for comparison with earlier sweeps.
    const inView = (el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.width > 0 && r.bottom > 0 && r.top < innerHeight; };
    const loading = [...main.querySelectorAll('[aria-busy="true"],.animate-pulse,[data-testid*="loading"],[data-testid*="skeleton"]')].some(inView)
      || [...main.querySelectorAll('[role="status"]')].some(el => inView(el) && LOAD.test(el.textContent || ''));
    // A page can name its first useful content explicitly while secondary panels keep loading.
    // Unmarked pages retain the viewport-wide loading check.
    const firstContent = main.querySelector('[data-first-content]');
    const viewportReady = firstContent ? visible(firstContent) && firstContent.getAttribute('data-first-content') === 'ready' : !loading;
    if (h && S.firstViewport === null && viewportReady) S.firstViewport = now;
  }
  new MutationObserver((muts) => {
    if (muts.some((m) => m.type === 'childList' || m.type === 'characterData')) S.lastMut = performance.now();
    check();
  }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
})();`;

}
