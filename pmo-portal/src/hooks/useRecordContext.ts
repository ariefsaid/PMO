import { useCallback, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { afterPaintIdle } from '@/src/lib/afterPaintIdle';
import { preloadRecordPage, recordTransitionOptions } from '@/src/lib/recordTransition';

type RecordContextState = {
  recordContext?: {
    listPath: string;
  };
};

/** Keeps a record addressable while remembering the exact filtered list that opened it. */
export function useRecordContext(basePath: string, recordId?: string) {
  const location = useLocation();
  const navigate = useNavigate();

  const openRecord = useCallback((id: string) => {
    const listPath = `${location.pathname}${location.search}${location.hash}`;
    const target = `${basePath}/${encodeURIComponent(id)}${location.search}`;
    navigate(target, {
      state: { recordContext: { listPath } } satisfies RecordContextState,
      ...recordTransitionOptions(location.pathname, target),
    });
  }, [basePath, location.hash, location.pathname, location.search, navigate]);

  const closeRecord = useCallback(() => {
    const listPath = (location.state as RecordContextState | null)?.recordContext?.listPath;
    if (listPath?.startsWith('/') && !listPath.startsWith('//')) {
      navigate(listPath, { replace: true, ...recordTransitionOptions(location.pathname, listPath) });
      return;
    }
    navigate(`${basePath}${location.search}`, { replace: true });
  }, [basePath, location.pathname, location.search, location.state, navigate]);

  useEffect(() => {
    if (!recordId) return afterPaintIdle(() => preloadRecordPage(basePath));
  }, [basePath, recordId]);

  return { recordId, openRecord, closeRecord };
}
