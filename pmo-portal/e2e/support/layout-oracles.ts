import { expect, type Page, type Locator } from '@playwright/test';
import { pinEnglishLocale, signIn, waitForFonts, openProjectDetails } from '../helpers';
import { VISUALLY_HIDDEN_SRC } from './visually-hidden';

export async function findBleeders(page: Page, vw: number) {
  return page.evaluate(([vw, hiddenSrc]) => {
    const tol = 2;
    const inScroller = (el: Element): boolean => {
      let p = el.parentElement;
      while (p) {
        const ov = getComputedStyle(p).overflowX;
        if (ov === 'auto' || ov === 'scroll') return true;
        p = p.parentElement;
      }
      return false;
    };
    const inClippedBox = new Function(`return ${hiddenSrc}`)() as (el: Element) => boolean;
    // Text cut with an ellipsis stays inside its row. Its hidden tail still measures wider than the screen.
    const cutByEllipsis = (el: Element): boolean => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.textOverflow === 'ellipsis' && s.overflowX !== 'visible' && p.getBoundingClientRect().right <= vw + tol) return true;
      }
      return false;
    };
    const out: { tag: string; cls: string; right: number; text: string }[] = [];
    document.querySelectorAll('body *').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.right > vw + tol && !inScroller(el) && !inClippedBox(el) && !cutByEllipsis(el)) {
        out.push({
          tag: el.tagName.toLowerCase(),
          cls: (el.getAttribute('class') ?? '').slice(0, 60),
          right: Math.round(r.right),
          text: (el.textContent ?? '').trim().slice(0, 30),
        });
      }
    });
    // De-dup parents that share the same right edge (report the outermost few).
    out.sort((a, b) => b.right - a.right);
    return out.slice(0, 12);
  }, [vw, VISUALLY_HIDDEN_SRC] as const);
}

interface OversizedIcon {
  width: number;
  height: number;
  nearbyText: string;
  ariaLabel: string;
  classList: string;
}

/** Walk every `svg[viewBox="0 0 24 24"]` on the page. Skip invisible ones (size 0 or
 *  display:none). Return those whose rendered width or height exceeds MAX_ICON_SIZE. */
export async function findOversizedIcons(page: Page, maxSize: number): Promise<OversizedIcon[]> {
  // Icons sized in em track the text face, so measure on the settled (post-swap) layout (#713).
  await waitForFonts(page);
  return page.evaluate((maxSize) => {
    const oversized: {
      width: number;
      height: number;
      nearbyText: string;
      ariaLabel: string;
      classList: string;
    }[] = [];

    document.querySelectorAll<SVGSVGElement>('svg[viewBox="0 0 24 24"]').forEach((svg) => {
      // Skip display:none elements.
      if (getComputedStyle(svg).display === 'none') return;
      // The page-loading status is not a shared icon; its aria-hidden spinner grows as it rotates.
      if (
        svg.getAttribute('aria-hidden') === 'true' &&
        svg.classList.contains('animate-spin') &&
        svg.closest('[role="status"][aria-label="Loading page"]')
      ) return;

      const rect = svg.getBoundingClientRect();
      // Skip zero-size (hidden / not laid out / off-screen).
      if (rect.width === 0 && rect.height === 0) return;

      if (rect.width > maxSize || rect.height > maxSize) {
        // Find the nearest text for a debuggable failure message: look at parent chain.
        let nearbyText = '';
        let el: Element | null = svg.parentElement;
        for (let i = 0; i < 5 && el; i++) {
          const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
          if (t) { nearbyText = t; break; }
          el = el.parentElement;
        }

        oversized.push({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          nearbyText,
          ariaLabel: svg.getAttribute('aria-label') ?? '',
          classList: (svg.getAttribute('class') ?? '').slice(0, 80),
        });
      }
    });

    return oversized;
  }, maxSize);
}

export async function assertNoBleed(page: Page, width: number) {
  const bleeders = await findBleeders(page, width);
  expect(bleeders, `Elements extending beyond ${width}px`).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 2);
}

export async function assertIconSizes(page: Page) {
  expect(await findOversizedIcons(page, 40), 'Shared icons must fit within 40px').toEqual([]);
}

export async function expectNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    client: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scroll, `document overflowed by ${dimensions.scroll - dimensions.client}px`).toBeLessThanOrEqual(dimensions.client + 1);
}


export async function assertMinutesHandle(page: Page, width: number) {
    const surface = page.getByTestId('minutes-blocknote');
    await expect(surface.locator('.bn-editor')).toBeVisible();
    await waitForFonts(page);

    await surface.locator('.bn-block-content').first().hover();
    const handle = surface.locator('.bn-side-menu');
    if (width >= 640) {
      await expect(handle).toBeVisible();
      const [h, area] = await Promise.all([handle.boundingBox(), surface.boundingBox()]);
      expect(h, 'handle box').not.toBeNull();
      expect(area, 'content area box').not.toBeNull();
      // inside the content area (not over the sidebar), and inside the viewport
      expect(h!.x, 'handle left edge').toBeGreaterThanOrEqual(area!.x - 0.5);
      expect(h!.x + h!.width, 'handle right edge').toBeLessThanOrEqual(area!.x + area!.width + 0.5);
      expect(h!.x, 'handle is not clipped at x<0').toBeGreaterThanOrEqual(0);
    } else {
      // Below 640px the hover-only menu is not offered, so nothing can be clipped off the left edge.
      await expect(handle).toBeHidden();
    }

    // Either way: no element of the editor surface starts left of the viewport.
    const worstLeft = await page.evaluate(() =>
      Math.min(
        0,
        ...Array.from(document.querySelectorAll('.minutes-editor *'))
          .filter((el) => getComputedStyle(el).display !== 'none')
          .map((el) => el.getBoundingClientRect().left),
      ),
    );
    expect(worstLeft, 'leftmost editor element').toBeGreaterThanOrEqual(-0.5);
}

export async function assertProjectsDisclosures(page: Page, width: number) {
    // #1983: the filter builder replaced the "Filters" disclosure; its chips wrap inline, so it
    // must never push the page wider than the viewport. At phone width the builder sits in the "Options"
    // panel (views, filters, export, import), so the panel opens first and the builder is measured inside it.
    const builder = page.getByTestId('project-filter-builder').first();
    const checkBuilder = async () => {
      await expect(builder).toBeVisible();
      await waitForFonts(page);
      const builderBox = await builder.boundingBox();
      expect(builderBox).not.toBeNull();
      expect(builderBox!.x).toBeGreaterThanOrEqual(0);
      expect(builderBox!.x + builderBox!.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    };

    const more = page.getByRole('button', { name: /^Options/ });
    await more.click();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const moreRegion = page.getByRole('region', { name: 'Options' });
    await expect(moreRegion).toBeVisible();
    await checkBuilder();
    const moreBox = await moreRegion.boundingBox();
    expect(moreBox).not.toBeNull();
    expect(moreBox!.x).toBeGreaterThanOrEqual(0);
    expect(moreBox!.x + moreBox!.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    await page.keyboard.press('Escape');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(more).toBeFocused();
}

export async function assertPageWithinWidth(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
}

/** A whole money/number figure ("IDR 160.9B", "Rp 160,9 M", "US$3,4 jt", "−$2.5K", "95.6%"). */
const FIGURE_TEXT = /^[−-]?(?:[A-Z]{3}|Rp|US\$|\$|€)?\s?[−-]?[\d.,]+\s?(?:[KMBT]|rb|jt)?%?$/u;

interface Violation { text: string; reason: string }

async function figureViolations(page: Page): Promise<{ violations: Violation[]; measured: number }> {
  return page.evaluate((figureSource) => {
    const figureRe = new RegExp(figureSource, 'u');
    const out: { text: string; reason: string }[] = [];
    let measured = 0;
    const scrollerOwns = (el: Element) => {
      for (let n: Element | null = el.parentElement; n; n = n.parentElement) {
        const ox = getComputedStyle(n).overflowX;
        if (ox === 'auto' || ox === 'scroll') return true;
      }
      return false;
    };
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('.tabular'))) {
      // Tables (incl. DataTable's phone card branch) show FULL amounts by ruling (OD-MONEY-FMT) and
      // are gated by the table geometry lane, not this KPI-figure gate.
      if (el.closest('table, [role="table"], [role="grid"], [data-testid="dt-card-branch"]')) continue;
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue; // hidden / inline-with-no-box
      let hasFigure = false;
      const text = (el.textContent ?? '').trim().slice(0, 40);
      if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 0.5) {
        out.push({ text, reason: `clipped: scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}` });
      }
      // Oracle 3: `break-words` lets a too-long figure wrap instead of overflowing, which oracle 1
      // cannot see — so every whole-figure text node must lay out on a single line.
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const figureText = (node.textContent ?? '').trim();
        if (!figureRe.test(figureText)) continue;
        hasFigure = true;
        const range = document.createRange();
        range.selectNodeContents(node);
        const tops = new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0).map((r) => Math.round(r.top)));
        if (tops.size > 1) out.push({ text: figureText, reason: `wraps mid-number across ${tops.size} lines` });
      }
      if (hasFigure) measured += 1;
      if (scrollerOwns(el)) continue;
      const card = el.parentElement?.closest<HTMLElement>('[class*="rounded-lg"][class*="border"], [class*="rounded-md"][class*="border"]');
      if (card) {
        const c = card.getBoundingClientRect();
        if (box.right > c.right + 0.5 || box.left < c.left - 0.5) {
          out.push({ text, reason: `crosses its card: box ${Math.round(box.left)}-${Math.round(box.right)} vs card ${Math.round(c.left)}-${Math.round(c.right)}` });
        }
      }
    }
    return { violations: out, measured };
  }, FIGURE_TEXT.source);
}

export async function expectFiguresContained(page: Page, label: string) {
  await waitForFonts(page);
  const { violations, measured } = await figureViolations(page);
  expect(measured, `${label}: at least one eligible figure is measured`).toBeGreaterThan(0);
  expect(violations, `${label}: every figure fits its own box and its card`).toEqual([]);
  const overflow = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(overflow.scroll, `${label}: no horizontal page overflow`).toBeLessThanOrEqual(overflow.client);
}


function isInvisible(value: string): boolean {
  const v = value.trim().toLowerCase();
  if (v === 'transparent' || v === 'rgba(0, 0, 0, 0)') return true;
  // explicit zero alpha in any color function: `... / 0)` or trailing `, 0)`.
  if (/\/\s*0\s*\)$/.test(v)) return true;
  if (/,\s*0\s*\)$/.test(v)) return true;
  return false;
}

export async function assertDashboardPaintAndDesktopAccount(page: Page) {
  // --- Active nav item: its neutral fill must actually render. ---
  const activeNav = page
    .locator('nav[aria-label="Primary navigation"] a[aria-current="page"]')
    .first();
  await expect(activeNav).toBeVisible();

  const navStyle = await activeNav.evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, color: s.color };
  });

  // The bg-primary/10 wash must paint a non-transparent tint (not rgba(0,0,0,0),
  // not the discarded `hsl(... / <alpha-value>)` which falls back to no paint).
  expect(
    isInvisible(navStyle.bg),
    `active nav background should be a visible tint, got ${navStyle.bg}`
  ).toBe(false);

  // The current item is a neutral grey pill (DESIGN.md, Sidebar), so only the visible fill is asserted.

  // --- ⌘K command palette: the pre-selected option carries bg-primary/10. ---
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
  const selected = page.locator('[role="option"][aria-selected="true"]').first();
  await expect(selected).toBeVisible();
  const selBg = await selected.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(
    isInvisible(selBg),
    `⌘K selected option should show the bg-primary/10 highlight, got ${selBg}`
  ).toBe(false);
  await page.keyboard.press('Escape');
    const accountMenuButton = page.getByRole('button', { name: /account menu/i });
    await accountMenuButton.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await waitForFonts(page);
    const desktopBox = await menu.boundingBox();
    expect(desktopBox).not.toBeNull();
    expect(desktopBox!.x).toBeGreaterThanOrEqual(-1);
    expect(desktopBox!.x + desktopBox!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);

    for (const item of await menu.locator('[role="menuitem"], [role="menuitemradio"]').all()) {
      await expect(item).toBeVisible();
      const itemBox = await item.boundingBox();
      expect(itemBox).not.toBeNull();
      expect(itemBox!.x + itemBox!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    }
    await page.keyboard.press('Shift+Tab');
    await expect(menu).toHaveCount(0);
    await expect(accountMenuButton).toBeFocused();
    // Tab leaves and closes the menu; Escape closes it and returns focus to the trigger.
    await accountMenuButton.click();
    await expect(menu).toBeVisible();
    await expect(page.locator('[role="menu"]:focus-within, [role="menu"]:focus')).toHaveCount(1);
    await page.keyboard.press('Tab');
    await expect(menu).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');

    await accountMenuButton.click();
    await expect(menu).toBeVisible();
    await expect(page.locator('[role="menu"]:focus-within, [role="menu"]:focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(accountMenuButton).toBeFocused();

    await accountMenuButton.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await expect(page.locator('[role="menu"]:focus-within, [role="menu"]:focus')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(accountMenuButton).toBeFocused();
}

export async function expectMoneyFits(tile: Locator, locator: Locator, shortValue: string, exactValue: string) {
  await expect(locator).toHaveText(shortValue);
  // A7 (RD-S1): the short value span carries the title, so AT reads the amount once.
  await expect(locator, 'the exact amount is the figure title').toHaveAttribute('title', exactValue);
  const amountMetrics = await locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return {
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      left: box.left,
      right: box.right,
    };
  });
  const containerMetrics = await tile.evaluate((container) => {
    const containerBox = container.getBoundingClientRect();
    const containerStyle = getComputedStyle(container);
    return {
      contentLeft: containerBox.left + Number.parseFloat(containerStyle.paddingLeft),
      contentRight: containerBox.right - Number.parseFloat(containerStyle.paddingRight),
    };
  });
  const metrics = { ...amountMetrics, ...containerMetrics };

  expect(metrics.scrollWidth, 'the complete formatted amount fits within its own rendered box')
    .toBeLessThanOrEqual(metrics.clientWidth);
  expect(metrics.left, 'the formatted amount starts inside its tile content edge')
    .toBeGreaterThanOrEqual(metrics.contentLeft - 0.5);
  expect(metrics.right, 'the formatted amount box stays inside its tile content edge')
    .toBeLessThanOrEqual(metrics.contentRight + 0.5);
}


export async function assertShortAccountMenu(page: Page) {
  {
    await page.getByRole('button', { name: /account menu/i }).click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await waitForFonts(page);
    const menuBox = await menu.boundingBox();
    expect(menuBox).not.toBeNull();
    expect(menuBox!.x).toBeGreaterThanOrEqual(-1);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(391);
    expect(menuBox!.y).toBeGreaterThanOrEqual(-1);
    expect(menuBox!.y + menuBox!.height).toBeLessThanOrEqual(361);

    // Eligibility is an org-scoped async read; wait for its real resolved state.
    await expect(menu.getByText('View as role')).toBeVisible({ timeout: 15_000 });

    // The popup scrolls internally when height-constrained (scrollHeight > clientHeight).
    const overflow = await menu.evaluate((el) => ({
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }));
    expect(overflow.scrollHeight).toBeGreaterThan(overflow.clientHeight);

    // Every action, including conditional Help and all preview roles, is reachable.
    const actions = await menu.locator('[role="menuitem"], [role="menuitemradio"]').all();
    expect(actions.length).toBeGreaterThanOrEqual(8);
    for (const item of actions) {
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeVisible();
      const itemBox = await item.boundingBox();
      expect(itemBox).not.toBeNull();
      expect(itemBox!.x).toBeGreaterThanOrEqual(menuBox!.x - 1);
      expect(itemBox!.x + itemBox!.width).toBeLessThanOrEqual(menuBox!.x + menuBox!.width + 1);
    }
  }
  await page.keyboard.press('Escape');
  {
    const trigger = page.getByRole('button', { name: /account menu/i });
    const original = await trigger.boundingBox();
    await trigger.click();
    await page.getByRole('menuitemradio', { name: 'Larger' }).click();
    // Wait for the size change itself before reading any box: the click returns before the re-render.
    await expect(page.locator('html')).toHaveAttribute('data-text-size', 'larger');
    const enlarged = await trigger.boundingBox();
    expect(enlarged!.height / original!.height).toBeCloseTo(1.25, 1);
    const menu = page.getByRole('menu');
    const box = await menu.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    expect(box!.y + box!.height).toBeLessThanOrEqual(360);
    await menu.getByRole('menuitemradio', { name: 'Default' }).click();
  }
}

export async function assertProjectsTableLayout(page: Page) {
  {
    // Guard against measuring an empty shell: the desktop table branch, with data rows, must be up.
    const scroller = page.getByTestId('dt-table-branch');
    await expect(scroller).toBeVisible({ timeout: 20_000 });
    const table = scroller.locator('table');
    await expect(table.locator('tbody tr').first()).toBeVisible({ timeout: 20_000 });
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
    await waitForFonts(page);

    const rows = table.locator('tbody tr');
    let verifiedCustomer = false;
    for (let index = 0; index < await rows.count(); index += 1) {
      const cells = rows.nth(index).locator('td');
      const customer = cells.nth(0).locator('a').first();
      const customerName = (await customer.textContent())?.trim() ?? '';
      if (customerName.length < 12 || !(await customer.isVisible())) continue;
      const fitsWithoutEllipsis = await customer.evaluate((element) => {
        // The customer name sits on the project cell's second line: it must end inside the cell (not clipped).
        const range = document.createRange();
        range.selectNodeContents(element);
        const text = range.getBoundingClientRect();
        const cell = element.closest('td')!.getBoundingClientRect();
        return text.right <= cell.right && element.scrollWidth <= element.clientWidth + 1;
      });
      expect(fitsWithoutEllipsis, `customer name "${customerName}" should be visible without truncation`).toBe(true);
      verifiedCustomer = true;
      break;
    }
    expect(verifiedCustomer, 'a customer name of at least 12 characters should be rendered in the table').toBe(true);

    // ux/1110 (56fc1f7ca): when every visible row shares one manager — or the viewer IS that
    // manager — the table says it ONCE above the grid ("Project manager: <name>") instead of
    // repeating a PM column. The identity must still be on screen and named; which surface renders
    // it is the composition's choice, not the oracle.
    const pmHeader = table.getByRole('columnheader', { name: 'PM', exact: true });
    if (await pmHeader.count()) {
      const pmAvatar = table.getByRole('img').first();
      await expect(pmAvatar).toBeVisible();
      const accessiblePmName = await pmAvatar.getAttribute('aria-label');
      expect(accessiblePmName?.trim().length).toBeGreaterThan(0);
      await expect(pmAvatar).toHaveAccessibleName(/\s/);
      await expect(pmAvatar).toHaveAttribute('title', accessiblePmName!);
    } else {
      const sharedManager = page.getByText(/^Project manager: /).first();
      await expect(sharedManager, 'the one shared project manager is named above the table').toBeVisible();
      expect((await sharedManager.textContent())?.replace(/^Project manager: /, '').trim().length).toBeGreaterThan(0);
    }

    for (const header of ['Project', 'Status', 'Spent']) {
      await expect(table.getByRole('columnheader', { name: header, exact: true }),
        `core Projects column "${header}" should be visible at 1440px`).toBeVisible();
    }
    // The money column carries its tax basis in the header whenever the visible rows share one
    // ("Contract (excl. PPN)" — pages/projects/projectTableColumns.tsx), so its name is a prefix
    // match; every other core header above stays an exact match.
    await expect(table.getByRole('columnheader', { name: /^Contract/ }),
      'core Projects column "Contract" should be visible at 1440px').toBeVisible();
    await expect(page.getByRole('button', { name: /optional columns/i })).toHaveCount(0);
    for (const header of ['Progress', '% of budget used']) {
      await expect(table.getByRole('columnheader', { name: header, exact: true }),
        `Projects column "${header}" should be visible when its data exists`).toBeVisible();
    }
    await expect(table.getByRole('columnheader', { name: 'Action', exact: true })).toHaveCount(0);

    const { tableWidth, tableScrollWidth, scrollerClientWidth, scrollerScrollWidth } =
      await scroller.evaluate((element) => {
        const actualTable = element.querySelector('table');
        if (!actualTable) throw new Error('DataTable desktop branch has no table');
        return {
          tableWidth: Math.ceil(actualTable.getBoundingClientRect().width),
          tableScrollWidth: actualTable.scrollWidth,
          scrollerClientWidth: element.clientWidth,
          scrollerScrollWidth: element.scrollWidth,
        };
      });
    expect(
      tableWidth,
      `Projects table width ${tableWidth}px exceeds its overflow scroller ${scrollerClientWidth}px`,
    ).toBeLessThanOrEqual(scrollerClientWidth);
    expect(
      tableScrollWidth,
      `Projects table scrollWidth ${tableScrollWidth}px exceeds its overflow scroller ${scrollerClientWidth}px`,
    ).toBeLessThanOrEqual(scrollerClientWidth);
    expect(
      scrollerScrollWidth,
      `Projects table scroller scrollWidth ${scrollerScrollWidth}px exceeds clientWidth ${scrollerClientWidth}px`,
    ).toBeLessThanOrEqual(scrollerClientWidth);

    const action = table.getByRole('button', { name: 'Row actions' }).first();
    const actionBounds = await action.boundingBox();
    const scrollerBounds = await scroller.boundingBox();
    expect(actionBounds, 'Projects row menu should be rendered').not.toBeNull();
    expect(scrollerBounds, 'Projects table viewport should be rendered').not.toBeNull();
    expect(actionBounds!.x).toBeGreaterThanOrEqual(scrollerBounds!.x);
    expect(actionBounds!.x + actionBounds!.width).toBeLessThanOrEqual(scrollerBounds!.x + scrollerBounds!.width);

    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(
      scrollWidth,
      `page scrolls sideways on /projects table view: scrollWidth ${scrollWidth} > clientWidth ${clientWidth}`,
    ).toBeLessThanOrEqual(clientWidth);
  }
  const toolbar = page.getByTestId('list-page-toolbar');
  await expect(toolbar).toBeVisible();
  const toolbarBox = await toolbar.boundingBox();
  expect(toolbarBox).not.toBeNull();
  // ux/1110 retired the old two-row pin: the shared FilterBar (search, status, count) plus the
  // permanent project filter builder (#1983) stack their own rows, the same anatomy every list now
  // uses — a density look, not a broken control. What must hold is that the toolbar's controls stay
  // reachable and never overflow it (asserted here and by the status/view scrollport checks below).
  const toolbarDimensions = await toolbar.evaluate((element) => ({ scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }));
  expect(toolbarDimensions.scrollWidth).toBeLessThanOrEqual(toolbarDimensions.clientWidth);
  // The status views are one drop-down that fits the toolbar and offers every view.
  const desktopStatus = toolbar.getByRole('combobox', { name: 'Status filter' });
  await expect(desktopStatus.locator('option').filter({ hasText: /^At risk/ })).toHaveCount(1);
  const desktopStatusBox = await desktopStatus.boundingBox();
  expect(desktopStatusBox).not.toBeNull();
  expect(desktopStatusBox!.x).toBeGreaterThanOrEqual(toolbarBox!.x - 1);
  expect(desktopStatusBox!.x + desktopStatusBox!.width).toBeLessThanOrEqual(toolbarBox!.x + toolbarBox!.width + 1);

  const scroller = page.getByTestId('dt-table-branch');
  await expect(scroller).toBeVisible({ timeout: 20_000 });
  await expect(scroller.locator('tbody tr').first()).toBeVisible({ timeout: 20_000 });
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
  await waitForFonts(page);

  const scrollerBox = await scroller.boundingBox();
  expect(scrollerBox).not.toBeNull();
  const projectHeader = scroller.getByRole('columnheader', { name: 'Project', exact: true });
  const handle = page.getByRole('separator', { name: 'Resize Project column' });
  // 56fc1f7ca reflows Projects to cards once the TABLE CONTAINER is under 1120px, so at this page
  // width only 1440 renders the desktop table (rail + padding leave ~940px at a 1200px viewport).
  // The card branch is asserted at 390 below; the resize geometry is measured where the table is.
  for (const width of [1440] as const) {
    await page.setViewportSize({ width, height: 900 });
    const headerBox = await projectHeader.boundingBox();
    // The resize handle's hit area reaches the column's right edge (its own drawing is the library's).
    const handleBox = await handle.boundingBox();
    expect(headerBox).not.toBeNull();
    expect(handleBox).not.toBeNull();
    const edge = headerBox!.x + headerBox!.width;
    expect(handleBox!.x).toBeLessThanOrEqual(edge);
    expect(handleBox!.x + handleBox!.width).toBeGreaterThanOrEqual(edge - 1);
    await projectHeader.hover();
    await expect(handle).toBeVisible();
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const projectCell = scroller.locator('tbody tr').first().locator('td').first();
  for (const element of [projectHeader, projectCell]) {
    const box = await element.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(scrollerBox!.x - 1);
    expect(box!.x + box!.width).toBeLessThanOrEqual(scrollerBox!.x + scrollerBox!.width + 1);
  }
  const rowActions = page.getByRole('button', { name: 'Row actions' }).first();
  await expect(rowActions).toBeVisible();
  const actionsBox = await rowActions.boundingBox();
  expect(actionsBox).not.toBeNull();
  expect(actionsBox!.x + actionsBox!.width).toBeLessThanOrEqual(scrollerBox!.x + scrollerBox!.width + 1);

  await expect(handle).toBeVisible();
  const before = await scroller.getByRole('columnheader', { name: 'Project', exact: true }).evaluate((el) => el.getBoundingClientRect().width);
  const box = await handle.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 64, box!.y + box!.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => scroller.getByRole('columnheader', { name: 'Project', exact: true }).evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(before + 40);
  let dimensions = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('dt-card-branch')).toBeVisible();
  await expect(page.getByTestId('dt-table-branch')).toHaveCount(0);
  const mobileToolbar = page.getByTestId('projects-mobile-toolbar');
  // On a phone the status views are one select (its "At risk" option is reached by choosing it); it must sit inside the toolbar.
  const statusSelect = mobileToolbar.getByRole('combobox', { name: 'Status filter' });
  await expect(statusSelect.locator('option', { hasText: 'At risk' })).toHaveCount(1);
  // The phone keeps the layout switch one tap away, in Options.
  await mobileToolbar.getByRole('button', { name: /^Options/ }).click();
  const boardTab = mobileToolbar.getByTestId('list-page-mobile-view-scroll').getByRole('tab', { name: 'Board', exact: true });
  await statusSelect.scrollIntoViewIfNeeded();
  await boardTab.scrollIntoViewIfNeeded();
  const phoneToolbarBox = await mobileToolbar.boundingBox();
  const layoutScrollport = mobileToolbar.getByTestId('list-page-mobile-view-scroll');
  expect(phoneToolbarBox).not.toBeNull();
  const selectBox = await statusSelect.boundingBox();
  expect(selectBox).not.toBeNull();
  expect(selectBox!.x).toBeGreaterThanOrEqual(phoneToolbarBox!.x - 1);
  expect(selectBox!.x + selectBox!.width).toBeLessThanOrEqual(phoneToolbarBox!.x + phoneToolbarBox!.width + 1);
  {
    const portBox = await layoutScrollport.boundingBox();
    const tabBox = await boardTab.boundingBox();
    expect(portBox).not.toBeNull();
    expect(tabBox).not.toBeNull();
    expect(tabBox!.x).toBeGreaterThanOrEqual(portBox!.x - 1);
    expect(tabBox!.x + tabBox!.width).toBeLessThanOrEqual(portBox!.x + portBox!.width + 1);
  }
  dimensions = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
}

export async function assertCompaniesSearchFits(page: Page) {
    // The toolbar (and its search) only render after the loading state clears.
    const search = page.getByRole('searchbox', { name: /Search companies/i });
    await expect(search).toBeVisible({ timeout: 10_000 });
    await waitForFonts(page);

    const overflow = await page.evaluate(() => {
      const main = document.querySelector('main')!;
      const input = document.querySelector('input[aria-label="Search companies"]')!;
      const box = input.getBoundingClientRect();
      return {
        mainWidth: Math.round(main.getBoundingClientRect().width),
        vw: window.innerWidth,
        searchRight: Math.round(box.right),
        searchLeft: Math.round(box.left),
      };
    });
    // GOAL ORACLE: main does not exceed the viewport, and the search sits fully
    // inside it (no horizontal clipping of the right-edge control).
    expect(overflow.mainWidth).toBeLessThanOrEqual(overflow.vw + 1);
    expect(overflow.searchRight).toBeLessThanOrEqual(overflow.vw);
    expect(overflow.searchLeft).toBeGreaterThanOrEqual(0);
}

export async function assertMinutesWithinViewport(page: Page, scheme: string) {
    // AC-MTG-021: no element's right edge exceeds the viewport.
    const bleed = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      return {
        scroll: document.documentElement.scrollWidth - vw,
        worst: Math.max(
          0,
          ...Array.from(document.querySelectorAll('.minutes-editor *')).map(
            (el) => el.getBoundingClientRect().right - vw,
          ),
        ),
      };
    });
    expect(bleed.scroll, `${scheme}: page scroll width`).toBeLessThanOrEqual(0);
    expect(bleed.worst, `${scheme}: widest editor element`).toBeLessThanOrEqual(1);
}

// ── Phase 2 (#1529) consolidated route oracles — ported verbatim from the single-purpose geometry
// specs they replace, so each route's layout sweep pays one page load per viewport/theme instead of
// one page load per assertion. ──────────────────────────────────────────────────────────────

/** AC-SBC-001 (#696): every Sales board card's money row stays inside the card's inner right edge,
 *  and no column's card list scrolls sideways. Assumes /sales?view=kanban is loaded and settled. */
export async function assertSalesBoardCards(page: Page) {
  const { cardCount, cardOverflows, listScroll } = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="project-card"]'));
    const cardOverflows: { card: string; overflowing: { el: string; right: number; innerRight: number }[] }[] = [];
    const lists = new Set<HTMLElement>();
    for (const card of cards) {
      const cs = getComputedStyle(card);
      const rect = card.getBoundingClientRect();
      const innerRight = rect.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
      const overflowing: { el: string; right: number; innerRight: number }[] = [];
      card.querySelectorAll<HTMLElement>('*').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return;
        if (r.right > innerRight + 1) {
          overflowing.push({
            el: `${el.tagName.toLowerCase()}:${(el.textContent ?? '').trim().slice(0, 24)}`,
            right: Math.round(r.right * 10) / 10,
            innerRight: Math.round(innerRight * 10) / 10,
          });
        }
      });
      cardOverflows.push({ card: card.getAttribute('aria-label') ?? '?', overflowing });
      if (card.parentElement) lists.add(card.parentElement);
    }
    const listScroll = Array.from(lists).map((l) => ({ scrollWidth: l.scrollWidth, clientWidth: l.clientWidth }));
    return { cardCount: cards.length, cardOverflows, listScroll };
  });
  expect(cardCount, 'expected seeded deal cards on the board').toBeGreaterThanOrEqual(5);

  const bad = cardOverflows.filter((c) => c.overflowing.length > 0);
  expect(bad, `card descendants end past the card's inner right edge (+1px): ${JSON.stringify(bad.slice(0, 3))}`).toEqual([]);

  const scrolling = listScroll.filter((l) => l.scrollWidth > l.clientWidth);
  expect(scrolling, `a column card list scrolls sideways: ${JSON.stringify(scrolling.slice(0, 3))}`).toEqual([]);
}

const FUNNEL_VIEWPORT_WIDTH = 768;

/** AC-SFA-001: every displayed funnel amount stays inside its stage and the page never pans at 768px. */
export async function assertFunnelAmountsContained(page: Page) {
  await expect(page.getByRole('region', { name: 'Pipeline summary' })).toBeVisible();
  await expect(page.locator('[data-funnel-stage]')).toHaveCount(5);
  await waitForFonts(page);

  // Measure the compact money actually shown by the pipeline.
  const amounts = await page.locator('[data-funnel-stage-amount]').allTextContents();
  expect(amounts.every((text) => /\p{Sc}.*\d/u.test(text))).toBe(true);
  const clippedAmounts = await page.locator('[data-funnel-stage-amount]').evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).length);
  expect(clippedAmounts, 'displayed funnel amounts must not be clipped').toBe(0);

  const containment = await page.evaluate(() => {
    const results: { i: number; stage: DOMRect | null; amount: DOMRect | null }[] = [];
    document.querySelectorAll('[data-funnel-stage]').forEach((stageEl, i) => {
      const amount = stageEl.querySelector('[data-funnel-stage-amount]');
      results.push({
        i,
        stage: stageEl.getBoundingClientRect().toJSON() as unknown as DOMRect,
        amount: amount ? (amount.getBoundingClientRect().toJSON() as unknown as DOMRect) : null,
      });
    });
    return results;
  });

  for (const { i, stage, amount } of containment) {
    expect(stage, `stage ${i} box missing`).not.toBeNull();
    expect(amount, `stage ${i} amount box missing`).not.toBeNull();
    expect(amount!.x, `stage ${i} amount starts before its stage`).toBeGreaterThanOrEqual(stage!.x - 1);
    expect(
      amount!.x + amount!.width,
      `stage ${i} amount overflows its stage: amount.right=${(amount!.x + amount!.width).toFixed(1)} > stage.right=${(stage!.x + stage!.width).toFixed(1)}`,
    ).toBeLessThanOrEqual(stage!.x + stage!.width + 1);
  }

  const pageScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(pageScrollWidth).toBeLessThanOrEqual(FUNNEL_VIEWPORT_WIDTH + 2);
}


/** AC-SFA-007: a focused stage's visible focus ring lies inside the funnel viewport, never clipped
 *  by the scroll area's own overflow. Measures the ring from computed style. */
export async function assertFunnelFocusRingInsideViewport(page: Page) {
  await expect(page.locator('[data-funnel-stage]')).toHaveCount(5);
  await waitForFonts(page);

  const stages = page.locator('[data-funnel-stage]');
  for (const index of [0, 2]) {
    // Native `.focus()` dispatches the same focus event a real Tab keypress produces and reliably
    // matches `:focus-visible` in Chromium (no prior pointer interaction targeted the element).
    await stages.nth(index).focus();

    const result = await page.evaluate((i) => {
      const scrollArea = document.querySelector('[data-testid="funnel-scroll-area"]')!;
      const stageEl = document.querySelectorAll('[data-funnel-stage]')[i] as HTMLElement;
      const cs = getComputedStyle(stageEl);
      const outlineWidth = parseFloat(cs.outlineWidth) || 0;
      const outlineOffset = parseFloat(cs.outlineOffset) || 0;
      const grow = outlineOffset + outlineWidth;
      const stageRect = stageEl.getBoundingClientRect();
      return {
        outlineStyle: cs.outlineStyle,
        outlineWidth,
        ring: {
          top: stageRect.top - grow,
          bottom: stageRect.bottom + grow,
          left: stageRect.left - grow,
          right: stageRect.right + grow,
        },
        scrollRect: scrollArea.getBoundingClientRect().toJSON() as unknown as DOMRect,
      };
    }, index);

    expect(result.outlineStyle, `stage ${index} is not showing a visible focus outline`).not.toBe('none');
    expect(result.outlineWidth, `stage ${index} has a 0px outline width while focused`).toBeGreaterThan(0);

    const { ring, scrollRect } = result;
    expect(ring.top, `stage ${index} focus ring top is clipped above the funnel viewport`)
      .toBeGreaterThanOrEqual(scrollRect.top - 1);
    expect(ring.bottom, `stage ${index} focus ring bottom is clipped below the funnel viewport`)
      .toBeLessThanOrEqual(scrollRect.top + scrollRect.height + 1);
    expect(ring.left, `stage ${index} focus ring left is clipped left of the funnel viewport`)
      .toBeGreaterThanOrEqual(scrollRect.left - 1);
    expect(ring.right, `stage ${index} focus ring right is clipped right of the funnel viewport`)
      .toBeLessThanOrEqual(scrollRect.left + scrollRect.width + 1);
  }
}

// ── AC-TBL-STICKY-001: Sales Invoices row-actions sticky geometry. ───────────────────────────

export const STICKY_EPSILON = 1.5;

/** Luminance columns of a 1-2px-wide screenshot strip, averaged per device pixel row. */
export async function stripLuminance(page: Page, x: number, y: number, width: number, height: number): Promise<number[]> {
  const buffer = await page.screenshot({ clip: { x, y, width, height } });
  const b64 = buffer.toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/png;base64,' + b64; });
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const cols: number[] = [];
    for (let cx = 0; cx < c.width; cx++) {
      let sum = 0;
      for (let cy = 0; cy < c.height; cy++) {
        const i = (cy * c.width + cx) * 4;
        sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
      }
      cols.push(sum / c.height);
    }
    return cols;
  }, b64);
}

export interface StickyGeometry {
  scroller: { left: number; right: number; top: number; bottom: number; clientWidth: number; scrollWidth: number };
  stickyTd: { left: number; right: number; top: number; bottom: number; width: number } | null;
  stickyTh: { left: number; right: number; top: number; bottom: number; width: number } | null;
  triggers: { left: number; right: number; top: number; bottom: number }[];
}

export async function measureSticky(page: Page): Promise<StickyGeometry> {
  return page.evaluate(() => {
    const scroller = document.querySelector('[data-testid="dt-table-branch"]');
    if (!scroller) throw new Error('dt-table-branch not found');
    const sBox = scroller.getBoundingClientRect();
    const sStyle = getComputedStyle(scroller);
    const row = scroller.querySelector('tbody tr');
    const td = row?.querySelector('td:last-child');
    const th = scroller.querySelector('thead th:last-child');
    const box = (el: Element | null | undefined) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
    };
    const triggers = [...scroller.querySelectorAll<HTMLButtonElement>('tbody button[aria-label="Row actions"]')]
      .filter((b) => b.offsetParent !== null)
      .map((b) => {
        const r = b.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      });
    return {
      scroller: {
        left: sBox.left,
        // The visible (clip) right edge of the scrollport.
        right: sBox.left + scroller.clientWidth - parseFloat(sStyle.borderRightWidth || '0'),
        top: sBox.top,
        bottom: sBox.bottom,
        clientWidth: scroller.clientWidth,
        scrollWidth: scroller.scrollWidth,
      },
      stickyTd: box(td),
      stickyTh: box(th),
      triggers,
    };
  });
}

/** The rendered seam must be clean surface: no glyph ink in the last pixel column of the scroller.
 *  Sampled across the header + first body row only — headless Chromium draws classic (light)
 *  scrollbars inside the scroller's bottom edge, which would pollute a full-height strip. */
export async function expectSeamClean(page: Page, scroller: { right: number; top: number; bottom: number }, mode: 'light' | 'dark') {
  const bandBottom = Math.min(scroller.top + 92, scroller.bottom - 2);
  const lums = await stripLuminance(page, scroller.right - 2, scroller.top + 1, 2, bandBottom - scroller.top - 1);
  const min = Math.min(...lums);
  const max = Math.max(...lums);
  if (mode === 'light') {
    expect(
      min,
      `seam column must carry no ink in light mode (min luminance ${min.toFixed(1)} — a glyph sliver past the sticky cell renders as dark pixels)`,
    ).toBeGreaterThanOrEqual(195);
  } else {
    expect(
      max,
      `seam column must carry no ink in dark mode (max luminance ${max.toFixed(1)} — scrolled text shows as light pixels)`,
    ).toBeLessThanOrEqual(100);
  }
}

/** Flip the theme AFTER mount: index.html's no-flash script seeds the class from localStorage on
 *  every load and would wipe a pre-goto class. */
export async function setDarkTheme(page: Page, dark: boolean) {
  await page.evaluate((d) => document.documentElement.classList.toggle('dark', d), dark);
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(dark);
}

/** AC-1201: the persistent rail shows at desktop; mobile puts Home/Approvals/Search/More in the
 *  fixed phone bar, and More opens a drawer copy of the rail. Installs the English-profile read
 *  rewrite BEFORE sign-in so the DOM landmark labels never depend on a persisted seed locale. */
export async function assertResponsiveRailAndDrawer(page: Page, email = 'exec@acme.test') {
  // The DOM landmark labels below are English; avoid dependence on a persisted seed locale
  // (shared helper — #994 lifted the repeated inline route pin into e2e/helpers.ts).
  await pinEnglishLocale(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, email);
  await page.goto('/');

  // --- Desktop: persistent grid-area rail is visible, no phone navigation trigger. ---
  const persistent = page.locator('.rail-persistent');
  await expect(persistent).toBeVisible();
  const desktopNavCount = await persistent.locator('nav a').count();
  expect(desktopNavCount).toBeGreaterThan(0);
  await expect(page.locator('.mobile-rail-toggle')).toBeHidden();

  // --- Mobile: persistent rail collapses, the phone bar carries navigation. ---
  await page.setViewportSize({ width: 560, height: 800 });
  await expect(persistent).toBeHidden();
  await expect(page.locator('.mobile-rail-toggle')).toHaveCount(0);
  const phoneNav = page.getByRole('navigation', { name: 'Phone navigation' });
  await expect(phoneNav).toBeVisible();
  await expect(phoneNav.getByRole('link', { name: /Approvals/ })).toBeVisible();
  await expect(phoneNav.getByRole('button', { name: 'More' })).toBeVisible();
}

/** UX-001: every persistent-rail nav link — Approvals included — stays inside the rail box and the
 *  800px desktop viewport height. */
export async function assertRailNavWithinViewport(page: Page, height: number) {
  const nav = page.locator('.rail-persistent nav[aria-label="Primary navigation"]');
  const approvals = nav.getByRole('link', { name: /Approvals/ });
  const sales = nav.getByRole('link', { name: 'Sales Pipeline' });
  await expect(approvals).toBeVisible();
  await expect(sales).toBeAttached();
  await waitForFonts(page);

  const railBox = await nav.boundingBox();
  const approvalsBox = await approvals.boundingBox();
  expect(railBox).not.toBeNull();
  expect(approvalsBox).not.toBeNull();
  expect(approvalsBox!.y).toBeGreaterThanOrEqual(railBox!.y);
  expect(approvalsBox!.y + approvalsBox!.height).toBeLessThanOrEqual(railBox!.y + railBox!.height);
  expect(approvalsBox!.y + approvalsBox!.height).toBeLessThanOrEqual(height);
}

// ── AC-ADMIA-005: Administration destinations reachability + overflow. ───────────────────────

export const ADMINISTRATION_ORGANIZATION_SECTIONS = [
  { name: 'Users', url: '/administration/users', testid: 'administration-panel-users', heading: 'Users' },
  {
    name: 'Organization integrations',
    url: '/administration/integrations',
    testid: 'administration-panel-integrations',
    heading: 'Organization integrations',
  },
  {
    name: 'Tax and fiscal year',
    url: '/administration/accounting',
    testid: 'administration-panel-accounting',
    heading: 'Tax and fiscal year',
  },
  { name: 'Credits', url: '/administration/credits', testid: 'administration-panel-credits', heading: 'Credits' },
] as const;

export const ADMINISTRATION_OPERATOR_SECTIONS = [
  ...ADMINISTRATION_ORGANIZATION_SECTIONS,
  { name: 'Usage', url: '/administration/usage', testid: 'administration-panel-usage', heading: 'Usage' },
  { name: 'Features', url: '/administration/features', testid: 'administration-panel-features', heading: 'Features' },
] as const;

/** Drive every Administration section: the link is reachable and navigates, the selected panel is
 *  visible, phone controls sit in the first scroll region with 44px touch targets, and neither the
 *  elements nor the page overflow horizontally. */
export async function driveAdministrationSections(
  page: Page,
  vw: number,
  height: number,
  sections: ReadonlyArray<(typeof ADMINISTRATION_OPERATOR_SECTIONS)[number]> = ADMINISTRATION_ORGANIZATION_SECTIONS,
) {
  const sectionNav = page.getByRole('navigation', { name: 'Administration sections' });
  // ux/1110 recomposed the section nav: below the sm breakpoint the nav renders ONE <select> with
  // an <option> per section instead of the link strip (pages/Administration.tsx, useIsNarrow).
  // Same journey — reach each section, panel visible, no overflow — via the control that exists.
  const narrow = vw < 600;
  for (const s of sections) {
    if (narrow) {
      const select = sectionNav.getByRole('combobox');
      await expect(select).toBeVisible();
      await select.selectOption({ label: s.name });
    } else {
      const link = sectionNav.getByRole('link', { name: s.name });
      await expect(link).toBeVisible();
      await link.click();
    }
    await expect(page).toHaveURL(new RegExp(`${s.url}$`));
    await expect(page.getByTestId(s.testid)).toBeVisible();

    // Grouped sections use the active group as the page heading, while the
    // navigation control retains the parent section name.
    const heading = page.getByRole('heading', { level: 1, name: s.heading, exact: true });
    const panelHeading = page.getByRole('heading', { name: s.heading }).first();
    await expect(heading).toBeVisible();
    await expect(panelHeading).toBeVisible();
    await waitForFonts(page);
    if (narrow) {
      const control = narrow ? sectionNav.getByRole('combobox') : sectionNav.getByRole('link', { name: s.name });
      for (const el of [heading, control]) {
        const box = await el.boundingBox();
        expect(box, `${s.name} control should have a layout box at ${vw}px`).not.toBeNull();
        expect(
          box!.y,
          `${s.name} control must sit within the first scroll region at ${vw}px — its top (${Math.round(box!.y)}px) is below the ${height}px viewport.`,
        ).toBeLessThan(height);
      }
      const controlBox = await control.boundingBox();
      expect(controlBox, `${s.name} nav control should have a layout box at ${vw}px`).not.toBeNull();
      expect(
        controlBox!.height,
        `${s.name} nav control must offer a 44px-tall phone touch target`,
      ).toBeGreaterThanOrEqual(44);
    }

    await assertNoBleed(page, vw);
  }
}

/** AC-PVT-001 (#715): at 390px the Procurement view switch has a real in-viewport box, the page
 *  does not pan, and choosing Board then Table changes what the page renders. */
export async function assertProcurementViewToggle(page: Page) {
  const openMobileOptions = async () => {
    const options = page.getByTestId('procurement-mobile-toolbar').getByRole('button', { name: 'Options' });
    if (await options.isVisible() && await options.getAttribute('aria-expanded') !== 'true') await options.click();
  };
  await openMobileOptions();
  const toggle = page.getByRole('tablist', { name: 'Procurement view' });
  await expect(toggle).toBeVisible({ timeout: 60_000 });
  await waitForFonts(page);
  const box = await toggle.boundingBox();
  expect(box, 'the view tablist has a rendered box').not.toBeNull();
  expect(box!.width).toBeGreaterThan(0);
  expect(box!.height).toBeGreaterThan(0);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390 + 1);

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth, 'the page must not pan sideways at 390px').toBeLessThanOrEqual(overflow.clientWidth);

  const boardStage = page.locator('[data-testid^="prstage-"]').first();
  const tableTab = toggle.getByRole('tab', { name: 'Table' });
  const boardTab = toggle.getByRole('tab', { name: 'Board' });

  await expect(tableTab).toHaveAttribute('aria-selected', 'true');
  await expect(boardStage).toHaveCount(0);

  await boardTab.click();
  await openMobileOptions();
  await expect(boardTab).toHaveAttribute('aria-selected', 'true');
  await expect(boardStage).toBeVisible();

  await tableTab.click();
  await openMobileOptions();
  await expect(tableTab).toHaveAttribute('aria-selected', 'true');
  await expect(boardStage).toHaveCount(0);
}

/** AC-BWO-004 (#785): on the project Work order tab each visible Invoice action stays inside its
 *  order row and table, with no sideways scroll on the page. `names` carries locale-specific labels. */
export async function assertWorkOrderInvoiceContainment(
  page: Page,
  names: { invoice: string; workOrderNumber: string; workOrdersTable: string; rowActions: string },
) {
  const billableOrder = page.getByRole('table', { name: names.workOrdersTable, exact: true })
    .getByRole('row').filter({ hasText: names.workOrderNumber });
  await expect(billableOrder).toBeVisible({ timeout: 60_000 });
  await billableOrder.getByRole('button', { name: names.rowActions, exact: true }).click();
  const invoiceAction = page.getByRole('menuitem', { name: names.invoice, exact: true });
  await expect(invoiceAction).toBeVisible();
  await waitForFonts(page);
  const actionBox = await invoiceAction.boundingBox();
  const viewport = page.viewportSize()!;
  expect(actionBox).not.toBeNull();
  expect(actionBox!.x).toBeGreaterThanOrEqual(0);
  expect(actionBox!.x + actionBox!.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(actionBox!.y).toBeGreaterThanOrEqual(0);
  expect(actionBox!.y + actionBox!.height).toBeLessThanOrEqual(viewport.height + 1);
  await page.keyboard.press('Escape');
  const pageOverflow = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(pageOverflow.scroll, 'the page scrolls sideways').toBeLessThanOrEqual(pageOverflow.client);
}

/** AC-RAM-004 (#688): the LifecycleStepper scroll region's :focus-visible ring is drawn inward, so
 *  its overflow-hidden clip wrapper never slices it. */
export async function assertStepperFocusRingNotClipped(page: Page) {
  const scrollContainer = page.getByTestId('stepper-scroll-container');
  await scrollContainer.focus();

  const result = await page.evaluate(() => {
    const wrapper = document.querySelector('[data-testid="stepper-clip-wrapper"]')!;
    const region = document.querySelector('[data-testid="stepper-scroll-container"]') as HTMLElement;
    const cs = getComputedStyle(region);
    const outlineWidth = parseFloat(cs.outlineWidth) || 0;
    const outlineOffset = parseFloat(cs.outlineOffset) || 0;
    const grow = outlineOffset + outlineWidth;
    const regionRect = region.getBoundingClientRect();
    return {
      outlineStyle: cs.outlineStyle,
      outlineWidth,
      ring: {
        top: regionRect.top - grow,
        bottom: regionRect.bottom + grow,
        left: regionRect.left - grow,
        right: regionRect.right + grow,
      },
      wrapperRect: wrapper.getBoundingClientRect().toJSON() as unknown as DOMRect,
    };
  });

  expect(result.outlineStyle, 'the stepper scroll region shows no visible focus outline when focused').not.toBe('none');
  expect(result.outlineWidth, 'the stepper scroll region has a 0px outline width while focused').toBeGreaterThan(0);

  const { ring, wrapperRect } = result;
  expect(ring.top, `focus ring top (${ring.top.toFixed(1)}) is clipped above the wrapper (${wrapperRect.top.toFixed(1)})`)
    .toBeGreaterThanOrEqual(wrapperRect.top - 1);
  expect(ring.bottom, `focus ring bottom (${ring.bottom.toFixed(1)}) is clipped below the wrapper (${(wrapperRect.top + wrapperRect.height).toFixed(1)})`)
    .toBeLessThanOrEqual(wrapperRect.top + wrapperRect.height + 1);
  expect(ring.left, `focus ring left (${ring.left.toFixed(1)}) is clipped left of the wrapper (${wrapperRect.left.toFixed(1)})`)
    .toBeGreaterThanOrEqual(wrapperRect.left - 1);
  expect(ring.right, `focus ring right (${ring.right.toFixed(1)}) is clipped right of the wrapper (${(wrapperRect.left + wrapperRect.width).toFixed(1)})`)
    .toBeLessThanOrEqual(wrapperRect.left + wrapperRect.width + 1);
}

/** Open the milestone card grid on a project overview (the seeded phase-editor surface). */
export async function openMilestoneCardGrid(page: Page) {
  await page.getByRole('region', { name: 'Phase timeline' })
    .getByRole('button', { name: 'Update phases', exact: true }).click();
  await expect(page.getByTestId('milestone-card-grid')).toBeVisible({ timeout: 20_000 });
  await waitForFonts(page);
}

/** AC-RAM-004: the milestone percentage column never collides with the (possibly long) phase name. */
export async function assertMilestonePctClearOfName(page: Page) {
  const card = page
    .getByTestId('milestone-card-grid')
    .locator('section')
    .filter({ hasText: 'Commissioning & Grid Connection' });
  await expect(card).toBeVisible();
  await waitForFonts(page);

  const nameBox = await card.getByTestId('milestone-phase-name').boundingBox();
  const pctBox = await card.getByTestId('milestone-phase-pct').boundingBox();
  expect(nameBox, 'milestone phase name did not render a bounding box').not.toBeNull();
  expect(pctBox, 'milestone phase percentage did not render a bounding box').not.toBeNull();

  const nameRight = nameBox!.x + nameBox!.width;
  const pctLeft = pctBox!.x;
  const horizontallyClear = nameRight <= pctLeft + 1;
  const nameBottom = nameBox!.y + nameBox!.height;
  const pctTop = pctBox!.y;
  const pctBottom = pctBox!.y + pctBox!.height;
  const verticallyClear = nameBottom <= pctTop + 1 || nameBox!.y >= pctBottom - 1;

  expect(
    horizontallyClear || verticallyClear,
    `phase name box (right=${nameRight.toFixed(1)}, y=${nameBox!.y.toFixed(1)}..${nameBottom.toFixed(1)}) overlaps the percentage box (left=${pctLeft.toFixed(1)}, y=${pctTop.toFixed(1)}..${pctBottom.toFixed(1)})`,
  ).toBe(true);
}

/** AC-RAM-004 round 3: every milestone phase name renders each of its words on a single line — a
 *  word split across two line tops means the browser had to break INSIDE the word. */
export async function assertMilestoneNamesWrapAtWords(page: Page) {
  const grid = page.getByTestId('milestone-card-grid');
  await expect(grid).toBeVisible({ timeout: 20_000 });
  await waitForFonts(page);

  const nameEls = grid.getByTestId('milestone-phase-name');
  const count = await nameEls.count();
  expect(count, 'expected the seeded delivery phases to render as cards').toBeGreaterThan(0);

  for (let i = 0; i < count; i += 1) {
    const nameEl = nameEls.nth(i);
    const result = await nameEl.evaluate((el) => {
      const node = el.firstChild;
      if (!node || node.nodeType !== Node.TEXT_NODE) {
        return { name: el.textContent ?? '', brokenWords: [] as string[] };
      }
      const text = node.textContent ?? '';
      const brokenWords: string[] = [];
      for (const match of text.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, match.index!);
        range.setEnd(node, match.index! + match[0].length);
        const lineTops = new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)));
        if (lineTops.size > 1) brokenWords.push(match[0]);
      }
      return { name: el.textContent ?? '', brokenWords };
    });

    expect(
      result.brokenWords,
      `"${result.name}" broke word(s) [${result.brokenWords.join(', ')}] mid-word — every word must stay on one line`,
    ).toEqual([]);
  }
}

/** AC-RD-HDR-001: the compact project header strip — one details disclosure, every figure inside
 *  its tile (a figure or an em dash, never prose), no horizontal bleed at 1024px. */
export async function assertCompactProjectHeader(page: Page) {
  const moneyPosition = page.getByRole('region', { name: 'Money position' });
  const stages = moneyPosition.locator('dl[aria-label="Contract to payment"] > div');
  await expect(moneyPosition.getByTestId('contract-value-amount')).toBeVisible();
  // Net fewer always-visible elements: the header's own disclosure is gone, the rail owns the codes.
  await expect(page.getByText('More project details', { exact: true })).toHaveCount(0);
  await openProjectDetails(page);
  await expect(page.getByTestId('project-detail-rail')).toBeVisible();
  // No prose in a figure slot: every figure is a money amount, a percentage or an em dash.
  // Contract and Spent are the strip's two stat tiles; the later stages (invoiced, paid ...) are the list below it
  // and each appears only once its figure is known, so a project with none still has the two tiles.
  const statTiles = moneyPosition.getByTestId('stat-tile');
  await expect(statTiles.first()).toBeVisible();
  for (let i = 0; i < await statTiles.count(); i++) {
    const tile = statTiles.nth(i);
    const value = tile.locator('[data-figure-tier]').first();
    const visible = (await value.evaluate((el) => {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('.sr-only, button, [data-testid="fx-equivalent"]').forEach((n) => n.remove());
      return clone.textContent ?? '';
    })).trim();
    expect(visible === '' || FIGURE_TEXT.test(visible), `stat tile ${i} value "${visible}" is a figure or omitted when unknown, never prose`).toBe(true);
    const box = await tile.evaluate((el) => {
      const tileBox = el.getBoundingClientRect();
      const line = el.querySelector('[data-figure-tier]')!.parentElement as HTMLElement;
      const v = line.getBoundingClientRect();
      return { overflow: line.scrollWidth - line.clientWidth, left: v.left, right: v.right, tileLeft: tileBox.left, tileRight: tileBox.right, vw: window.innerWidth };
    });
    expect(box.overflow, `stat tile ${i} figure fits its box`).toBeLessThanOrEqual(1);
    expect(box.left, `stat tile ${i} figure stays inside its tile`).toBeGreaterThanOrEqual(box.tileLeft - 0.5);
    expect(box.right, `stat tile ${i} figure stays inside its tile`).toBeLessThanOrEqual(box.tileRight + 0.5);
    expect(box.tileRight, `stat tile ${i} stays inside the viewport`).toBeLessThanOrEqual(box.vw + 0.5);
  }
  const count = await stages.count();
  for (let i = 0; i < count; i++) {
    // The figure is the tile's first dd (label above it, the share-of-contract caption below).
    const value = stages.nth(i).locator(':scope > dd').first();
    const visible = (await value.evaluate((el) => {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('.sr-only, button, [data-testid="fx-equivalent"]').forEach((n) => n.remove());
      return clone.textContent ?? '';
    })).trim();
    // A tile figure may carry its compact unit ("$7.8M", "Rp 13,6 M"): the shared FIGURE_TEXT shape.
    expect(visible === '' || FIGURE_TEXT.test(visible), `tile ${i} value "${visible}" is a figure or omitted when unknown, never prose`).toBe(true);
    const box = await stages.nth(i).evaluate((el) => {
      const stage = el.getBoundingClientRect();
      const v = el.querySelector(':scope > dd') as HTMLElement;
      const value = v.getBoundingClientRect();
      return { overflow: v.scrollWidth - v.clientWidth, left: value.left, right: value.right, stageLeft: stage.left, stageRight: stage.right, vw: window.innerWidth };
    });
    expect(box.overflow, `tile ${i} figure fits its box`).toBeLessThanOrEqual(1);
    expect(box.left, `tile ${i} figure stays inside its row`).toBeGreaterThanOrEqual(box.stageLeft - 0.5);
    expect(box.right, `tile ${i} figure stays inside its row`).toBeLessThanOrEqual(box.stageRight + 0.5);
    expect(box.stageRight, `tile ${i} stays inside the viewport`).toBeLessThanOrEqual(box.vw + 0.5);
  }
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

/** AC-S24-004: the selected-stage phone list — the stage list, first card and its complete long
 *  amount all render inside a 390px viewport that never pans sideways. */
export async function assertPhonePipelineGeometry(page: Page) {
  const measure = await page.evaluate(() => {
    const viewportWidth = document.documentElement.clientWidth;
    const pageWidth = document.documentElement.scrollWidth;
    const list = document.querySelector<HTMLElement>('[data-testid="sales-phone-stage-list"]');
    const card = list?.querySelector<HTMLElement>('[data-testid="project-card"]');
    const name = card?.querySelector<HTMLElement>('button');
    const customer = card?.querySelector<HTMLElement>('span.truncate');
    const listBox = list?.getBoundingClientRect();
    const cardBox = card?.getBoundingClientRect();
    const amount = Array.from(card?.querySelectorAll('span') ?? []).find(
      (el) => el.textContent?.replace(/\D/g, '') === '1250000000000',
    );
    const amountBox = amount?.getBoundingClientRect();
    return {
      viewportWidth,
      pageWidth,
      viewportHeight: document.documentElement.clientHeight,
      listBox: listBox ? { left: listBox.left, right: listBox.right, width: listBox.width } : null,
      cardBox: cardBox ? { top: cardBox.top, bottom: cardBox.bottom, left: cardBox.left, right: cardBox.right } : null,
      amountBox: amountBox ? { top: amountBox.top, bottom: amountBox.bottom, left: amountBox.left, right: amountBox.right } : null,
      name: name ? { clientWidth: name.clientWidth, scrollWidth: name.scrollWidth } : null,
      customer: customer ? { clientWidth: customer.clientWidth, scrollWidth: customer.scrollWidth } : null,
    };
  });
  expect(measure.pageWidth, 'the phone document must not pan sideways').toBeLessThanOrEqual(measure.viewportWidth);
  expect(measure.listBox, 'the selected-stage result list has a rendered box').not.toBeNull();
  expect(measure.listBox!.left).toBeGreaterThanOrEqual(0);
  expect(measure.listBox!.right).toBeLessThanOrEqual(measure.viewportWidth + 1);
  expect(measure.cardBox, 'the first phone opportunity is rendered above the fold').not.toBeNull();
  expect(measure.cardBox!.top).toBeGreaterThanOrEqual(0);
  expect(measure.cardBox!.bottom).toBeLessThanOrEqual(measure.viewportHeight);
  expect(measure.amountBox, 'the complete long source-currency amount has a rendered box').not.toBeNull();
  expect(measure.amountBox!.left).toBeGreaterThanOrEqual(measure.cardBox!.left - 1);
  expect(measure.amountBox!.right).toBeLessThanOrEqual(measure.cardBox!.right + 1);
  expect(measure.name?.scrollWidth).toBeLessThanOrEqual(measure.name?.clientWidth ?? 0);
  expect(measure.customer?.scrollWidth).toBeLessThanOrEqual(measure.customer?.clientWidth ?? 0);
}

/** Same as assertResponsiveRailAndDrawer, but waits for the on-demand rail to arrive before it counts the links. */
export async function assertResponsiveRailAfterItLoads(page: Page, email = 'exec@acme.test') {
  // The DOM landmark labels below are English; avoid dependence on a persisted seed locale
  // (shared helper — #994 lifted the repeated inline route pin into e2e/helpers.ts).
  await pinEnglishLocale(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, email);
  await page.goto('/');

  // --- Desktop: persistent grid-area rail is visible, no phone navigation trigger. ---
  const persistent = page.locator('.rail-persistent');
  await expect(persistent).toBeVisible();
  // The rail module loads on demand (#3534): until it arrives the slot holds a placeholder with no links.
  await expect(persistent.locator('nav a').first()).toBeVisible({ timeout: 15_000 });
  const desktopNavCount = await persistent.locator('nav a').count();
  expect(desktopNavCount).toBeGreaterThan(0);
  await expect(page.locator('.mobile-rail-toggle')).toBeHidden();

  // --- Mobile: persistent rail collapses, the phone bar carries navigation. ---
  await page.setViewportSize({ width: 560, height: 800 });
  await expect(persistent).toBeHidden();
  await expect(page.locator('.mobile-rail-toggle')).toHaveCount(0);
  const phoneNav = page.getByRole('navigation', { name: 'Phone navigation' });
  await expect(phoneNav).toBeVisible();
  await expect(phoneNav.getByRole('link', { name: /Approvals/ })).toBeVisible();
  await expect(phoneNav.getByRole('button', { name: 'More' })).toBeVisible();
}

/** Every body cell of every table/grid holds its content: no cell content runs past the cell's right edge
 *  (the column check of procurement-columns, applied to every cell). Returns the offenders. */
export async function findCellOverflows(page: Page) {
  return page.evaluate((hiddenSrc) => {
    const hidden = new Function(`return ${hiddenSrc}`)() as (el: Element) => boolean;
    const out: { table: string; row: number; col: string; text: string; over: number; kind: string; ws: string; ov: string }[] = [];
    document.querySelectorAll('table').forEach((table, ti) => {
      const heads = Array.from(table.querySelectorAll<HTMLElement>('thead th'));
      table.querySelectorAll<HTMLElement>('tbody tr').forEach((tr, ri) => {
        // A group heading row spans the table: only rows with a cell per column count.
        if (tr.children.length !== heads.length) return;
        Array.from(tr.children).forEach((cell, ci) => {
          const c = cell as HTMLElement;
          const box = c.getBoundingClientRect();
          if (box.width === 0) return;
          const head = heads[ci];
          const col = head?.dataset.colKey ?? head?.textContent?.trim() ?? String(ci);
          let worst = 0;
          const found: { el: Element | null } = { el: null };
          c.querySelectorAll('*').forEach((el) => {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0 || hidden(el)) return;
            const over = r.right - box.right;
            if (over > 1 && over > worst) { worst = over; found.el = el; }
          });
          if (!found.el && c.scrollWidth > c.clientWidth + 1) { worst = c.scrollWidth - c.clientWidth; found.el = c; }
          const culprit = found.el;
          if (culprit) {
            const cs = getComputedStyle(culprit);
            out.push({ table: `table#${ti}`, row: ri, col, text: (culprit.textContent ?? '').trim().slice(0, 40), over: Math.round(worst), kind: `${culprit.tagName.toLowerCase()}.${(culprit.getAttribute('class') ?? '').slice(0, 40)}`, ws: cs.whiteSpace, ov: cs.overflowX });
          }
        });
      });
    });
    return out;
  }, VISUALLY_HIDDEN_SRC);
}

export async function assertCellsHoldContent(page: Page) {
  expect(await findCellOverflows(page), 'a table cell whose content runs past its own column').toEqual([]);
}
