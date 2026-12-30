/**
 * repositories/orgSettingStatus.ts (#2990) — on or off, for the settings overview, of the settings that are not on the switch module
 * (`orgSwitches.ts`) because their value lives in another table or is saved with companion fields. Each read asks the shared
 * organisation read for its part of the row (`org_id` is each settings table's key, so its row is embedded), so the whole overview
 * costs one request; if that request fails each setting asks again on its own. A read that fails throws: it is never "off".
 */
import type { Database } from '@/src/lib/supabase/database.types';
import { AppError, toAppError } from '@/src/lib/appError';
import { readOrgColumns } from '@/src/lib/db/orgSettingsBatch';
import { wrap } from './repositoryErrors';

type SettingsTable = keyof Pick<Database['public']['Tables'], 'org_three_way_match_settings' | 'labour_cost_settings' | 'org_equipment_plan_settings'>;
type Status = { table: SettingsTable } | { column: keyof Pick<Database['public']['Tables']['organizations']['Row'], 'dsr_stock_issue'> };

export const ORG_SETTING_STATUSES = {
  dsrStockIssue: { column: 'dsr_stock_issue' },
  threeWayMatch: { table: 'org_three_way_match_settings' },
  labourCost: { table: 'labour_cost_settings' },
  equipmentPlan: { table: 'org_equipment_plan_settings' },
} satisfies Record<string, Status>;
export type OrgSettingStatusKey = keyof typeof ORG_SETTING_STATUSES;

/** No row in the settings table means the setting was never turned on, as each setting's own reader says. */
export const orgSettingStatusRepository = {
  isOn: (key: OrgSettingStatusKey): Promise<boolean> => wrap(async () => {
    const status: Status = ORG_SETTING_STATUSES[key];
    const { data, error } = await readOrgColumns(['column' in status ? status.column : `${status.table}(enabled)`]);
    if (error) throw toAppError(error);
    if (!data) throw new AppError('The organisation could not be read.', 'no-org');
    if ('column' in status) return data[status.column] === true;
    return (data[status.table] as { enabled?: boolean } | null)?.enabled === true;
  }),
};
