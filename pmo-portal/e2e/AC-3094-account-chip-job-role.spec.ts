// @e2e-isolation: self-isolated — creates its own job-role logins per run and removes them.
/**
 * AC-3094-001 (#3094) — goal: a Project Control Manager and a Storekeeper, signed in as themselves, read their own
 * job role in the top-right account chip, not the access level (Project Manager / Engineer).
 */
import { test, expect } from '@playwright/test';
import { runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

for (const [key, title, notShown] of [
  ['project_control_manager', 'Project Control Manager', 'Project Manager'],
  ['storekeeper', 'Storekeeper', 'Engineer'],
] as const) {
  test(`AC-3094-001: the ${title} sees "${title}" on the account chip`, async ({ page }) => {
    const worker = await roleJobUser(serviceClient('AC-3094'), key, runId(`chip-${key.slice(0, 6)}`));
    try {
      await worker.signIn(page);
      await page.goto('/');
      const chip = page.getByRole('button', { name: /account menu/i }).first();
      await expect(chip).toContainText(title);
      await expect(chip).not.toContainText(notShown);
    } finally { await worker.cleanup(); }
  });
}
