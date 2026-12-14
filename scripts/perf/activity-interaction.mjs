/* global document */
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
  const changes = page.locator('[role="dialog"] button[data-value="changes"]');
  const all = page.locator('[role="dialog"] button[data-value="all"]');
  try {
    const changesPressed = await changes.getAttribute('aria-pressed', {
      timeout: ACTIVITY_INTERACTION_TIMEOUT_MS,
    });
    const previous = changesPressed === 'true' ? 'changes' : 'all';
    const previousButton = previous === 'changes' ? changes : all;
    const target = previous === 'changes' ? all : changes;
    const targetValue = previous === 'changes' ? 'all' : 'changes';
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
    await page.waitForFunction(
      (value) => {
        const active = document.querySelector(
          `[role="dialog"] button[data-value="${value}"]`,
        );
        const previous = document.querySelector(
          `[role="dialog"] button[data-value="${value === 'all' ? 'changes' : 'all'}"]`,
        );
        return (
          active?.getAttribute('aria-pressed') === 'true' &&
          previous?.getAttribute('aria-pressed') === 'false'
        );
      },
      targetValue,
      { timeout: ACTIVITY_INTERACTION_TIMEOUT_MS },
    );
    const verifiedAt = await page.evaluate(() => performance.now());
    await previousButton.click({ timeout: ACTIVITY_INTERACTION_TIMEOUT_MS });
    await page.waitForFunction(
      (value) => {
        const active = document.querySelector(
          `[role="dialog"] button[data-value="${value}"]`,
        );
        return active?.getAttribute('aria-pressed') === 'true';
      },
      previous,
      { timeout: ACTIVITY_INTERACTION_TIMEOUT_MS },
    );
    return { verified: true, verifiedAt, failure: null };
  } catch {
    return {
      verified: false,
      verifiedAt: null,
      failure: 'action-did-not-toggle',
    };
  }
}
