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
  const inViewport = (rect) => rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth;
  function visible(el) {
    if (!el?.isConnected || el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
    // The browser's own check costs far less than reading each ancestor's style, and this runs on every change of a page being timed.
    if (el.checkVisibility) return el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && inViewport(el.getBoundingClientRect());
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || Number(style.opacity) === 0) return false;
    }
    return inViewport(el.getBoundingClientRect());
  }
  // A phone card list draws its first cards at once and adds the rest below the screen, marked busy until the last one
  // (DataTableMobile.tsx). It holds the first screen only while its cards leave a part of the screen empty.
  function holdsScreen(el) {
    const rect = el.getBoundingClientRect();
    return inViewport(rect) && !(el.hasAttribute('data-dt-cards') && rect.bottom >= innerHeight);
  }
  function enabled(el) { return visible(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true'; }
  function hasVisibleText(root, heading) {
    const walker = document.createTreeWalker(root, 4);
    let textNode;
    while ((textNode = walker.nextNode())) {
      const parent = textNode.parentElement;
      if (!parent || heading.contains(textNode)) continue;
      const text = (textNode.nodeValue || '').replace(/loading|memuat/giu, '').trim();
      if (!text || parent.closest('.sr-only, [hidden], [aria-hidden="true"], [inert], [role="alert"], [aria-busy="true"], .animate-pulse, [data-testid*="loading"], [data-testid*="skeleton"]')) continue;
      const status = parent.closest('[role="status"]');
      if (status && LOAD.test(status.textContent || '')) continue;
      if (!visible(parent)) continue;
      const range = document.createRange();
      range.selectNodeContents(textNode);
      if ([...range.getClientRects()].some(inViewport)) return true;
    }
    return false;
  }
  function busy(main) {
    if (main.querySelector('[aria-busy="true"],.animate-pulse,[data-testid*="loading"],[data-testid*="skeleton"]')) return true;
    for (const s of main.querySelectorAll('[role="status"]')) if (LOAD.test(s.textContent || '')) return true;
    return false;
  }
  let mainNode = null;
  function activityHistory() {
    for (const dialog of document.querySelectorAll('[role="dialog"]')) {
      if (!visible(dialog)) continue;
      for (const history of dialog.querySelectorAll('[data-testid="record-history"]')) {
        if (visible(history)) return { dialog, history };
      }
    }
    return null;
  }
  function check() {
    const now = performance.now();
    if (S.firstFeedback === null && [...document.querySelectorAll('[data-loading-feedback]')].some(visible)) S.firstFeedback = now;
    if (S.shell === null && document.querySelector('nav') && visible(document.querySelector('nav'))) S.shell = now;
    const activityRoute = /^\\/projects\\/[^/]+\\/(?:activity|history)\\/?$/u.test(location.pathname);
    if (activityRoute) {
      const activity = activityHistory();
      if (activity) {
        S.drawerVisible = true;
        const { dialog, history } = activity;
        const state = history.getAttribute('data-first-content');
        if (state === 'error' && S.firstContentError === null) S.firstContentError = now;
        if (state === 'ready') {
          if (S.firstUsefulContent === null) {
            S.firstUsefulContent = now;
            S.firstViewport = now;
          }
          const interaction = [...dialog.querySelectorAll('button[data-value="changes"]')].find(enabled);
          if (S.firstInteractionReady === null && interaction) S.firstInteractionReady = now;
        }
      }
      return;
    }
    if (!mainNode?.isConnected) mainNode = document.querySelector('main');
    const main = mainNode;
    if (!main) return;
    const needHeading = S.heading === null || S.first === null || S.firstViewport === null || S.firstUsefulContent === null;
    // A phone page may keep its h1 for screen readers and show the period as an h2 (Calendar.tsx).
    const h = needHeading ? ([...main.querySelectorAll('h1:not(.sr-only)')].find(visible)
      ?? (main.querySelector('h1 > .sr-only') ? [...main.querySelectorAll('h2')].find(visible) : null)) : null;
    if (h && S.heading === null) S.heading = now;
    if (h && S.first === null && !busy(main)) S.first = now;
    // A deferred section below the screen must not hold the first-screen milestone.
    // Keep the original whole-main milestone above for comparison with earlier sweeps.
    const needsContentState = S.firstViewport === null || S.firstUsefulContent === null;
    const loading = needsContentState && ([...main.querySelectorAll('[aria-busy="true"],.animate-pulse,[data-testid*="loading"],[data-testid*="skeleton"]')].some(holdsScreen)
      || [...main.querySelectorAll('[role="status"]')].some(el => inViewport(el.getBoundingClientRect()) && LOAD.test(el.textContent || '')));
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
        if (hasVisibleText(main, h)) S.firstUsefulContent = now;
      }
    }
  }
  const relevant = (el) => Boolean(el?.closest?.('[data-loading-feedback], [role="dialog"], main h1, main [data-first-content]'));
  const checkTransitionFrame = (event) => { if (relevant(event.target)) requestAnimationFrame(check); };
  const checkVisibilityTransition = (event) => { if (relevant(event.target)) check(); };
  document.addEventListener('transitionrun', checkTransitionFrame, true);
  document.addEventListener('transitionend', checkVisibilityTransition, true);
  document.addEventListener('transitioncancel', checkVisibilityTransition, true);
  // The initial cue becomes visible by CSS while entry can still be stalled.
  document.addEventListener('animationend', checkVisibilityTransition, true);
  new MutationObserver((muts) => {
    if (muts.some((m) => m.type === 'childList' || m.type === 'characterData')) S.lastMut = performance.now();
    const activityRoute = /^\\/projects\\/[^/]+\\/(?:activity|history)\\/?$/u.test(location.pathname);
    if (S.firstFeedback === null || S.shell === null || (activityRoute && (!S.drawerVisible || S.firstUsefulContent === null || S.firstInteractionReady === null)) || (!activityRoute && (S.heading === null || S.first === null || S.firstUsefulContent === null || S.firstViewport === null))) check();
  }).observe(document, { childList: true, subtree: true, characterData: true, attributes: true });
})();`;
}
