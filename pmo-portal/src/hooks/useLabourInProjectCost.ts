import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { invalidateAfterOrgCostSetting } from '@/src/lib/invalidateOrgSettings';
import { parseDayInput } from '@/src/lib/parseDayInput';
import type { LabourCountChange, LabourCountDoubleCheck, LabourCountEffect, LabourCountState } from '@/src/lib/db/labourInProjectCost';
import { labourInProjectCostRepository as repo } from '@/src/lib/repositories/labourInProjectCost';

/** What the effect page shows: a start or a new date, or a stop. It is in the address, so a reload and Back keep it. */
export interface CountLabourView { kind: 'change' | 'stop'; from: string; moneyOff: boolean }

const PAGE = '/administration/labour-cost';

/** The effect page named by the address, or null when the address shows the settings. */
export function readCountLabourView(params: URLSearchParams): CountLabourView | null {
  const kind = params.get('count');
  if (kind !== 'change' && kind !== 'stop') return null;
  const from = params.get('count-from') ?? '';
  return { kind, from: parseDayInput(from) === from ? from : '', moneyOff: kind === 'stop' && params.get('count-money') === 'off' };
}

/** The address of the effect page, or of the settings (null). Parameters of other parts of the page stay. */
export function countLabourAddress(view: (Pick<CountLabourView, 'kind'> & Partial<CountLabourView>) | null, current = new URLSearchParams()): string {
  const params = new URLSearchParams([...current].filter(([key]) => !key.startsWith('count')));
  if (view) params.set('count', view.kind);
  if (view?.from) params.set('count-from', view.from);
  if (view?.moneyOff) params.set('count-money', 'off');
  return params.size ? `${PAGE}?${params}` : PAGE;
}

/** Where to go when somebody turns cost in money off while labour counts: the effect page comes first. */
export const countLabourMoneyOffAddress = (current?: URLSearchParams): string => countLabourAddress({ kind: 'stop', moneyOff: true }, current);

// Under the labour-cost root, so a new rate or the money switch refreshes these reads too.
const STATE_KEY = ['labour-cost', 'count-state'] as const;
const isStateKey = (key: readonly unknown[]) => key[0] === STATE_KEY[0] && key[2] === STATE_KEY[1];

/** Counting became impossible since the state was read (an accounting system, or cost in money off): show that state. */
const refreshStateWhenBlocked = (qc: QueryClient, error: unknown) => {
  if (error instanceof Object && 'message' in error && String(error.message).startsWith('LCM_COUNT_BLOCKED')) {
    void qc.invalidateQueries({ predicate: (q) => isStateKey(q.queryKey) });
  }
};

export function useLabourCountState(enabled = true) {
  return useOrgQuery<LabourCountState>(STATE_KEY, repo.state, { enabled });
}

/** The effect and the records to check, read together so that the page never shows one without the other. */
export type LabourCountReview = LabourCountEffect & { records: LabourCountDoubleCheck | null };
export function useLabourCountReview(change: LabourCountChange, enabled: boolean) {
  const qc = useQueryClient();
  return useOrgQuery<LabourCountReview>(['labour-cost', 'count-review', change.mode, change.from, change.moneyOff], async () => {
    try {
      const [effect, records] = await Promise.all([repo.effect(change), change.mode === 'off' ? null : repo.doubleCheck(change.from)]);
      return { ...effect, records };
    } catch (error) {
      refreshStateWhenBlocked(qc, error);
      throw error;
    }
  }, { enabled });
}

export type LabourCountSave = LabourCountChange & { fingerprint: string; /** The last try got no reply, so it may have been saved. */ afterLostReply?: boolean };
const isReached = ({ state, from }: LabourCountState, change: LabourCountChange) =>
  change.mode === 'off' ? state !== 'counted' : state === 'counted' && from === change.from;

export function useApplyLabourCount() {
  const qc = useQueryClient();
  return useMutation({
    // Without a connection the save fails at once with its own message. It does not wait to be sent later.
    networkMode: 'always',
    mutationFn: async ({ afterLostReply, ...change }: LabourCountSave) => {
      if (afterLostReply && isReached(await repo.state(), change)) return;
      await repo.apply(change);
    },
    onSuccess: () => {
      // Every project figure can change. The save waits only for the setting, which the next screen shows.
      void invalidateAfterOrgCostSetting(qc);
      return qc.refetchQueries({ predicate: (q) => isStateKey(q.queryKey), type: 'active' }, { cancelRefetch: false });
    },
    onError: (error) => refreshStateWhenBlocked(qc, error),
  });
}
