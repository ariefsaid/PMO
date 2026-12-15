export const ACTIVITY_INTERACTION_TIMEOUT_MS = 2000;

export function isActivityRoute(path) {
  return /^\/projects\/[^/]+\/(?:activity|history)\/?$/u.test(path);
}

/** Verify a reversible Activity filter action after the route's settlement snapshot is captured. */
export async function verifyActivityInteraction(page, route, snapshot) {
  if (!isActivityRoute(route))
    return { verified: null, verifiedAt: null, failure: null };
  if (!snapshot.activityDrawerVisible)
    return {
      verified: false,
      verifiedAt: null,
      failure: 'drawer-not-visible-at-settle',
    };
  if (!Number.isFinite(snapshot.firstInteractionReady))
    return { verified: false, verifiedAt: null, failure: 'action-not-ready' };
  const drawer = page
    .locator('[role="dialog"]:visible')
    .filter({ has: page.locator('[data-testid="record-history"][data-first-content="ready"]:visible') })
    .filter({ has: page.locator('button[data-value="changes"]:visible') })
    .filter({ has: page.locator('button[data-value="all"]:visible') })
    .first();
  const changes = drawer.locator('button[data-value="changes"]:visible').first();
  const all = drawer.locator('button[data-value="all"]:visible').first();
  try {
    if (!(await changes.count()) || !(await all.count()))
      return { verified: false, verifiedAt: null, failure: 'action-not-operable' };
    const changesPressed = await changes.getAttribute('aria-pressed', {
      timeout: ACTIVITY_INTERACTION_TIMEOUT_MS,
    });
    const previous = changesPressed === 'true' ? 'changes' : 'all';
    const previousButton = previous === 'changes' ? changes : all;
    const target = previous === 'changes' ? all : changes;
    if ((await previousButton.getAttribute('aria-pressed')) !== 'true')
      return { verified: false, verifiedAt: null, failure: 'no-active-filter' };
    if (!(await target.isVisible()) || !(await target.isEnabled()))
      return {
        verified: false,
        verifiedAt: null,
        failure: 'action-not-operable',
      };
    if ((await target.getAttribute('aria-pressed')) !== 'false')
      return {
        verified: false,
        verifiedAt: null,
        failure: 'action-state-not-toggleable',
      };
    await target.click({ timeout: ACTIVITY_INTERACTION_TIMEOUT_MS });
    await waitForPressed(target, 'true');
    await waitForPressed(previousButton, 'false');
    const verifiedAt = await page.evaluate(() => performance.now());
    await previousButton.click({ timeout: ACTIVITY_INTERACTION_TIMEOUT_MS });
    await waitForPressed(previousButton, 'true');
    await waitForPressed(target, 'false');
    return { verified: true, verifiedAt, failure: null };
  } catch {
    return {
      verified: false,
      verifiedAt: null,
      failure: 'action-did-not-toggle',
    };
  }
}

async function waitForPressed(button, value) {
  const deadline = Date.now() + ACTIVITY_INTERACTION_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if ((await button.getAttribute('aria-pressed')) === value) return;
    await button.page().waitForTimeout(20);
  }
  throw new Error('Activity filter did not reach the expected state');
}
