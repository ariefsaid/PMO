/**
 * #1599 ECX-3 — the ERP company's default accounts and cost centre, set from PMO (clients never work in the ERP).
 *
 * set-company-defaults: the CALLER asks the database (`request_company_defaults`, migration 0910), which re-asserts role,
 * membership and org and checks each choice against the mirrored chart; the tier's writer then checks the same rule against the
 * ERP's own records, writes only the fields that change and reads the company back; the database records only that read-back
 * (`record_company_defaults_result`). A refusal is recorded in plain words; an ERP that cannot be reached records nothing.
 * Saves for one connection run one at a time (#2425), so an older write never lands in the ERP after a newer one was recorded.
 *
 * company-defaults-options: refreshes the company's cost centres from the ERP into the mirror, then offers each slot only the
 * mirrored targets that fit it (the same rule), so a person is never shown a choice that would be refused, and says whether a
 * request for the connection is still being saved (`pending`), so Save waits for it.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '../../../pmo-portal/src/lib/appError.ts';
import { fetchAllPages, type PageResult } from '../../../pmo-portal/src/lib/pagedRead.ts';
import { AdapterError } from '../../../pmo-portal/src/lib/adapterSeam/contract.ts';
import { COMPANY_DEFAULT_SLOTS, defaultTargetProblem, type CompanyDefaultSlot } from '../../../pmo-portal/src/lib/adapterSeam/companyDefaults.ts';
import { companyDefaultsForOrg, hasCompanyDefaultsWriter } from '../_shared/companyDefaultsForOrg.ts';
import { logStructuredError } from '../_shared/errorLog.ts';
import { erpReason } from '../_shared/erpReason.ts';
import type { ConnectCtx } from './connect.ts';

/** How long a pending request counts as still being saved: past the longest a setup call can run, so a request whose save
 *  ended without an answer (the ERP could not be reached) does not hold Save back for good. */
export const PENDING_SAVE_WINDOW_MS = 5 * 60_000;

/** The plain-words refusal of a save that found another one for the same connection still running. */
export const SAVE_IN_PROGRESS = 'Another change to the company accounts is still being saved, so this one was not saved. Try again in a few minutes.';

/** The lease on a save must outlive the longest run of the function (400 s), or a slow save would lose its turn while it still
 *  writes; the lease function (0490) allows 15 minutes at most. It frees the turn of a save that was cut off. */
const SAVE_LEASE_TTL = '7 minutes';
/** A second save asks for its turn this often and this many times: about 6 s, well inside the screen's 20 s limit. */
const SAVE_TURN_ATTEMPTS = 13;
const SAVE_TURN_PAUSE_MS = 500;

type RpcFailure = (e: { code?: string; message?: string }) => AppError;
interface Request { id: string; company: string; values: Record<string, string> }

function assertTier(tier: string): void {
  if (!hasCompanyDefaultsWriter(tier)) throw new AppError('Setting company defaults from PMO is not available for this ERP yet', 'BAD_REQUEST');
}

async function recordResult(sc: SupabaseClient, orgId: string, requestId: string, readBack: unknown, rejection: string | null) {
  const { data, error } = await sc.rpc('record_company_defaults_result', { p_org_id: orgId, p_request_id: requestId, p_read_back: readBack, p_rejection: rejection });
  if (error) throw new AppError('The change could not be recorded', 'INTERNAL');
  return data as { state: string; reason?: string };
}

/**
 * Runs one save while no other save for the same connection (one per org and ERP) runs, on the expiring lease of migration 0490.
 * The turn covers the request, the ERP write and the recording, and is given back after a failure too. Only the holder can give
 * it back, so asking is harmless for a save that never got its turn, and frees a turn whose answer was lost.
 */
async function inSaveTurn<T>(sc: SupabaseClient, orgId: string, tier: string, save: () => Promise<T>): Promise<T> {
  const turn = { p_job: `company-defaults:${orgId}:${tier}`, p_holder: crypto.randomUUID() };
  try {
    for (let attempt = 1; ; attempt += 1) {
      const { data, error } = await sc.rpc('claim_ops_job_lease', { ...turn, p_ttl: SAVE_LEASE_TTL });
      if (error) throw new AppError('The request could not be completed', 'INTERNAL');
      if (data === true) break;
      if (attempt >= SAVE_TURN_ATTEMPTS) throw new AppError(SAVE_IN_PROGRESS, 'config-rejected');
      await new Promise((resolve) => setTimeout(resolve, SAVE_TURN_PAUSE_MS));
    }
    return await save();
  } finally {
    // A failed release never changes the save's own answer; the lease then ends by itself.
    const { error } = await sc.rpc('release_ops_job_lease', turn);
    if (error) logStructuredError({ fn: 'external-set-company', errorCode: 'COMPANY_DEFAULTS_LEASE_RELEASE_FAILED' });
  }
}

export async function setCompanyDefaults(ctx: ConnectCtx, tier: string, rpcFailure: RpcFailure) {
  assertTier(tier);
  return await inSaveTurn(ctx.serviceClient, ctx.orgId, tier, () => saveCompanyDefaults(ctx, tier, rpcFailure));
}

async function saveCompanyDefaults(ctx: ConnectCtx, tier: string, rpcFailure: RpcFailure) {
  const { data, error } = await ctx.callerClient.rpc('request_company_defaults', { p_tier: tier, p_values: ctx.body.values ?? null });
  if (error) throw rpcFailure(error);
  const request = data as Request;
  const target = await companyDefaultsForOrg(ctx.serviceClient, ctx.orgId, tier);
  if (target.company !== request.company) {
    await recordResult(ctx.serviceClient, ctx.orgId, request.id, null, 'The ERP connection changed while this was being set, so nothing was recorded.');
    throw new AppError('The ERP connection changed; reload and try again', 'config-rejected');
  }
  let result;
  try {
    result = await target.writer.set(request.values);
  } catch (err) {
    if (err instanceof AdapterError && err.code === 'commit-rejected') {
      const reason = erpReason(err) ?? 'The ERP refused this change.';
      await recordResult(ctx.serviceClient, ctx.orgId, request.id, null, reason);
      throw new AppError(reason, 'config-rejected');
    }
    // The write may or may not have landed: record nothing; the request stays pending and a retry reads the company first.
    throw new AppError('The ERP could not be reached, so nothing was recorded. Try again.', 'external-unreachable');
  }
  const recorded = await recordResult(ctx.serviceClient, ctx.orgId, request.id, result.readBack, null);
  if (recorded.state !== 'applied') throw new AppError(recorded.reason ?? 'The change was not recorded. Try again.', 'config-rejected');
  return { ok: true, written: result.written, defaults: result.readBack };
}

export async function companyDefaultOptions(ctx: ConnectCtx, tier: string) {
  assertTier(tier);
  const target = await companyDefaultsForOrg(ctx.serviceClient, ctx.orgId, tier);
  let centres;
  try {
    centres = await target.costCentres();
  } catch {
    throw new AppError('The ERP could not be reached; try again.', 'external-unreachable');
  }
  const { error: mirrorError } = await ctx.serviceClient.rpc('replace_erp_cost_centre_mirror', { p_org_id: ctx.orgId, p_company: target.company, p_rows: centres });
  if (mirrorError) throw new AppError('The request could not be completed', 'INTERNAL');
  type Row = { erp_name: string; company: string; is_group: boolean; disabled: boolean; root_type?: string | null; account_type?: string | null };
  const targets = (table: string, columns: string) => fetchAllPages<Row>((from, to) => ctx.serviceClient.from(table).select(columns)
    .eq('org_id', ctx.orgId).eq('company', target.company).eq('is_group', false).eq('disabled', false).order('erp_name').range(from, to) as unknown as PromiseLike<PageResult<Row>>)
    .catch(() => { throw new AppError('The request could not be completed', 'INTERNAL'); });
  const [accounts, mirrored, pending] = await Promise.all([
    targets('erp_account_mirror', 'erp_name,company,is_group,disabled,root_type,account_type'),
    targets('erp_cost_centre_mirror', 'erp_name,company,is_group,disabled'),
    ctx.serviceClient.from('erp_company_default_requests').select('id')
      .eq('org_id', ctx.orgId).eq('external_tier', tier).eq('company', target.company).eq('state', 'pending')
      .gte('requested_at', new Date(Date.now() - PENDING_SAVE_WINDOW_MS).toISOString()).limit(1),
  ]);
  if (pending.error) throw new AppError('The request could not be completed', 'INTERNAL');
  const fits = (slot: CompanyDefaultSlot, rows: Row[]) => rows.filter((row) => defaultTargetProblem(slot, target.company, {
    name: row.erp_name, company: row.company, isGroup: row.is_group, disabled: row.disabled, rootType: row.root_type ?? null, accountType: row.account_type ?? null,
  }) === null).map((row) => row.erp_name);
  const options = Object.fromEntries(COMPANY_DEFAULT_SLOTS.map((slot) =>
    [slot, fits(slot, slot === 'cost_centre' ? mirrored : accounts)]));
  return { company: target.company, options, pending: (pending.data ?? []).length > 0 };
}
