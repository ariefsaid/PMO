import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { verifyActivityInteraction } from './activity-interaction.mjs';

const { chromium } = createRequire(
  new URL('../../pmo-portal/package.json', import.meta.url),
)('@playwright/test');

test('the settled visible Activity drawer performs and restores a real filter action', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    await page.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html><body><div role="dialog" style="position:fixed;inset:0"><section data-testid="record-history" data-first-content="ready"><button data-value="all" aria-pressed="true">All</button><button data-value="changes" aria-pressed="false">Changes</button></section></div><script>document.querySelectorAll("button[data-value]").forEach((button) => button.addEventListener("click", () => { document.querySelectorAll("button[data-value]").forEach((item) => item.setAttribute("aria-pressed", String(item === button))); }));</script></body></html>',
      }),
    );
    await page.goto('http://pmo.test/projects/p1/activity');
    const result = await verifyActivityInteraction(
      page,
      '/projects/p1/activity',
      { activityDrawerVisible: true, firstInteractionReady: 10 },
    );
    assert.equal(result.verified, true);
    assert.ok(Number.isFinite(result.verifiedAt));
    assert.equal(
      await page
        .locator('[role="dialog"] button[data-value="all"]')
        .getAttribute('aria-pressed'),
      'true',
      'the probe restores the original view',
    );
    assert.equal(
      await page
        .locator('[role="dialog"] button[data-value="changes"]')
        .getAttribute('aria-pressed'),
      'false',
    );
  } finally {
    await browser.close();
  }
});

test('a hidden or unavailable Activity drawer cannot report a working interaction', async () => {
  const hidden = await verifyActivityInteraction({}, '/projects/p1/activity', {
    activityDrawerVisible: false,
    firstInteractionReady: 10,
  });
  assert.deepEqual(hidden, {
    verified: false,
    verifiedAt: null,
    failure: 'drawer-not-visible-at-settle',
  });

  const nonActivity = await verifyActivityInteraction(
    {},
    '/projects/p1/tasks',
    { activityDrawerVisible: false, firstInteractionReady: null },
  );
  assert.deepEqual(nonActivity, {
    verified: null,
    verifiedAt: null,
    failure: null,
  });
});
