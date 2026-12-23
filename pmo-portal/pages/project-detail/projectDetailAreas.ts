export type Area = 'overview' | 'orders' | 'budget' | 'procurement' | 'tasks' | 'issues' | 'contract' | 'materials' | 'documents' | 'activity';
/** The tabs in the order of the project manager's work: the day's work first, then money, then the papers. */
export const AREAS: Area[] = ['overview', 'tasks', 'orders', 'procurement', 'budget', 'issues', 'contract', 'materials', 'documents', 'activity'];
/** Old deep links keep working: the merged areas absorb their former tabs. */
export function areaFromParam(param: string | undefined): Area {
  if (param === 'work-orders' || param === 'billing') return 'contract';
  if (param === 'history') return 'activity';
  return (AREAS as string[]).includes(param ?? '') ? (param as Area) : 'overview';
}
