// @e2e-isolation: self-isolated — writes one uniquely-named manual journal and two uniquely-named ledger accounts (deleted afterwards) per run as the seed Finance user and approves it as the seed Executive; no shared seed row is read or changed.
/**
 * AC-MJE-040 — #895, the one cross-stack journey for a manual journal: Finance drafts a balanced journal and submits it,
 * a DIFFERENT member (the Executive) approves it, and it goes to the ledger. The second approver is the rule under test:
 * the maker never sees Approve on their own journal. The send to the ledger needs a connected ledger; where the lane has
 * none the approval still stands and the drawer says the send failed (the journal is not approved twice).
 */
import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { openAppPath, pickComboboxOption, requireServiceRoleKey, signIn } from './helpers';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';

const SUPABASE_URL = requireMatchingLocalSupabaseUrls(process.env.SUPABASE_URL, process.env.VITE_SUPABASE_URL);
const SERVICE_KEY = requireServiceRoleKey();
const FINANCE_ID = '00000000-0000-0000-0000-0000000000a3';
const EXEC_ID = '00000000-0000-0000-0000-0000000000a1';
const ORG_ID = process.env.E2E_ORG_ID ?? '00000000-0000-0000-0000-000000000001';

let accounts: string[] = [];
test.afterEach(async () => {
  if (!SUPABASE_URL || !SERVICE_KEY || accounts.length === 0) return;
  const { error } = await createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } }).from('erp_account_mirror').delete().in('erp_name', accounts);
  if (error) throw new Error(`AC-MJE-040 cleanup: ${error.message}`);
});

test('AC-MJE-040 Finance drafts and submits a journal; the Executive approves it; the maker is never offered Approve', async ({ page }) => {
  if (!SUPABASE_URL || !SERVICE_KEY) throw new Error('AC-MJE-040 needs the local Supabase URL and the service-role key from scripts/e2e-local.sh.');
  const run = crypto.randomUUID().slice(0, 8);
  const memo = `Bank fee ${run}`;
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  // #3574: the seed organisation is on ERPNext, so each line's account is chosen from the account list. The submit checks it against
  // the chart of the connected company. The stack runs no Edge Functions, so the list the server would send is supplied here.
  accounts = [`6100 - Bank charges ${run} - E2E`, `1010 - Bank ${run} - E2E`];
  const binding = await admin.from('external_org_bindings').select('config').eq('org_id', ORG_ID).eq('external_tier', 'erpnext').single();
  if (binding.error) throw new Error(`AC-MJE-040 binding: ${binding.error.message}`);
  const seeded = await admin.from('erp_account_mirror').insert(accounts.map((name, i) => ({
    org_id: ORG_ID, company: (binding.data.config as { company: string }).company, erp_name: name, account_name: name, root_type: 'Expense', report_type: 'Profit and Loss',
    is_group: false, account_currency: 'IDR', lft: 9300 + 2 * i, rgt: 9301 + 2 * i, refresh_id: crypto.randomUUID(),
  })));
  if (seeded.error) throw new Error(`AC-MJE-040 accounts: ${seeded.error.message}`);
  await page.route('**/functions/v1/external-items', (route) => route.fulfill({ json: { source: 'mirror', accounts: accounts.map((account) => ({
    account, accountName: account, accountNumber: null, parentAccount: null, rootType: 'Expense', isGroup: false, disabled: false,
  })) } }));

  // Finance: draft → submit.
  await signIn(page, 'finance@acme.test');
  await openAppPath(page, '/journals');
  await page.getByRole('button', { name: 'New journal' }).click();
  const form = page.getByRole('dialog', { name: 'New journal' });
  await form.getByLabel(/Memo/).fill(memo);
  await pickComboboxOption(form.getByRole('group', { name: 'Line 1' }), page, /^Account$/, new RegExp(accounts[0]));
  await form.getByRole('group', { name: 'Line 1' }).getByLabel(/^Debit/).fill('10');
  await pickComboboxOption(form.getByRole('group', { name: 'Line 2' }), page, /^Account$/, new RegExp(accounts[1]));
  await form.getByRole('group', { name: 'Line 2' }).getByLabel(/^Credit/).fill('10');
  await form.getByRole('button', { name: 'Submit' }).click();
  const own = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: memo }) });
  await expect(own.getByText('Submitted')).toBeVisible();
  // The maker may not approve their own journal (the organisation has more than one member).
  await expect(own.getByRole('button', { name: 'Approve' })).toHaveCount(0);

  // Executive: approve.
  await signIn(page, 'exec@acme.test');
  await openAppPath(page, '/journals');
  await page.getByRole('button', { name: new RegExp(`Open ${memo}`) }).click();
  const drawer = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: memo }) });
  await drawer.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('dialog', { name: 'Approve this journal?' }).getByRole('button', { name: 'Approve' }).click();

  // The approval is the second person's, whatever the ledger answers afterwards. The lane has no connected ledger, so the
  // journal rests at exactly 'approved'; 'posted' belongs to AC-MJE-003 (the ledger's answer), not to this journey.
  await expect.poll(async () => {
    const { data } = await admin.from('journal_entries').select('status, approver_id, maker_id').eq('memo', memo).maybeSingle();
    return data ? { approver: data.approver_id, maker: data.maker_id, status: data.status } : null;
  }, { timeout: 30_000 }).toEqual({ approver: EXEC_ID, maker: FINANCE_ID, status: 'approved' });
});
