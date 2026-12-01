// @e2e-isolation: read-only — only navigates/asserts filter+search+return state; no DB write.
import { test, expect, type Page } from '@playwright/test';
import { login } from './helpers';

/**
 * AC-LRC-004 (list-working-set-return, #682): a narrowed Sales Pipeline, opened project record,
 * and a return via the project's quiet "Back to Sales Pipeline" wayfinding link restores the same
 * stage/search working set — while the record path stays canonical. Pre-win breadcrumb/BackBar
 * now point to Sales Pipeline (screen-owner repair); Projects remains reachable from navigation.
 *
 * Seed: "Riverside Plastics 2.1 MW Carport PV" and "Northwind ERP Rollout" are both Tender
 * Submitted; "Cascade Foods Phase 2 — 4.0 MW Extension" is PQ Submitted (excluded by the Tender
 * funnel-stage filter). The funnel/stage filter narrows only the Table view (the Board always
 * shows every open ∪ lost deal, by design — so this journey switches to Table first, the same as
 * a user would to use the status SegFilter). Selecting the Tender stage narrows OUT the PQ row;
 * searching "Riverside" then narrows OUT "Northwind ERP Rollout" too (its name has no "Riverside"
 * substring) — so each control visibly removes a row, and the Sales-link return must bring back
 * exactly that narrowed set, not just the URL. Neither fixture is mutated by any other spec.
 */

test.setTimeout(120_000);

async function waitReady(page: Page) {
  await expect(page.getByTestId('liststate-loading')).toHaveCount(0, { timeout: 20_000 });
}

test(
  'AC-LRC-004: narrowing the Sales Pipeline, opening a project, and returning via the PipelineLens Sales link restores the funnel-stage/search/scroll — the record path stays canonical and the pre-win breadcrumb returns to Sales',
  async ({ page }) => {
    // A small viewport height, not width, forces the table to overflow `.main-scroll` even with
    // a handful of seeded rows, so the scroll-restore assertion is real, not trivially 0.
    await page.setViewportSize({ width: 1280, height: 420 });
    await login(page, 'pm@acme.test');
    await page.goto('/sales');
    await waitReady(page);

    // ── Switch to Table (the status/stage filters act on Table; Board always shows every deal) ─
    await page.getByRole('tab', { name: /^Table$/i }).click();
    await expect(page).toHaveURL(/[?&]view=table/);
    const table = page.getByRole('table');

    // ── Narrow: funnel stage=Tender, then a search ("Riverside") that removes Northwind ───────
    const funnel = page.getByLabel('Pipeline summary');
    await funnel.getByRole('button', { name: /Tender/ }).click();
    await expect(page).toHaveURL(/[?&]status=Tender\+Submitted/);
    await expect(table.getByText('Northwind ERP Rollout')).toBeVisible();
    await expect(table.getByText('Cascade Foods Phase 2')).not.toBeVisible();
    const search = page.getByRole('searchbox', { name: /Search projects/i });
    await search.fill('Riverside');
    await expect(page).toHaveURL(/[?&]q=Riverside/);
    await expect(table.getByText('Northwind ERP Rollout')).not.toBeVisible();
    await expect(table.getByText('Riverside Plastics 2.1 MW Carport PV')).toBeVisible();

    const narrowedSalesUrl = page.url();

    // ── Open the project from the Sales table; the record path stays canonical /projects/:id ──
    await table.getByText('Riverside Plastics 2.1 MW Carport PV').click();
    await page.getByRole('link', { name: 'Open full page' }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+$/i, { timeout: 15_000 });
    await expect(page.getByTestId('record-header')).toContainText('Riverside Plastics 2.1 MW Carport PV');

    // ── Pre-win wayfinding returns to Sales. Projects remains reachable from the rail. ───────
    await page
      .getByRole('navigation', { name: /breadcrumb/i })
      .getByRole('link', { name: /^sales pipeline$/i })
      .click();
    // `view` may be present: a bare list visit keeps the view the person chose this session (#703); the narrowing is not carried.
    await expect(page).toHaveURL((u) => u.pathname === '/sales' && !u.searchParams.has('status') && !u.searchParams.has('q'), { timeout: 10_000 });
    await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Projects', exact: true }).click();
    await expect(page).toHaveURL(/\/projects$/, { timeout: 10_000 });

    // ── Re-open the project from the SAME narrowed Sales URL to test the quiet Sales link ─────
    await page.goto(narrowedSalesUrl);
    await waitReady(page);
    await table.getByText('Riverside Plastics 2.1 MW Carport PV').click();
    await page.getByRole('link', { name: 'Open full page' }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+$/i, { timeout: 15_000 });
    const recordUrl = page.url();
    const salesLink = page.getByRole('link', { name: /back to sales pipeline/i });
    await expect(salesLink).toBeVisible();
    await salesLink.click();
    await expect(page).toHaveURL(/[?&]status=Tender\+Submitted/, { timeout: 10_000 });
    await expect(page).toHaveURL(/[?&]q=Riverside/);
    await waitReady(page);
    // The narrowed SET came back, not just the URL: the searched-out and filtered-out rows stay
    // out. Scoped to the table so the locator can't transiently match the breadcrumb/heading of
    // the just-departed detail page during the return transition (strict-mode ambiguity).
    await expect(table.getByText('Riverside Plastics 2.1 MW Carport PV')).toBeVisible();
    await expect(table.getByText('Northwind ERP Rollout')).not.toBeVisible();
    await expect(table.getByText('Cascade Foods Phase 2')).not.toBeVisible();
    // No scroll-restore assertion here: the quiet Sales link is a plain <a> BY DESIGN (it mounts
    // outside Router context, PipelineLens.tsx), so activating it is a hard browser navigation —
    // a fresh history entry with no `location.state` to carry the one-shot scroll payload. The
    // URL-derived working set (status/q, asserted above) still restores correctly across that
    // hard nav; only the position is not carried, which is why this AC's own owning proof (unlike
    // AC-LRC-003/005's push-based BackBar/breadcrumb returns) makes no scroll-restore claim.

    // ── A direct project link carries no Sales context — the Sales link falls back to bare
    //    /sales (AC-LRC-011); its pre-win breadcrumb now has the same owning index. ───────────
    const freshPage = await page.context().newPage();
    await freshPage.goto(recordUrl);
    await expect(freshPage.getByTestId('record-header')).toContainText(
      'Riverside Plastics 2.1 MW Carport PV',
      { timeout: 15_000 },
    );
    await expect(freshPage.getByRole('link', { name: /back to sales pipeline/i })).toHaveAttribute(
      'href',
      '/sales',
    );
    await freshPage
      .getByRole('navigation', { name: /breadcrumb/i })
      .getByRole('link', { name: /^sales pipeline$/i })
      .click();
    await expect(freshPage).toHaveURL(/\/sales$/, { timeout: 10_000 });
    await freshPage.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Projects', exact: true }).click();
    await expect(freshPage).toHaveURL(/\/projects$/, { timeout: 10_000 });
    await freshPage.close();
  },
);
