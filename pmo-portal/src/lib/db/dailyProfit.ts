import { toAppError } from '@/src/lib/appError';
import { supabase } from '@/src/lib/supabase/client';
import {
  parseDailyProfitDay, parseDailyProfitFile, parseDailyProfitPage, parseDailyProfitProjects, parseLeftOut,
} from '@/src/lib/dailyProfit/parse';
import type {
  DailyProfitDay, DailyProfitFile, DailyProfitFilter, DailyProfitListFilter, DailyProfitPage, DailyProfitProjects, LeftOutList,
} from '@/src/lib/dailyProfit/contract';

/**
 * Daily profit reads (migration 3271). Each function returns ONE jsonb value, so the API's 1,000-row cut cannot truncate a
 * period. org_id is never sent. The server decides who reads a project and who sees pay; this module asks and checks the answer.
 */
type Answer = { data: unknown; error: unknown };

async function read<T>(call: PromiseLike<Answer>, parse: (data: unknown) => T): Promise<T> {
  const { data, error } = await call;
  if (error) throw toAppError(error);
  return parse(data);
}

const period = ({ projectId, from, to }: DailyProfitFilter) => ({ project_id: projectId, from, to });

export const dailyProfitPage = (filter: DailyProfitFilter): Promise<DailyProfitPage> =>
  read(supabase.rpc('daily_profit_page', { p: period(filter) }), parseDailyProfitPage);

export const dailyProfitProjects = ({ from, to, projectIds }: DailyProfitListFilter): Promise<DailyProfitProjects> =>
  read(supabase.rpc('daily_profit_projects', { p: { from, to, ...(projectIds ? { project_ids: projectIds } : {}) } }), parseDailyProfitProjects);

/** The list with the days of each project, in one answer. Only the export asks for it. */
export const dailyProfitFile = (from: string, to: string): Promise<DailyProfitFile> =>
  read(supabase.rpc('daily_profit_projects', { p: { from, to, days: true } }), parseDailyProfitFile);

export const dailyProfitDay = (projectId: string, date: string): Promise<DailyProfitDay> =>
  read(supabase.rpc('daily_profit_day', { p: { project_id: projectId, date } }), parseDailyProfitDay);

export const dailyProfitLeftOut = (from: string, to: string): Promise<LeftOutList> =>
  read(supabase.rpc('daily_profit_left_out', { p: { from, to } }), parseLeftOut);
