import { toAppError } from '@/src/lib/appError';
import { readOrgColumnsStrict } from './orgSettingsBatch';

/**
 * The organisation's leave switch and approver role (#2708). It sits in its own module so the rail's on/off read does not load
 * the leave request code in `./leave` (#3534). `./leave` re-exports both names.
 */
export interface LeaveSettings { enabled: boolean; approver_role: string | null }

export async function getLeaveSettings(): Promise<LeaveSettings> {
  const { data, error } = await readOrgColumnsStrict<{ leave_requests_enabled: boolean | null; leave_approver_role: string | null }>(['leave_requests_enabled', 'leave_approver_role']);
  if (error) throw toAppError(error);
  return { enabled: data?.leave_requests_enabled === true, approver_role: data?.leave_approver_role ?? null };
}
