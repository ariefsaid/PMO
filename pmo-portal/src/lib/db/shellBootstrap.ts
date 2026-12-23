import type { QueryClient } from '@tanstack/react-query';
import { seedOrgReads } from './orgSettingsBatch';
import { toRow, type ExternalDomainOwnershipDbRow } from './externalDomainOwnership';
import { createSessionReadClient, supabase } from '@/src/lib/supabase/client';
import { rowsToOrgTerms, type OrgTermRow } from '@/src/lib/i18n/orgTerms';
import { rowsToRoleNames, type RoleNameRow } from '@/src/lib/db/orgRoleNames';
import { projectResolvedFeatures, type ResolvedFeatureRow } from '@/src/lib/db/orgFeatures';
import { toOrgPlan } from '@/src/lib/db/orgPlan';
import type { StageNameRow } from '@/src/lib/status/orgStageNames';
import { ORG_TERMINOLOGY_KEY } from '@/src/hooks/useOrgTerminology';
import { ORG_ROLE_NAMES_KEY } from '@/src/hooks/useOrgRoleNames';
import { ORG_STAGE_NAMES_KEY } from '@/src/hooks/useOrgStageNames';
import { orgFeatureQueryKey, orgPlanGroupQueryKey } from '@/src/hooks/useOrgFeatures';
import { HIDE_PRICES_ENABLED_KEY, MAY_SEE_PRICES_KEY } from '@/src/hooks/useHidePrices';

/**
 * `shell_bootstrap()` (migration 2810): the signed-in shell's start-up reads in ONE request. Security invoker,
 * so row-level security and each called function still decide every answer. A section the server leaves out
 * (an inactive member's features and plan; the price answer while hiding is off) is not seeded, so its own
 * hook makes that request exactly as before.
 */
export interface ShellBootstrap {
  profile: { id: string; org_id: string | null } & Record<string, unknown> | null;
  org?: { default_locale: string | null; default_number_locale: string | null; default_timezone: string | null; default_currency?: string | null; lifecycle_state?: string; leave_requests_enabled?: boolean; leave_approver_role?: string | null; module_people_crews?: boolean; module_site_day?: boolean; clearance_checklist_enabled?: boolean } | null;
  safety_records_enabled?: boolean;
  may_order_purchases?: boolean;
  ownership?: Pick<ExternalDomainOwnershipDbRow, 'id' | 'org_id' | 'external_tier' | 'domain'>[];
  project_bindings?: unknown[];
  terminology?: OrgTermRow[];
  role_names?: RoleNameRow[];
  stage_names?: StageNameRow[];
  features?: ResolvedFeatureRow[];
  plan?: unknown;
  is_operator?: boolean;
  hide_prices_enabled?: boolean;
  may_see_prices?: boolean;
}

/** `null` when the call fails or is not deployed yet: the caller then reads the profile on its own. */
export async function readShellBootstrap(accessToken?: string): Promise<ShellBootstrap | null> {
  try {
    const { data, error } = await (accessToken ? createSessionReadClient(accessToken) : supabase).rpc('shell_bootstrap');
    return error ? null : asBootstrap(data);
  } catch {
    return null;
  }
}

/**
 * The entry code starts the sign-in read before React renders (F4a). `getSession()` reads the stored session and refreshes
 * an expired token first; with no stored session nothing is sent. The RPC uses that exact token, independent of subsequent session changes.
 */
const EARLY_READ_WINDOW_MS = 5_000;
let early: Promise<{ userId: string; accessToken: string; startedAt: number; boot: ShellBootstrap | null } | null> | null = null;

/** The answer index.html asked for before any code loaded. Taken once, and only for the token the client itself holds. */
interface HeadSignIn { token: string; startedAt: number; answer: Promise<unknown> }
function takeHeadSignIn(): HeadSignIn | undefined {
  const holder = window as { __earlySignIn?: HeadSignIn };
  const head = holder.__earlySignIn;
  delete holder.__earlySignIn;
  return head;
}

const asBootstrap = (data: unknown): ShellBootstrap | null =>
  data && typeof data === 'object' && 'profile' in data ? data as ShellBootstrap : null;

export function startEarlyShellBootstrap(): void {
  const head = takeHeadSignIn();
  let startedAt = Date.now();
  early = supabase.auth.getSession()
    .then(async ({ data }) => {
      const userId = data.session?.user?.id;
      const accessToken = data.session?.access_token;
      if (!userId || !accessToken) return null;
      let boot: ShellBootstrap | null = null;
      if (head && head.token === accessToken) {
        boot = asBootstrap(await head.answer);
        if (boot) startedAt = head.startedAt;
      }
      boot ??= await readShellBootstrap(accessToken);
      return { userId, accessToken, startedAt, boot };
    })
    .catch(() => null);
}

/**
 * The early answer: only when it STARTED recently for this user and access token AND its profile is this user. Otherwise `null`: read again.
 * It stays available until the provider drops it (profile loaded, manual refresh, sign-out), so two auth events of one page load share it.
 * A slow answer still counts: asking a slow database the same question again only makes the wait longer.
 */
export async function earlyShellBootstrap(userId: string, accessToken: string): Promise<ShellBootstrap | null> {
  const providerStart = Date.now();
  const result = await early;
  if (!result) return null;
  const recent = result.startedAt <= providerStart
    && providerStart - result.startedAt <= EARLY_READ_WINDOW_MS;
  return recent && result.userId === userId && !!accessToken && result.accessToken === accessToken
    && result.boot?.profile?.id === userId ? result.boot : null;
}

/** The early answer is spent: the profile is loaded, a manual refresh asks for the current row, or the person signed out. */
export function dropEarlyShellBootstrap(): void {
  early = null;
}

/** Put each answer under the key (and in the shape) its own hook reads, so no hook re-requests it. */
export function seedShellQueries(qc: QueryClient, boot: ShellBootstrap): void {
  const profile = boot.profile;
  if (!profile?.org_id) return;
  const org = profile.org_id;
  const set = (key: readonly unknown[], value: unknown) => qc.setQueryData(key, value);
  if (boot.org?.default_currency) {
    seedOrgReads(boot.org);
    set(['fx-context', org], { currency: boot.org.default_currency, timezone: boot.org.default_timezone ?? 'UTC' });
  }
  if (typeof boot.safety_records_enabled === 'boolean') set(['org-setting', org, 'safetyRecords'], boot.safety_records_enabled);
  if (typeof boot.may_order_purchases === 'boolean') set(['may-order-purchases', org], boot.may_order_purchases);
  if (boot.ownership) set(['external-domain-ownership', org], boot.ownership.map(toRow));
  if (boot.project_bindings) set(['integrations', 'project-bindings', org], boot.project_bindings);
  if (boot.org !== undefined) {
    set(['org-locale-defaults', org], {
      defaultLocale: boot.org?.default_locale ?? null,
      defaultNumberLocale: boot.org?.default_number_locale ?? null,
      defaultTimezone: boot.org?.default_timezone ?? null,
    });
  }
  if (boot.terminology) set([...ORG_TERMINOLOGY_KEY, org], rowsToOrgTerms(boot.terminology));
  if (boot.role_names) set([ORG_ROLE_NAMES_KEY[0], org], rowsToRoleNames(boot.role_names));
  if (boot.stage_names) set([ORG_STAGE_NAMES_KEY[0], org], boot.stage_names);
  if (boot.features) set(orgFeatureQueryKey(org), projectResolvedFeatures(boot.features));
  if (boot.plan !== undefined) set(orgPlanGroupQueryKey(org), toOrgPlan(boot.plan));
  if (typeof boot.is_operator === 'boolean') set(['operator', 'isOperator'], boot.is_operator);
  if (typeof boot.hide_prices_enabled === 'boolean') set([HIDE_PRICES_ENABLED_KEY, org], boot.hide_prices_enabled);
  const mayKey = [MAY_SEE_PRICES_KEY, org, profile.id] as const;
  if (typeof boot.may_see_prices === 'boolean') set(mayKey, boot.may_see_prices);
  // The server leaves may_see_prices out while hiding is off. An older cached answer must not survive that: when hiding
  // turns on again the hook would trust it (fresh for 5 minutes) and show a price the database now withholds.
  else if (typeof boot.hide_prices_enabled === 'boolean') qc.removeQueries({ queryKey: mayKey, exact: true });
}
