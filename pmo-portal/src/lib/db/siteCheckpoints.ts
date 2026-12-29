import { supabase } from '@/src/lib/supabase/client';
import { BY_IDS_CHUNK } from './limits';
import { nullableArg } from './nullableArg';
import { toAppError } from '@/src/lib/appError';
import { signAttachmentUrl, uploadThenRecord } from '@/src/lib/attachments';
import { isRec as isObj, wireValidator } from '@/src/lib/wireDoc';

/**
 * Timed checkpoints DAL (#2594, migrations 1385..1388). Reads are RPCs or RLS selects; every write is a server RPC
 * (`set_site_checkpoint_list`, `record_site_checkpoint`). The recorded time and person are stamped by the server and are
 * never sent. org_id is never sent. A jsonb read is validated field by field rather than defaulted.
 */
export interface CheckpointTemplateItem {
  /** A saved checkpoint's id, set by the read: the ids of the list a form opened are the version the database compares (#3797). Never sent. */
  id?: string;
  name: string;
  marks_work_start: boolean;
  due_time: string; // HH:MM
  grace_minutes: number;
  photo_required: boolean;
}
export type CheckpointState = 'on_time' | 'late' | 'pending';
export interface DayCheckpoint {
  id: string; crew_id: string; crew_name: string; field_controller_id: string | null; position: number; name: string; marks_work_start: boolean;
  due_at: string; grace_minutes: number; photo_required: boolean; recorded_at: string | null; recorded_by: string | null;
  recorded_by_name: string | null; note: string | null; photo_path: string | null; state: CheckpointState;
}
export type PunctualityStatus = 'on_time' | 'late' | 'not_started';
export interface PunctualityDay {
  work_date: string; work_order_id: string; due_at: string; recorded_at: string | null; status: PunctualityStatus; minutes_late: number | null;
}
export interface CrewPunctuality { crew_id: string; crew_name: string; days: number; on_time: number; share_on_time: number; day_rows: PunctualityDay[] }
export interface PunctualityResult { from: string; to: string; truncated: boolean; crews: CrewPunctuality[] }
export interface LostTimeRow { reason_id: string; label: string; archived: boolean; minutes: number }
export interface LostTimeResult { from: string; to: string; total_minutes: number; report_count: number; rows: LostTimeRow[] }
/** What a missed day's link says: the order's number and title. Absent when the reader may not open that order. */
export interface PunctualityWorkOrder { id: string; number: string | null; title: string | null }
export interface PunctualityFilter { from: string; to: string; projectId?: string | null; workOrderId?: string | null }

export const SITE_CHECKPOINT_PHOTOS_BUCKET = 'site-checkpoint-photos';

const fail = (error: { message: string; code?: string }): never => { throw toAppError(error); };
const v = wireValidator('Unexpected site checkpoints response', 'site-checkpoints-malformed');
const { fail: malformed, text: str, strOrNull, num, bool } = v;

/** "07:00:00" from the server becomes "07:00" for a time input. */
const hhmm = (v: unknown): string => str(v, 'checkpoint time').slice(0, 5);

export async function getCheckpointList(): Promise<CheckpointTemplateItem[]> {
  const { data, error } = await supabase.from('site_checkpoint_templates')
    .select('id, position, name, marks_work_start, due_time, grace_minutes, photo_required').order('position', { ascending: true }).limit(12); // bounded: position is 1 to 12 and unique per organisation (migration 1385)
  if (error) fail(error);
  if (!Array.isArray(data)) return malformed('checkpoint list');
  return data.map((r: unknown) => {
    if (!isObj(r)) return malformed('checkpoint');
    return {
      ...(r.id ? { id: str(r.id, 'checkpoint id') } : {}),
      name: str(r.name, 'checkpoint name'), marks_work_start: bool(r.marks_work_start, 'checkpoint flag'), due_time: hhmm(r.due_time),
      grace_minutes: num(r.grace_minutes, 'checkpoint grace'), photo_required: bool(r.photo_required, 'checkpoint photo flag'),
    };
  });
}

/**
 * Replaces the whole list (Admin only, server-checked). An empty list switches the feature off. `openedItemIds` = the checkpoint ids as the
 * form started from them: the database refuses an older copy (SAV_CHANGED, #3797).
 */
export async function setCheckpointList(items: CheckpointTemplateItem[], openedItemIds?: readonly string[]): Promise<number> {
  const { data, error } = await supabase.rpc('set_site_checkpoint_list', {
    p_items: items.map((i) => ({
      name: i.name, marks_work_start: i.marks_work_start, due_time: i.due_time, grace_minutes: i.grace_minutes, photo_required: i.photo_required,
    })),
    ...(openedItemIds ? { p_expected_item_ids: [...openedItemIds] } : {}),
  });
  if (error) fail(error);
  return num(data, 'saved count');
}

export async function listDayCheckpoints(workOrderId: string, date: string): Promise<DayCheckpoint[]> {
  const { data, error } = await supabase.rpc('site_checkpoints_for_day', { p_work_order: workOrderId, p_date: date });
  if (error) fail(error);
  if (!Array.isArray(data)) return malformed('checkpoints');
  return data.map((r: unknown) => {
    if (!isObj(r)) return malformed('checkpoint');
    const state = r.state;
    if (state !== 'on_time' && state !== 'late' && state !== 'pending') return malformed('checkpoint state');
    return {
      id: str(r.id, 'id'), crew_id: str(r.crew_id, 'crew'), crew_name: str(r.crew_name, 'crew name'), field_controller_id: strOrNull(r.field_controller_id ?? null, 'controller'), position: num(r.position, 'position'),
      name: str(r.name, 'name'), marks_work_start: bool(r.marks_work_start, 'flag'), due_at: str(r.due_at, 'due'),
      grace_minutes: num(r.grace_minutes, 'grace'), photo_required: bool(r.photo_required, 'photo flag'),
      recorded_at: strOrNull(r.recorded_at ?? null, 'recorded time'), recorded_by: strOrNull(r.recorded_by ?? null, 'recorder'),
      recorded_by_name: strOrNull(r.recorded_by_name ?? null, 'recorder name'), note: strOrNull(r.note ?? null, 'note'),
      photo_path: strOrNull(r.photo_path ?? null, 'photo'), state,
    };
  });
}

export function buildCheckpointPhotoPath(c: { org_id: string; work_order_id: string; crew_id: string; work_date: string; id: string }, file: File): string {
  const ext = (file.name.includes('.') ? file.name.split('.').pop() ?? '' : '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)
    || (file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg');
  return `${c.org_id}/${c.work_order_id}/${c.crew_id}/${c.work_date}/${c.id}.${ext}`;
}

export interface RecordInput {
  checkpoint: { id: string; org_id: string; work_order_id: string; crew_id: string; work_date: string };
  file: File | null;
  note: string | null;
}

/** Upload (when there is a photo), then record: the server verifies the object and stamps time and person. A failed record removes the orphan. */
export async function recordCheckpoint(input: RecordInput): Promise<void> {
  const record = async (path: string | null): Promise<void> => {
    // Both optional parameters DEFAULT to null, so null is the same request as omitting them.
    const { error } = await supabase.rpc('record_site_checkpoint', {
      p_checkpoint: input.checkpoint.id, p_photo_path: nullableArg(path), p_note: nullableArg(input.note),
    });
    if (error) fail(error);
  };
  if (!input.file) return record(null);
  const path = buildCheckpointPhotoPath(input.checkpoint, input.file);
  await uploadThenRecord({ bucket: SITE_CHECKPOINT_PHOTOS_BUCKET, path, file: input.file, record: () => record(path) });
}

export async function checkpointPhotoUrl(path: string): Promise<string> {
  return signAttachmentUrl(SITE_CHECKPOINT_PHOTOS_BUCKET, path);
}

export async function getCrewPunctuality(filter: PunctualityFilter): Promise<PunctualityResult> {
  const { data, error } = await supabase.rpc('crew_start_punctuality', {
    p_from: filter.from, p_to: filter.to, p_project: nullableArg(filter.projectId ?? null), p_work_order: nullableArg(filter.workOrderId ?? null),
  });
  if (error) fail(error);
  if (!isObj(data) || !Array.isArray(data.crews)) return malformed('crews view');
  return {
    from: str(data.from, 'from'), to: str(data.to, 'to'), truncated: bool(data.truncated, 'truncated'),
    crews: data.crews.map((c: unknown) => {
      if (!isObj(c) || !Array.isArray(c.day_rows)) return malformed('crew');
      return {
        crew_id: str(c.crew_id, 'crew'), crew_name: str(c.crew_name, 'crew name'), days: num(c.days, 'days'), on_time: num(c.on_time, 'on time'),
        share_on_time: num(c.share_on_time, 'share'),
        day_rows: c.day_rows.map((d: unknown) => {
          if (!isObj(d)) return malformed('day');
          const status = d.status;
          if (status !== 'on_time' && status !== 'late' && status !== 'not_started') return malformed('day status');
          return {
            work_date: str(d.work_date, 'date'), work_order_id: str(d.work_order_id, 'work order'), due_at: str(d.due_at, 'due'),
            recorded_at: strOrNull(d.recorded_at ?? null, 'recorded'), status,
            minutes_late: d.minutes_late === null || d.minutes_late === undefined ? null : num(d.minutes_late, 'minutes late'),
          };
        }),
      };
    }),
  };
}

/** The number and title of the work orders behind the missed days on screen (the rollup carries only their ids). */
export async function listPunctualityWorkOrders(workOrderIds: string[]): Promise<PunctualityWorkOrder[]> {
  const ids = [...new Set(workOrderIds)];
  const chunks = Array.from({ length: Math.ceil(ids.length / BY_IDS_CHUNK) }, (_, i) => ids.slice(i * BY_IDS_CHUNK, (i + 1) * BY_IDS_CHUNK));
  const pages = await Promise.all(chunks.map(async (chunk) => {
    const { data, error } = await supabase.from('work_orders').select('id, wo_number, title').in('id', chunk).limit(chunk.length); // bounded: one work order per id
    if (error) fail(error);
    if (!Array.isArray(data)) return malformed('work orders');
    return data.map((r) => ({ id: str(r.id, 'work order'), number: strOrNull(r.wo_number ?? null, 'work order number'), title: strOrNull(r.title ?? null, 'work order title') }));
  }));
  return pages.flat();
}

export async function getLostTimeByCause(filter: PunctualityFilter): Promise<LostTimeResult> {
  const { data, error } = await supabase.rpc('site_lost_time_by_cause', {
    p_from: filter.from, p_to: filter.to, p_project: nullableArg(filter.projectId ?? null), p_work_order: nullableArg(filter.workOrderId ?? null),
  });
  if (error) fail(error);
  if (!isObj(data) || !Array.isArray(data.rows)) return malformed('lost time');
  return {
    from: str(data.from, 'from'), to: str(data.to, 'to'), total_minutes: num(data.total_minutes, 'total'), report_count: num(data.report_count, 'reports'),
    rows: data.rows.map((r: unknown) => {
      if (!isObj(r)) return malformed('cause');
      return { reason_id: str(r.reason_id, 'cause'), label: str(r.label, 'label'), archived: bool(r.archived, 'archived'), minutes: num(r.minutes, 'minutes') };
    }),
  };
}

/** The columns the record call needs from a checkpoint row (the day list omits org and work date, which the caller knows). */
export async function getCheckpointRecordRefs(id: string): Promise<{ id: string; org_id: string; work_order_id: string; crew_id: string; work_date: string }> {
  const { data, error } = await supabase.from('site_checkpoints').select('id, org_id, work_order_id, crew_id, work_date').eq('id', id).maybeSingle();
  if (error) fail(error);
  if (!isObj(data)) return malformed('checkpoint');
  return { id: str(data.id, 'id'), org_id: str(data.org_id, 'org'), work_order_id: str(data.work_order_id, 'work order'), crew_id: str(data.crew_id, 'crew'), work_date: str(data.work_date, 'date') };
}
