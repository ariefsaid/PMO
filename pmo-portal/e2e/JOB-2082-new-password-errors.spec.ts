// @e2e-isolation: self-isolated — opens its own recovery session; every submit is refused, so no password changes.
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { pinEnglishLocale, requireServiceRoleKey, waitForFonts } from './helpers';

// JOB-2082 — a project manager who sets a new password is taken to the field that is wrong.
// The link comes from the admin API, not from Mailpit, so this journey does not touch the shared inbox.
// AC-AUTHF-005 proves the accepted password; here the stack itself refuses the short one.
const SERVICE_ROLE_KEY = requireServiceRoleKey();
const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';

test.skip(!SERVICE_ROLE_KEY, 'SERVICE_ROLE_KEY not set (local) — skipping');

test('JOB-2082: an empty, different or too short new password moves the focus to the wrong field', async ({ page }, testInfo) => {
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const { data, error } = await admin.auth.admin.generateLink({
    type: 'recovery',
    email: 'pm@acme.test',
    options: { redirectTo: `${testInfo.project.use.baseURL}/update-password` },
  });
  expect(error).toBeNull();

  await pinEnglishLocale(page);
  await page.goto(data.properties!.action_link);
  const password = page.getByLabel('New password');
  const confirm = page.getByLabel('Confirm password');
  const submit = page.getByRole('button', { name: 'Set new password' });
  await expect(password).toBeVisible();
  await expect(password).toHaveAttribute('name', 'new-password');
  await expect(confirm).toHaveAttribute('name', 'confirm-password');

  // Empty: the password field, with the message above the confirm field.
  await submit.click();
  await expect(password).toBeFocused();
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  await expect(password).toHaveAccessibleDescription(/Enter a new password\./);
  await expect(confirm).not.toHaveAttribute('aria-invalid');
  await waitForFonts(page);
  const message = await page.getByRole('alert').boundingBox();
  const confirmBox = await confirm.boundingBox();
  expect(message!.y + message!.height).toBeLessThanOrEqual(confirmBox!.y);

  // Two different passwords: the confirm field.
  await password.fill('BrandNewPass1!');
  await confirm.fill('DifferentPass1!');
  await submit.click();
  await expect(confirm).toBeFocused();
  await expect(confirm).toHaveAttribute('aria-invalid', 'true');
  await expect(confirm).toHaveAccessibleDescription('The two passwords do not match.');
  await expect(password).not.toHaveAttribute('aria-invalid');

  // Too short: the service refuses it, and the password field takes the focus.
  await password.fill('Short1');
  await confirm.fill('Short1');
  await submit.click();
  await expect(password).toBeFocused();
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  await expect(password).toHaveAccessibleDescription(/Choose a stronger password/);
  await expect(confirm).not.toHaveAttribute('aria-invalid');
  await expect(page).toHaveURL(/\/update-password$/);
});
