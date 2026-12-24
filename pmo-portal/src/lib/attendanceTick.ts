import type { AttendanceRowInput, AttendanceStatus } from '@/src/lib/db/attendance';
import { parseHourCell } from '@/src/lib/timesheet-edit';
import { unitCostFieldText } from '@/src/lib/stockFormat';
import { attendanceHoursNotSet } from '@/src/lib/attendanceHours';

/**
 * The roster tick screen's model (#2528, FR-CRW-009/010): one crew-wide default hours value, a per-person status
 * and an optional per-person override. Pure, so the rules are unit-proven (AC-CRW-005/006); the database re-checks
 * every one of them on save.
 */

/** 'unmarked' = nobody has recorded this person yet: read "Not yet present", never sent on save (OD-R1125-1). */
export type TickStatus = AttendanceStatus | 'unmarked';

export interface TickPerson {
  status: TickStatus;
  /** Override hours as typed; blank = the crew default. */
  hours: string;
  overtime: string;
  reason: string;
  /** Clocked in on the phone and the hours are not set yet (#3237). The row starts present with a blank hours field, so the crew default applies. */
  hoursNotSet?: boolean;
}

export interface TickState {
  defaultHours: string;
  order: string[];
  offRotation: Record<string, boolean>;
  people: Record<string, TickPerson>;
  /** People added from another crew for the day (#crew-followed): saved as following this crew. */
  followers: string[];
}

export type TickError = 'hoursRequired' | 'hoursRange' | 'overtimeRange' | 'reasonRequired';

export interface TickMember {
  worker_id: string;
  off_rotation: boolean;
  /** Told the crew leader they are not coming in: the day starts as absent, not present. */
  reported_absent?: boolean;
}

export interface TickExisting {
  worker_id: string;
  status: AttendanceStatus;
  hours: number | null;
  overtime_hours: number | null;
  reason: string | null;
  source?: string | null;
  tick_hours?: number | null;
  phone_hours?: number | null;
}

const asText = (n: number | null | undefined) => (n === null || n === undefined ? '' : unitCostFieldText(String(Number(n))));

/** Start from the crew's members for the day, pre-filled from any records already held. */
export function initialTickState(members: TickMember[], existing: TickExisting[]): TickState {
  const held = new Map(existing.map((e) => [e.worker_id, e]));
  const people: Record<string, TickPerson> = {};
  const offRotation: Record<string, boolean> = {};
  for (const m of members) {
    offRotation[m.worker_id] = m.off_rotation;
    const e = held.get(m.worker_id);
    people[m.worker_id] = e && attendanceHoursNotSet(e) && e.status === 'present'
      ? { status: 'present', hours: '', overtime: asText(e.overtime_hours), reason: e.reason ?? '', hoursNotSet: true }
      : e
      ? { status: e.status, hours: asText(e.hours), overtime: asText(e.overtime_hours), reason: e.reason ?? '' }
      : { status: m.off_rotation ? 'off_rotation' : m.reported_absent ? 'absent' : 'unmarked', hours: '', overtime: '', reason: '' };
  }
  return { defaultHours: '8', order: members.map((m) => m.worker_id), offRotation, people, followers: [] };
}

/** Whether any person on the form is clocked in with hours still to enter: the form then has something to save. */
export const anyHoursNotSet = (state: TickState): boolean => Object.values(state.people).some((p) => p.hoursNotSet);

/** Add a person from another crew to today's tick. A person already listed leaves the state as it was. */
export function addFollower(state: TickState, workerId: string): TickState {
  if (state.people[workerId]) return state;
  return {
    ...state,
    order: [...state.order, workerId],
    offRotation: { ...state.offRotation, [workerId]: false },
    people: { ...state.people, [workerId]: { status: 'unmarked', hours: '', overtime: '', reason: '' } },
    followers: [...state.followers, workerId],
  };
}

export function parseHours(text: string): number | null | 'bad' {
  if (text.trim() === '') return null;
  // One hours rule for every hours field (and the timesheet cells): 0 to 24, so "," or "." is only ever a decimal mark.
  const { value, valid } = parseHourCell(text);
  return valid ? value : 'bad';
}

/** A typed hours value shown again in the viewer's own decimal mark ("7.5" becomes "7,5" in Indonesian). Unreadable text stays as typed. */
export function hoursFieldText(text: string): string {
  const read = parseHours(text);
  return read === null || read === 'bad' ? text : unitCostFieldText(String(read));
}

/** The rows to send, or per-person errors. Any error means nothing is sent. */
export function buildTickRows(state: TickState, followedCrewId?: string): { rows: AttendanceRowInput[]; errors: Record<string, TickError> } {
  const errors: Record<string, TickError> = {};
  const rows: AttendanceRowInput[] = [];
  const crewDefault = parseHours(state.defaultHours);
  for (const id of state.order) {
    const p = state.people[id];
    if (!p || p.status === 'unmarked') continue;   // saving records only what the recorder marked
    const reason = p.reason.trim() || null;
    if (p.status !== 'present') {
      rows.push({ worker_id: id, status: p.status, hours: null, overtime_hours: null, reason,
        ...(followedCrewId && state.followers.includes(id) ? { followed_crew_id: followedCrewId } : {}) });
      continue;
    }
    const own = parseHours(p.hours);
    const overtime = parseHours(p.overtime);
    if (own === 'bad') { errors[id] = 'hoursRange'; continue; }
    const hours = own ?? (crewDefault === 'bad' ? null : crewDefault);
    if (hours === null) { errors[id] = crewDefault === 'bad' ? 'hoursRange' : 'hoursRequired'; continue; }
    if (overtime === 'bad') { errors[id] = 'overtimeRange'; continue; }
    if (state.offRotation[id] && !reason) { errors[id] = 'reasonRequired'; continue; }
    rows.push({ worker_id: id, status: 'present', hours, overtime_hours: overtime, reason,
      ...(followedCrewId && state.followers.includes(id) ? { followed_crew_id: followedCrewId } : {}) });
  }
  return Object.keys(errors).length > 0 ? { rows: [], errors } : { rows, errors };
}

/** The Monday of an ISO date (YYYY-MM-DD), computed in UTC so the result never depends on the browser's zone. */
export function isoWeekStart(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}
