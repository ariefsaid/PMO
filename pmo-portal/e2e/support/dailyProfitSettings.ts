import { ORG_ID, need, ok, serviceClient } from './jobFixtures';

/** The settings of daily profit, each a table with the organisation in `org_id`. */
const TABLES = ['org_revenue_plan_settings', 'org_non_working_dates', 'daily_cost_groups', 'daily_profit_settings', 'fuel_prices'];

/**
 * Runs a journey of the serial lane on empty daily profit settings: the revenue plan off, a week of five working days and days of
 * eight hours. The organisation gets its own settings back.
 */
export async function withOwnSettings(db: ReturnType<typeof serviceClient>, journey: () => Promise<void>) {
  const kept = await Promise.all(TABLES.map(async (table) => [table, need(table, await db.from(table).select('*').eq('org_id', ORG_ID))] as const));
  const hours = need('hours', await db.from('organizations').select('equipment_working_hours').eq('id', ORG_ID).single()).equipment_working_hours as number;
  const clear = async () => { for (const table of TABLES) ok(`clear ${table}`, await db.from(table).delete().eq('org_id', ORG_ID)); };
  try {
    await clear();
    ok('plan off', await db.from('org_revenue_plan_settings').insert({ org_id: ORG_ID, enabled: false, working_weekdays: [1, 2, 3, 4, 5] }));
    ok('hours', await db.from('organizations').update({ equipment_working_hours: 8 }).eq('id', ORG_ID));
    await journey();
  } finally {
    await clear();
    for (const [table, rows] of kept) if (rows.length > 0) ok(`restore ${table}`, await db.from(table).insert(rows));
    ok('restore hours', await db.from('organizations').update({ equipment_working_hours: hours }).eq('id', ORG_ID));
  }
}
