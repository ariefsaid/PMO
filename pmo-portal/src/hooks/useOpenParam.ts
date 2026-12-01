import { useCallback } from 'react';
import { useSearchParams } from 'react-router';

/** The one query parameter that names the record a side panel is showing. */
export const OPEN_PARAM = 'open';

/**
 * A side panel's record, held in the address (map #3277 rule 8: a record is addressable; the
 * panel is only a quick look at the same record). `?open=<id>` survives a reload, a shared link
 * and the browser's Back — which closes the panel instead of leaving the list.
 *
 * Every other query parameter is left untouched, so the list's own filters stay where they are.
 * Write with `replace: true` when the change is a side effect of a record action (a draft that
 * saves and reopens itself) and the panel close should not walk back through it.
 */
export function useOpenParam(): readonly [string | null, (id: string | null, options?: { replace?: boolean }) => void] {
  const [params, setParams] = useSearchParams();
  const openId = params.get(OPEN_PARAM);

  const setOpenId = useCallback(
    (id: string | null, options?: { replace?: boolean }) => {
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (id) next.set(OPEN_PARAM, id);
        else next.delete(OPEN_PARAM);
        return next;
      }, { replace: options?.replace ?? false });
    },
    [setParams],
  );

  return [openId, setOpenId] as const;
}
