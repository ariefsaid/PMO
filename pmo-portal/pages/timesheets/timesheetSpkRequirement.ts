import type { TFunction } from 'i18next';

export type WorkOrderRequirement = 'required' | 'optional' | 'unknown';

/** A missing SPK blocks Submit only: a Draft row may be saved without one. Unknown requirements block both. */
export function validateTimesheetSpk(
  rows: Array<{ rowId?: string; projectId: string; attribution: { workOrderId: string | null } }>,
  requirements: Record<string, WorkOrderRequirement>,
): { missing: string[]; unavailable: boolean } {
  const missing: string[] = [];
  let unavailable = false;
  for (const row of rows) {
    const requirement = requirements[row.projectId] ?? 'unknown';
    if (requirement === 'unknown') unavailable = true;
    if (requirement === 'required' && !row.attribution.workOrderId) missing.push(row.rowId ?? row.projectId);
  }
  return { missing, unavailable };
}

/** The form bar's next step for missing SPKs: names how many rows need one ("Pilih SPK untuk 1 baris dulu"). */
export function spkBarMessage(state: { missing: string[]; unavailable: boolean }, t: TFunction): string | undefined {
  if (state.missing.length) {
    return t('timesheets:footer.chooseSpkFirst', {
      count: state.missing.length,
      defaultValue_one: 'Choose a work order for {{count}} row first',
      defaultValue_other: 'Choose a work order for {{count}} rows first',
    });
  }
  return state.unavailable ? t('timesheets:spkUnavailable', { defaultValue: 'Load work orders before saving this week.' }) : undefined;
}
