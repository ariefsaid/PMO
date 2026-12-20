export type WorkOrderRequirement = 'required' | 'optional' | 'unknown';

/** Missing or failed evidence never permits a save or submission. */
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
