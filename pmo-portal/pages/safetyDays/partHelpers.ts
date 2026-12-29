import type { RosterWorker } from '@/src/lib/db/safetyDays';
import type { PersonIdentity } from '@/src/components/blocks/fields';

/** Heading ids of the five parts, the targets of the "Go to" row (#3858). */
export const PART_HEADING = { fitness: 'safety-part-fitness', toolbox: 'safety-part-toolbox', checklist: 'safety-part-checklist', permits: 'safety-part-permits', officer: 'safety-part-officer' };

/** Name for a worker id: the roster's display name, or a neutral fallback when the viewer may not see names. */
export function workerName(roster: RosterWorker[], id: string | null, fallback: string): string {
  if (!id) return fallback;
  return roster.find((w) => w.worker_id === id)?.display_name ?? fallback;
}

/** A rostered worker as the shared person option reads it: the crew name and code tell two workers with one name apart. */
export function workerIdentity(w: RosterWorker): PersonIdentity {
  return { id: w.worker_id, name: w.display_name, code: w.code, context: [w.crew_name, w.crew_code] };
}
