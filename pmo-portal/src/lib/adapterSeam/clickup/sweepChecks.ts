/**
 * clickup/sweepChecks.ts — the two checks the ClickUp sweep makes beside the change feed (#3805). Pure: the caller supplies the reads and writes.
 *
 *  - `checkMissingTasks`: a task deleted in ClickUp whose webhook was lost never appears in the change feed, so its PMO mirror stays live.
 *    Each tick asks ClickUp for a bounded batch of the mirrors, round-robin through a cursor. ONLY a 404 means "deleted": a task that
 *    moved to another List still answers, and any other failure (auth, rate limit, outage) is "unreadable", never a reason to archive.
 *  - `refreshMemberMap`: the member map was built once, at link time. A member who joins the List later, or a read that failed at link
 *    time, left the map without them. The sweep rebuilds it. A failed read keeps the old map and reports it.
 */
import { ClickUpHttpError } from './client.ts';
import { buildClickUpMemberMap, type ClickUpMemberForMap, type ClickUpMemberMap, type PmoProfileForMemberMap } from './memberMap.ts';

export interface MissingTaskDeps {
  /** The next `limit` live PMO tasks of one List's project after `afterPmoId`, by PMO id. `linked` holds the ones that mirror a ClickUp
   *  task. `lastScanned` is the last id read, linked or not, and null when the page was not full: the round is complete. */
  candidates: (afterPmoId: string | null, limit: number) => Promise<{ linked: Array<{ pmoId: string; externalId: string }>; lastScanned: string | null }>;
  /** `GET /task/{id}`: the task, or null on a 404. Throws on any other failure. */
  getTask: (externalId: string) => Promise<unknown | null>;
  archive: (pmoId: string) => Promise<void>;
}

export interface MissingTaskResult {
  checked: number;
  archived: number;
  /** Tasks that could not be read this tick (not 404): left alone, tried again on a later round. */
  unreadable: number;
  /** Where the next tick resumes; null = the round is complete, start again from the first mirror. */
  nextCursor: string | null;
}

export const MISSING_TASK_BATCH = 10;

export async function checkMissingTasks(deps: MissingTaskDeps, cursor: string | null, limit = MISSING_TASK_BATCH): Promise<MissingTaskResult> {
  const { linked, lastScanned } = await deps.candidates(cursor, limit);
  let archived = 0;
  let unreadable = 0;
  for (const c of linked) {
    let task: unknown | null;
    try {
      task = await deps.getTask(c.externalId);
    } catch (err) {
      if (err instanceof ClickUpHttpError && err.status === 404) task = null;
      else { unreadable += 1; continue; }
    }
    if (task === null) { await deps.archive(c.pmoId); archived += 1; }
  }
  return { checked: linked.length, archived, unreadable, nextCursor: lastScanned };
}

export interface MemberRefreshDeps {
  getMembers: () => Promise<ClickUpMemberForMap[]>;
  getProfiles: () => Promise<PmoProfileForMemberMap[]>;
}

export interface MemberRefreshResult {
  map: ClickUpMemberMap;
  changed: boolean;
  /** Set when the read failed or looked wrong: the old map is kept and the caller reports this. */
  error?: string;
}

const sameMap = (a: ClickUpMemberMap, b: ClickUpMemberMap): boolean => JSON.stringify([a.pmoToClickUp, a.clickUpToPmo]) === JSON.stringify([b.pmoToClickUp, b.clickUpToPmo]);

export async function refreshMemberMap(deps: MemberRefreshDeps, current: ClickUpMemberMap): Promise<MemberRefreshResult> {
  let members: ClickUpMemberForMap[];
  let profiles: PmoProfileForMemberMap[];
  try {
    [members, profiles] = await Promise.all([deps.getMembers(), deps.getProfiles()]);
  } catch (err) {
    return { map: current, changed: false, error: err instanceof Error ? err.message : 'member read failed' };
  }
  const withEmail = members.filter((m) => typeof m.email === 'string' && m.email.length > 0);
  if (withEmail.length === 0 && Object.keys(current.clickUpToPmo).length > 0) {
    return { map: current, changed: false, error: 'ClickUp returned no members with an email; the old map is kept' };
  }
  const next = buildClickUpMemberMap(profiles, withEmail);
  return { map: next, changed: !sameMap(current, next) };
}
