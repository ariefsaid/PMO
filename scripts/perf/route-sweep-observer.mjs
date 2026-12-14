/** Shared browser observer for route sweeps and paired startup probes. */
export function routeSweepObserver(apiOrigin = '127.0.0.1:54321') {
  return `(() => {
  const S = window.__sw = { reads: [], inflight: 0, peak: 0, lastApi: 0, lastMut: 0, shell: null, heading: null, first: null, firstFeedback: null, firstUsefulContent: null, firstContentError: null, firstInteractionReady: null, firstViewport: null, drawerVisible: false };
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
  function visible(el) {
    if (!el?.isConnected || el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || Number(style.opacity) === 0) return false;
    }
    const r = el.getBoundingClientRect();
    return r.height > 0 && r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  }
  function enabled(el) { return visible(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true'; }
  function busy(main) {
    if (main.querySelector('[aria-busy="true"],.animate-pulse,[data-testid*="loading"],[data-testid*="skeleton"]')) return true;
    for (const s of main.querySelectorAll('[role="status"]')) if (LOAD.test(s.textContent || '')) return true;
    return false;
  }
  let mainNode = null;
  let historyNode = null;
  let dialogNode = null;
  let interactionNode = null;
  function check() {
    const now = performance.now();
    if (S.firstFeedback === null && [...document.querySelectorAll('[data-loading-feedback]')].some(visible)) S.firstFeedback = now;
    if (S.shell === null && document.querySelector('nav') && visible(document.querySelector('nav'))) S.shell = now;
    const activityRoute = /^\\/projects\\/[^/]+\\/(?:activity|history)\\/?$/u.test(location.pathname);
    if (activityRoute) {
      if (!dialogNode?.isConnected) dialogNode = document.querySelector('[role="dialog"]');
      if (!historyNode?.isConnected) historyNode = dialogNode?.querySelector('[data-testid="record-history"]') ?? null;
      if (!dialogNode?.isConnected) dialogNode = historyNode?.closest('[role="dialog"]') ?? null;
      if (S.firstInteractionReady === null) {
        if (!interactionNode?.isConnected) interactionNode = dialogNode?.querySelector('button[data-value="changes"]') ?? null;
        if (interactionNode && enabled(interactionNode)) S.firstInteractionReady = now;
      }
      S.drawerVisible ||= Boolean(dialogNode && visible(dialogNode));
      if (S.firstUsefulContent === null) {
        const state = historyNode?.getAttribute('data-first-content');
        const contentVisible = Boolean(S.drawerVisible && historyNode && visible(historyNode));
        if (contentVisible && state === 'error' && S.firstContentError === null) S.firstContentError = now;
        if (contentVisible && state === 'ready') {
          S.firstUsefulContent = now;
          S.firstViewport = now;
        }
      }
      return;
    }
    if (!mainNode?.isConnected) mainNode = document.querySelector('main');
    const main = mainNode;
    if (!main) return;
    const needHeading = S.heading === null || S.first === null || S.firstViewport === null || S.firstUsefulContent === null;
    const h = needHeading ? [...main.querySelectorAll('h1:not(.sr-only)')].find(visible) : null;
    if (h && S.heading === null) S.heading = now;
    if (h && S.first === null && !busy(main)) S.first = now;
    // A deferred section below the screen must not hold the first-screen milestone.
    // Keep the original whole-main milestone above for comparison with earlier sweeps.
    const needsContentState = S.firstViewport === null || S.firstUsefulContent === null;
    const inView = (el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.width > 0 && r.bottom > 0 && r.top < innerHeight; };
    const loading = needsContentState && ([...main.querySelectorAll('[aria-busy="true"],.animate-pulse,[data-testid*="loading"],[data-testid*="skeleton"]')].some(inView)
      || [...main.querySelectorAll('[role="status"]')].some(el => inView(el) && LOAD.test(el.textContent || '')));
    // A page can name its first useful content explicitly while secondary panels keep loading.
    // Unmarked pages retain the viewport-wide loading check for the comparison metric.
    if (S.firstViewport === null) {
      const firstContent = main.querySelector('[data-first-content]');
      const viewportReady = firstContent ? visible(firstContent) && firstContent.getAttribute('data-first-content') === 'ready' : !loading;
      if (h && viewportReady) S.firstViewport = now;
    }
    if (S.firstUsefulContent === null && h) {
      const firstContent = main.querySelector('[data-first-content]');
      if (firstContent) {
        if (visible(firstContent)) {
          const state = firstContent.getAttribute('data-first-content');
          if (state === 'error' && S.firstContentError === null) S.firstContentError = now;
          if (state === 'ready') S.firstUsefulContent = now;
        }
      } else if (!loading) {
        let rest = (main.innerText || '').split((h.innerText || '').trim()).join('');
        for (const alert of main.querySelectorAll('[role="alert"]')) if (visible(alert)) rest = rest.split((alert.innerText || '').trim()).join('');
        rest = rest.replace(/loading|memuat/giu, '').trim();
        if (rest.length > 0) S.firstUsefulContent = now;
      }
    }
  }
  let activeTransitions = 0;
  let transitionFrame = 0;
  const relevant = (el) => Boolean(el?.closest?.('[data-loading-feedback], [role="dialog"], main h1, main [data-first-content]'));
  const pollTransition = () => {
    transitionFrame = 0;
    check();
    if (activeTransitions > 0) transitionFrame = requestAnimationFrame(pollTransition);
  };
  const beginTransition = (event) => {
    if (!relevant(event.target)) return;
    activeTransitions++;
    if (!transitionFrame) transitionFrame = requestAnimationFrame(pollTransition);
  };
  const finishTransition = (event) => {
    if (!relevant(event.target)) return;
    activeTransitions = Math.max(0, activeTransitions - 1);
    check();
    if (activeTransitions === 0 && transitionFrame) {
      cancelAnimationFrame(transitionFrame);
      transitionFrame = 0;
    }
  };
  document.addEventListener('transitionrun', beginTransition, true);
  document.addEventListener('transitionend', finishTransition, true);
  document.addEventListener('transitioncancel', finishTransition, true);
  new MutationObserver((muts) => {
    if (muts.some((m) => m.type === 'childList' || m.type === 'characterData')) S.lastMut = performance.now();
    const activityRoute = /^\\/projects\\/[^/]+\\/(?:activity|history)\\/?$/u.test(location.pathname);
    if (S.firstFeedback === null || S.shell === null || (activityRoute && (!S.drawerVisible || S.firstUsefulContent === null || S.firstInteractionReady === null)) || (!activityRoute && (S.heading === null || S.first === null || S.firstUsefulContent === null || S.firstViewport === null))) check();
  }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
})();`;
}
