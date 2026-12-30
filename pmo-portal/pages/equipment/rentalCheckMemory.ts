/**
 * The machines a person ran the rental invoice check on, kept in this browser so next month they are one tap away (#3862).
 * One entry per organisation and person. Only the machine's id, code and name are kept, never an amount.
 * The month is the calendar month in which the check was run.
 */
export interface CheckedMachine { id: string; code: string; name: string }
type Stored = Record<string, CheckedMachine[]>;
export interface CheckMemoryScope { orgId: string; userId: string }

const key = (s: CheckMemoryScope) => `pmo:rental-check:v1:${s.orgId}:${s.userId}`;
const isMachine = (m: unknown): m is CheckedMachine => {
  const x = m as Partial<CheckedMachine> | null;
  return !!x && typeof x.id === 'string' && typeof x.code === 'string' && typeof x.name === 'string';
};

/** The machines checked in `month` (`YYYY-MM`); none when the browser has no readable entry. */
export function machinesCheckedIn(scope: CheckMemoryScope, month: string): CheckedMachine[] {
  try {
    const list = (JSON.parse(window.localStorage.getItem(key(scope)) ?? '{}') as Stored | null)?.[month];
    return Array.isArray(list) ? list.filter(isMachine) : [];
  } catch { return []; }
}

/** Adds a checked machine to `month`, and keeps only that month and `previousMonth`. */
export function rememberChecked(scope: CheckMemoryScope, month: string, previousMonth: string, { id, code, name }: CheckedMachine): void {
  const before = machinesCheckedIn(scope, previousMonth);
  const now = machinesCheckedIn(scope, month).filter((m) => m.id !== id);
  try {
    window.localStorage.setItem(key(scope), JSON.stringify({ ...(before.length ? { [previousMonth]: before } : {}), [month]: [...now, { id, code, name }] } satisfies Stored));
  } catch { /* storage is off or full: the check itself still stands */ }
}
