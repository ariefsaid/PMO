// @e2e-isolation: self-isolated, box-run journey for #3589. Its own organisation with fictional data, deleted in afterAll.
// The requester, approver and storekeeper move two material requests through the app's own functions as themselves:
//   A "held": approved, waiting for the storekeeper to send, past its needed-by day, with a purchase of the same item;
//   B "short": approved, sent and posted with 40 of 60 bags of cement and all 40 rebars.
// The clock is then moved back in this organisation only (owner SQL, triggers off) so the delay is real days, not minutes.
// HV_PHASE=before walks the same states on the unchanged app and only takes pictures; HV_PHASE=after (default) also asserts.
// Pictures and a JSON log go to HV_OUT (default ~/hv3589/<phase>).
import { test, expect, type Browser, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { serviceClient, need, inDays } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { sqlAsOwner } from './support/jobFixtures';

const PHASE = process.env.HV_PHASE ?? 'after';
const AFTER = PHASE === 'after';
const OUT = process.env.HV_OUT ?? `${homedir()}/hv3589/${PHASE}`;
const log: Record<string, unknown>[] = [];
test.use({ actionTimeout: 15_000, navigationTimeout: 15_000 });

type Actor = { id: string; email: string; remove: () => Promise<void> };
const fx = {} as {
  org: string; pw: string; requester: Actor; approver: Actor; keeper: Actor;
  a: { id: string; number: string }; b: { id: string; number: string }; purchase: { id: string; title: string };
};

async function roleClient(email: string, pw: string): Promise<SupabaseClient> {
  const c = createClient(process.env.SUPABASE_URL as string, process.env.VITE_SUPABASE_ANON_KEY as string, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password: pw });
  if (error) throw error;
  return c;
}
const rpc = async <T>(c: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await c.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
};

async function note(page: Page, name: string) {
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  const state = await page.evaluate(() => ({
    url: location.pathname,
    status: [...document.querySelectorAll('[role=status]')].map((e) => (e as HTMLElement).innerText.trim()).filter(Boolean),
    trace: (document.querySelector('[data-testid=mrq-trace]') as HTMLElement | null)?.innerText ?? null,
    lines: (document.querySelector('[aria-label="Items"], [aria-label="Barang"]') as HTMLElement | null)?.innerText ?? null,
  }));
  log.push({ name, ...state });
}

async function signIn(browser: Browser, email: string, width: number, prefs: { theme?: string; size?: string } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, hasTouch: width < 600, colorScheme: prefs.theme === 'dark' ? 'dark' : 'light' });
  await ctx.addInitScript(([theme, size]) => { localStorage.setItem('theme', theme); localStorage.setItem('text-size', size); }, [prefs.theme ?? 'light', prefs.size ?? 'default']);
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password|kata sandi/i).fill(fx.pw);
  await page.getByRole('button', { name: /sign in|masuk/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15_000 });
  return { ctx, page };
}

/** From the landing screen to Material requests by the menu: the sidebar on a desk, More on a phone. */
async function openRequestsByMenu(page: Page) {
  // A phone keeps Material requests behind More in the bottom bar; a desk shows it in the sidebar once the shell has drawn.
  if ((page.viewportSize()?.width ?? 1440) < 768) await page.getByRole('button', { name: /^(more|lainnya)$/i }).first().click();
  await page.getByRole('link', { name: /^(material requests|permintaan material)$/i }).first().click();
  await page.waitForURL(/\/material-requests$/);
  const all = page.getByRole('button', { name: /^(all requests|semua permintaan)$/i }).first();
  if (await all.isVisible().catch(() => false)) await all.click();
}

test.describe('HV-3589 trace a material exception through procurement and receipt', () => {
  // One worker shares the organisation; a red test does not skip the pictures and the storekeeper's walk after it.
  test.describe.configure({ mode: 'default' });
  test.beforeAll(async () => {
    test.setTimeout(300_000);
    mkdirSync(OUT, { recursive: true });
    const db = serviceClient('HV-3589');
    const must = need('HV-3589');
    const sfx = randomUUID().slice(0, 6);
    fx.pw = `Hv3589-${sfx}-Aa1!`;
    fx.org = must('organisation', await db.from('organizations').insert({ name: `Harbourline Builders ${sfx}`, default_currency: 'IDR', default_timezone: 'Asia/Jakarta', built_in_roles_enabled: true }).select('id').single()).id;
    const actor = async (jobRole: string, email: string, name: string): Promise<Actor> => {
      const u = await createJobRoleUser(db, fx.org, jobRole);
      const r = await db.auth.admin.updateUserById(u.id, { email, password: fx.pw, email_confirm: true });
      if (r.error) throw r.error;
      must('profile', await db.from('profiles').update({ email, full_name: name, locale: 'en', number_locale: 'en-US' }).eq('id', u.id).select('id'));
      return { id: u.id, email, remove: u.remove };
    };
    fx.requester = await actor('engineer', `hv3589-eng-${sfx}@example.test`, 'Dewi Lestari');
    fx.approver = await actor('project_manager', `hv3589-pm-${sfx}@example.test`, 'Bima Santoso');
    fx.keeper = await actor('storekeeper', `hv3589-sk-${sfx}@example.test`, 'Agus Wijaya');

    const org = fx.org;
    const project = must('project', await db.from('projects').insert({ org_id: org, name: 'Kemang Office Tower Phase 1', code: 'KOT-1', status: 'Ongoing Project', currency: 'IDR', project_manager_id: fx.approver.id }).select('id').single());
    const wo = must('work order', await db.from('work_orders').insert({ org_id: org, project_id: project.id, wo_number: 'SPK-118', title: 'Basement slab pour', status: 'Issued', order_value: 250_000_000,
      responsible_person_id: fx.requester.id, issued_at: new Date().toISOString(), tax_treatment: 'exclusive', tax_amount: 0, currency: 'IDR' }).select('id').single());
    const central = must('central', await db.from('stock_warehouses').insert({ org_id: org, code: 'MAIN', name: 'Main store Cakung', kind: 'central' }).select('id').single());
    must('site', await db.from('stock_warehouses').insert({ org_id: org, code: 'SITE-KOT1', name: 'KOT-1 site store', kind: 'site', project_id: project.id }).select('id'));
    must('keeper', await db.from('stock_warehouse_keepers').insert({ org_id: org, warehouse_id: central.id, user_id: fx.keeper.id }).select('user_id'));
    const unit = async (code: string, name: string) => must('unit', await db.from('stock_units').insert({ org_id: org, code, name, whole_only: true }).select('id').single());
    const bag = await unit('bag', 'Bag'); const pc = await unit('pc', 'Piece');
    const cement = must('cement', await db.from('stock_items').insert({ org_id: org, code: 'CEM-PC-50', name: 'Portland cement', description: 'Type I, 50 kg bag', unit_id: bag.id }).select('id').single());
    const rebar = must('rebar', await db.from('stock_items').insert({ org_id: org, code: 'RB-D13', name: 'Deformed rebar', description: 'BjTS 420, 13 mm, 12 m length', unit_id: pc.id }).select('id').single());
    // The cement has an allowance on the work order (400 bags); the rebar has none, so its line carries the reason the app asks for.
    const boq = must('boq', await db.from('boq_items').insert({ org_id: org, project_id: project.id, item_code: 'STR-01', description: 'Basement slab concrete', unit: 'm3', quantity: 120, rate: 1_200_000 }).select('id').single());
    must('wo line', await db.from('work_order_lines').insert({ org_id: org, work_order_id: wo.id, boq_item_id: boq.id, quantity: 120 }).select('id'));
    must('allowance', await db.from('boq_material_allowances').insert({ org_id: org, boq_item_id: boq.id, item_id: cement.id, planned_quantity: 400 }).select('id'));
    must('chain', await db.from('approval_chain_steps').insert({ org_id: org, position: 1, role: 'Project Manager', label: 'Plan check' }).select('id'));

    const eng = await roleClient(fx.requester.email, fx.pw);
    const pm = await roleClient(fx.approver.email, fx.pw);
    const sk = await roleClient(fx.keeper.email, fx.pw);
    const raise = async (lines: Array<{ item_id: string; quantity: number; over_plan_reason?: string }>) => {
      const id = await rpc<string>(eng, 'mrq_save_draft', { p_request_id: null, p_client_request_id: randomUUID(), p_header: { work_order_id: wo.id, needed_by: inDays(2), note: null }, p_lines: lines });
      await rpc(eng, 'mrq_submit', { p_request_id: id, p_client_request_id: randomUUID() });
      await rpc(pm, 'mrq_decide_step', { p_request_id: id, p_step_position: 1, p_decision: 'approve', p_reason: null, p_source_warehouse_id: null });
      return { id, number: must('number', await db.from('material_requests').select('number').eq('id', id).single()).number as string };
    };
    fx.a = await raise([{ item_id: cement.id, quantity: 60 }]);
    fx.b = await raise([{ item_id: cement.id, quantity: 60 }, { item_id: rebar.id, quantity: 40, over_plan_reason: 'Starter bars for the lift pit, not planned yet' }]);

    // The storekeeper receives stock into the central store, then sends B with only 40 of the 60 bags.
    await rpc(sk, 'create_stock_document', { p_header: { kind: 'receive', warehouse_id: central.id }, p_lines: [{ item_id: cement.id, quantity: '100', unit_cost: '65000' }, { item_id: rebar.id, quantity: '100', unit_cost: '120000' }], p_post: true, p_client_request_id: randomUUID() });
    const docId = await rpc<string>(sk, 'mrq_retry_transfer', { p_request_id: fx.b.id, p_source_warehouse_id: central.id });
    const doc = must('transfer', await sk.from('stock_documents').select('kind, warehouse_id, to_warehouse_id, project_id, work_order_id').eq('id', docId).single());
    const header = Object.fromEntries(Object.entries(doc).filter(([, v]) => v !== null));
    await rpc(sk, 'save_stock_draft', { p_document_id: docId, p_header: header, p_lines: [{ item_id: cement.id, quantity: '40' }, { item_id: rebar.id, quantity: '40' }] });
    await rpc(sk, 'post_stock_document', { p_document_id: docId });

    // The requester asks Purchasing for the missing 20 bags on the same project and work order (quantity only matters here).
    const pid = randomUUID();
    await rpc(eng, 'create_procurement_with_items', { p_id: pid, p_header: { title: 'Cement top-up for basement slab', project_id: project.id, work_order_id: wo.id },
      p_items: [{ id: randomUUID(), name: 'Portland cement 50 kg', quantity: 20, rate: 65000, stock_item_id: cement.id }] });
    fx.purchase = { id: pid, title: 'Cement top-up for basement slab' };

    // Move this organisation's clock back: A was raised 7 days ago and approved 4 days ago, needed 2 days ago; B was delivered yesterday.
    const ids = `'${fx.a.id}'::uuid`;
    sqlAsOwner(`
      update public.material_request_events set created_at = created_at - interval '7 days' where request_id = ${ids};
      update public.material_request_events set created_at = created_at + interval '3 days' where id = (select id from public.material_request_events where request_id = ${ids} order by created_at desc, id desc limit 1);
      update public.material_request_steps set decided_at = decided_at - interval '4 days' where request_id = ${ids};
      update public.material_requests set needed_by = (now() at time zone 'Asia/Jakarta')::date - 2, created_at = created_at - interval '7 days', submitted_at = submitted_at - interval '7 days' where id = ${ids};
      update public.material_request_events set created_at = created_at - interval '9 days' where request_id = '${fx.b.id}'::uuid;
      update public.material_requests set needed_by = (now() at time zone 'Asia/Jakarta')::date - 3, created_at = created_at - interval '9 days', submitted_at = submitted_at - interval '9 days' where id = '${fx.b.id}'::uuid;
      update public.stock_documents set posted_at = posted_at - interval '1 day' where id = '${docId}'::uuid;
    `);
    log.push({ name: 'setup', requestA: fx.a.number, requestB: fx.b.number, purchase: pid });
  });

  test.afterAll(async () => {
    writeFileSync(`${OUT}/walk-log.json`, JSON.stringify({ phase: PHASE, at: new Date().toISOString(), log }, null, 2));
    if (fx.org) removeJobOrganization(fx.org);
    for (const a of [fx.requester, fx.approver, fx.keeper]) await a?.remove().catch(() => undefined);
  });

  test('the requester finds which request is held, by whom and how late, then sees what arrived short and what Purchasing has', async ({ browser }) => {
    test.setTimeout(300_000);
    for (const width of [1440, 390]) {
      const { ctx, page } = await signIn(browser, fx.requester.email, width);
      await openRequestsByMenu(page);
      await note(page, `job-01-list-${width}`);
      // Only A is open past its needed-by day, so the one Late marker on the list is A's.
      if (AFTER) await expect(page.getByTestId('mrq-list-late')).toHaveText('Late 2 days');

      await page.getByText(fx.a.number, { exact: true }).first().click();
      await page.waitForURL(new RegExp(`/material-requests/${fx.a.id}$`));
      await note(page, `job-02-held-${width}`);
      if (AFTER) {
        await expect(page.getByTestId('mrq-trace-holder')).toHaveText('With the stock keeper to choose the warehouse and send');
        await expect(page.getByTestId('mrq-trace-since')).toContainText('4 days');
        await expect(page.getByTestId('mrq-trace-late')).toContainText('Late by 2 days');
        const purchases = page.getByTestId('mrq-trace-purchases');
        await expect(purchases.getByRole('link')).toHaveCount(1);
        await expect(purchases).toContainText('orders 20 bag of Portland cement');
        await expect(purchases).not.toContainText(/\bRp\b|\bIDR\b|65[.,]000/);
        // Follow the purchase and come back to the same request without searching again.
        await purchases.getByRole('link').click();
        await page.waitForURL(new RegExp(`/procurement/${fx.purchase.id}`));
        await expect(page.getByText(fx.purchase.title).first()).toBeVisible();
        await note(page, `job-03-purchase-${width}`);
        await page.goBack();
        await page.waitForURL(new RegExp(`/material-requests/${fx.a.id}$`));
        await expect(page.getByTestId('mrq-trace-holder')).toBeVisible();
      }

      await page.goto('/material-requests');
      const all = page.getByRole('button', { name: /^(all requests)$/i }).first();
      if (await all.isVisible().catch(() => false)) await all.click();
      await page.getByText(fx.b.number, { exact: true }).first().click();
      await page.waitForURL(new RegExp(`/material-requests/${fx.b.id}$`));
      await note(page, `job-04-short-${width}`);
      if (AFTER) {
        await expect(page.getByTestId('mrq-trace-holder')).toContainText('Delivered on');
        await expect(page.getByTestId('mrq-trace-short')).toContainText('1 item arrived short');
        await expect(page.getByTestId('mrq-trace-late')).toHaveCount(0);
        await expect(page.getByTestId('mrq-line-outstanding').first()).toContainText('Short by 20 bag');
        await expect(page.getByTestId('mrq-line-outstanding').nth(1)).toContainText('In full');
      }
      await ctx.close();
    }
  });

  test('the storekeeper finds the request held with them and reaches the send action', async ({ browser }) => {
    test.setTimeout(300_000);
    const { ctx, page } = await signIn(browser, fx.keeper.email, 390);
    await openRequestsByMenu(page);
    await note(page, 'keeper-01-list-390');
    await page.getByText(fx.a.number, { exact: true }).first().click();
    await page.waitForURL(new RegExp(`/material-requests/${fx.a.id}$`));
    await note(page, 'keeper-02-held-390');
    if (AFTER) await expect(page.getByTestId('mrq-trace-holder')).toHaveText('With the stock keeper to choose the warehouse and send');
    await page.getByRole('button', { name: 'Choose warehouse and send' }).click();
    await note(page, 'keeper-03-send-dialog-390');
    await page.keyboard.press('Escape');
    await ctx.close();
  });

  for (const width of [1440, 390]) {
    test(`pictures of the held and short requests at ${width}`, async ({ browser }) => {
      test.setTimeout(300_000);
      const db = serviceClient('HV-3589 pictures');
      const cells = [
        { tag: 'en-light-default', locale: 'en', theme: 'light', size: 'default' }, { tag: 'en-dark-default', locale: 'en', theme: 'dark', size: 'default' },
        { tag: 'id-light-default', locale: 'id', theme: 'light', size: 'default' }, { tag: 'id-dark-default', locale: 'id', theme: 'dark', size: 'default' },
        ...(width === 390 ? [{ tag: 'en-light-large', locale: 'en', theme: 'light', size: 'large' }, { tag: 'en-light-larger', locale: 'en', theme: 'light', size: 'larger' }]
          : [{ tag: 'id-dark-large', locale: 'id', theme: 'dark', size: 'large' }, { tag: 'id-dark-larger', locale: 'id', theme: 'dark', size: 'larger' }]),
      ];
      for (const c of cells) {
        await db.from('profiles').update({ locale: c.locale, number_locale: c.locale === 'id' ? 'id-ID' : 'en-US' }).eq('id', fx.requester.id);
        const { ctx, page } = await signIn(browser, fx.requester.email, width, c);
        for (const [state, id] of [['held', fx.a.id], ['short', fx.b.id]] as const) {
          await page.goto(`/material-requests/${id}`);
          await page.getByRole('heading').first().waitFor();
          await note(page, `v-${state}-${width}-${c.tag}`);
        }
        await ctx.close();
      }
      await db.from('profiles').update({ locale: 'en', number_locale: 'en-US' }).eq('id', fx.requester.id);
    });
  }
});
