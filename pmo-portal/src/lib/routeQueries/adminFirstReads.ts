import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { settingsGroupForHash } from '../admin/settingsGroups';
import type { IntegrationBinding } from '../repositories/types';
import { erpSetupQuery, integrationBindingsQuery, integrationHealthQuery, orgTaxDefaultQuery, paymentChannelListQuery, paymentChannelsOnQuery } from './adminReads';
import { orgSwitchKey } from './useOrgSwitch';

/**
 * The first reads of two administration pages (#3392). They start from the startup code: a file loaded on demand waits
 * behind the hundred files of the page's own section, which held these reads back 300 ms on a slow computer.
 */
interface Context { orgId: string; hash: string; isCurrent: () => boolean; start: (query: { queryKey: QueryKey; queryFn: () => Promise<unknown> }) => Promise<void> }

export async function startIntegrationsReads(client: QueryClient, { orgId, isCurrent, start }: Context): Promise<void> {
  const bindings = integrationBindingsQuery(orgId);
  await start(bindings);
  if (!isCurrent()) return;
  // The page checks each connection that is on, and the accounting setup, only after the connections are known.
  const on = (client.getQueryData<IntegrationBinding[]>(bindings.queryKey) ?? []).filter((binding) => binding.status === 'active').map((binding) => binding.external_tier);
  for (const tier of on) if (tier === 'clickup' || tier === 'erpnext') void start(integrationHealthQuery(orgId, tier));
  if (on.includes('erpnext')) void start(erpSetupQuery(orgId));
}

export function startAccountingReads(client: QueryClient, { orgId, hash, start }: Context): void {
  void start(orgTaxDefaultQuery(orgId));
  // The payment channels show in the part that the address names, unless their module's answer is "off", as on the page.
  if (settingsGroupForHash('accounting', hash) !== 'accounting-orders' || client.getQueryData(orgSwitchKey(orgId, 'modulePurchasingExtras')) === false) return;
  void start(paymentChannelsOnQuery(orgId));
  void start(paymentChannelListQuery(orgId));
}
