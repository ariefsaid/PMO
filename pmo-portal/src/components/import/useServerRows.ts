import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RowCase, RowOutcome, ServerRow, ServerRows } from '@/src/lib/import';
import { classifyMutationError, trackBatchSaveFailed } from '@/src/lib/classifyMutationError';
import type { AnalyticsModule } from '@/src/lib/classifyMutationError';

/** The order of the preview, and of its counts: what needs attention first. */
export const ROW_CASES: readonly RowCase[] = ['refused', 'changed', 'new', 'unchanged'];

export interface ServerRowsState {
  /** `waiting`: the file's number reading is not chosen yet, so nothing was sent. */
  status: 'waiting' | 'checking' | 'ready' | 'failed';
  /** Every row of the file in preview order; empty until the check is `ready`. After a save, what really happened. */
  rows: RowOutcome[];
  counts: Record<RowCase, number>;
  /** Rows the confirm sends: new and changed. */
  toSave: number;
  /** Of those, the rows the server has answered, and the ones it saved. */
  answered: number;
  saved: number;
  /** A save call was sent, so records may have changed even when its answer was lost. */
  sent: boolean;
  /** Why the save stopped. `reason` is for the person who reads the screen only. */
  interruption: { connectionLost: boolean; reason: string } | null;
  retryCheck: () => void;
}

/** Divide the rows into calls of at most `batchSize`; a group is never split, and a larger group gets a call of its own. */
function planCalls(rows: ServerRow[], { batchSize, groupOf, orderOf }: ServerRows): ServerRow[][] {
  const groups = new Map<string, ServerRow[]>();
  for (const row of rows) {
    const key = groupOf(row.cells);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  const calls: ServerRow[][] = [];
  let call: ServerRow[] = [];
  for (const group of groups.values()) {
    if (orderOf) {
      group.sort((a, b) => {
        const [x, y] = [orderOf(a.cells), orderOf(b.cells)];
        return x < y ? -1 : x > y ? 1 : a.index - b.index;
      });
    }
    if (call.length > 0 && call.length + group.length > batchSize) {
      calls.push(call);
      call = [];
    }
    call = [...call, ...group];
  }
  if (call.length > 0) calls.push(call);
  return calls;
}

/** One call. An answer that leaves out a row, or names no known case, is a failed call: nothing may be promised about that row. */
async function ask(send: ServerRows['check'], rows: ServerRow[]): Promise<RowOutcome[]> {
  const answers = new Map((await send(rows)).map((o) => [o.index, o]));
  return rows.map((row) => {
    const answer = answers.get(row.index);
    if (!answer || !ROW_CASES.includes(answer.case)) throw new Error('The server did not answer every row.');
    return answer;
  });
}

const isToSave = (o: RowOutcome | undefined) => o?.case === 'new' || o?.case === 'changed';
const NO_OUTCOMES: ReadonlyMap<number, RowOutcome> = new Map();

interface Check { key: string; status: 'checking' | 'ready' | 'failed'; outcomes: ReadonlyMap<number, RowOutcome> }
/** One confirmed save: its calls, the position it reached, and the answers so far. */
interface SaveRun { calls: ServerRow[][]; next: number; total: number; answers: Map<number, RowOutcome>; refused: number }
interface SaveState { total: number; answers: ReadonlyMap<number, RowOutcome>; interruption: ServerRowsState['interruption'] }

interface Options {
  serverRows: ServerRows | undefined;
  /** The preview is open. */
  active: boolean;
  /** The number reading is not chosen. */
  waiting: boolean;
  /** Rows the browser check accepts. */
  accepted: ServerRow[];
  /** Rows it refuses, each with its reason; never sent. */
  refused: RowOutcome[];
  module: AnalyticsModule;
}

/** The check and the save of an import whose rows the server decides (`ImportDescriptor.serverRows`). */
export function useServerRows({ serverRows, active, waiting, accepted, refused, module }: Options) {
  // The rows by content: a descriptor rebuilt by its parent with the same rows does not check again.
  const key = useMemo(() => (serverRows ? JSON.stringify(accepted) : ''), [serverRows, accepted]);
  const latest = useRef({ serverRows, accepted });
  latest.current = { serverRows, accepted };
  const [attempt, setAttempt] = useState(0);
  const [check, setCheck] = useState<Check | null>(null);
  const [saving, setSaving] = useState<SaveState | null>(null);
  const calls = useRef<ServerRow[][]>([]);
  const run = useRef<SaveRun | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const enabled = serverRows !== undefined && active && !waiting;
  useEffect(() => {
    const server = latest.current.serverRows;
    if (!enabled || !server) return undefined;
    let current = true;
    calls.current = planCalls(latest.current.accepted, server);
    run.current = null;
    setSaving(null);
    setCheck({ key, status: 'checking', outcomes: NO_OUTCOMES });
    void (async () => {
      const outcomes = new Map<number, RowOutcome>();
      for (const rows of calls.current) {
        try {
          for (const answer of await ask(server.check, rows)) outcomes.set(answer.index, answer);
        } catch (err) {
          if (!current) return;
          const { classification } = classifyMutationError(err, undefined, { suppressCapture: true });
          trackBatchSaveFailed(module, { [classification]: rows.length });
          setCheck({ key, status: 'failed', outcomes: NO_OUTCOMES });
          return;
        }
        if (!current) return;
      }
      setCheck({ key, status: 'ready', outcomes });
    })();
    return () => { current = false; };
  }, [enabled, key, attempt, module]);

  const status: ServerRowsState['status'] = waiting ? 'waiting' : check?.key === key ? check.status : 'checking';
  const ready = status === 'ready' ? check : null;
  const answers = saving?.answers ?? NO_OUTCOMES;

  const rows = useMemo(() => {
    if (!ready) return [];
    const all = [...refused, ...[...ready.outcomes.values()].map((o) => answers.get(o.index) ?? o)];
    return all.sort((a, b) => ROW_CASES.indexOf(a.case) - ROW_CASES.indexOf(b.case) || a.index - b.index);
  }, [ready, refused, answers]);
  const counts = useMemo(() => {
    const tally: Record<RowCase, number> = { refused: 0, changed: 0, new: 0, unchanged: 0 };
    for (const row of rows) tally[row.case] += 1;
    return tally;
  }, [rows]);

  /** Send the calls that are left. Resolves to true when every call was answered. */
  const save = useCallback(async (): Promise<boolean> => {
    const server = latest.current.serverRows;
    if (!server || !ready) return false;
    // A run that is already here stopped at a call whose answer never came: that call is sent again.
    let again = run.current !== null;
    if (!run.current) {
      const planned = calls.current.map((rows) => rows.filter((r) => isToSave(ready.outcomes.get(r.index)))).filter((rows) => rows.length > 0);
      if (planned.length === 0 && server.finishWithoutChanges) planned.push([]);
      run.current = { calls: planned, next: 0, total: planned.flat().length, answers: new Map(), refused: 0 };
    }
    const r = run.current;
    const publish = (interruption: ServerRowsState['interruption'] = null) => {
      if (mounted.current) setSaving({ total: r.total, answers: new Map(r.answers), interruption });
    };
    publish();
    while (r.next < r.calls.length) {
      const rows = r.calls[r.next];
      try {
        for (const answer of await ask(server.save, rows)) {
          // "Unchanged" from a call sent twice: the first try saved the row, so it keeps the case it was sent with.
          const savedBefore = again && answer.case === 'unchanged';
          r.answers.set(answer.index, savedBefore ? ready.outcomes.get(answer.index)! : answer);
          if (answer.case === 'refused') r.refused += 1;
        }
      } catch (err) {
        const { headline, detail, classification } = classifyMutationError(err, undefined, { suppressCapture: true });
        trackBatchSaveFailed(module, { [classification]: rows.length });
        const connectionLost = classification === 'timeout';
        publish({
          connectionLost,
          reason: connectionLost ? '' : [classification === 'unclassified' ? '' : headline, detail && detail !== headline ? detail : ''].filter(Boolean).join(' '),
        });
        return false;
      }
      again = false;
      r.next += 1;
      publish();
    }
    // The server gives a refused row a sentence, not a class: only the count leaves the browser.
    trackBatchSaveFailed(module, { unclassified: r.refused });
    return true;
  }, [ready, module]);

  const reset = useCallback(() => {
    run.current = null;
    setCheck(null);
    setSaving(null);
  }, []);
  const retryCheck = useCallback(() => setAttempt((n) => n + 1), []);

  const state: ServerRowsState | null = serverRows ? {
    status,
    rows,
    counts,
    toSave: saving?.total ?? counts.new + counts.changed,
    answered: answers.size,
    saved: [...answers.values()].filter((o) => o.case !== 'refused').length,
    sent: saving !== null,
    interruption: saving?.interruption ?? null,
    retryCheck,
  } : null;
  return { state, save, reset };
}
