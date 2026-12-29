import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';

type RecordContextState = {
  recordContext?: {
    listPath: string;
  };
};

/** Keeps a record addressable and returns it to the exact filtered list that opened it. */
export function useRecordContext(basePath: string, recordId?: string) {
  const location = useLocation();
  const navigate = useNavigate();

  const closeRecord = useCallback(() => {
    const listPath = (location.state as RecordContextState | null)?.recordContext?.listPath;
    if (listPath?.startsWith('/') && !listPath.startsWith('//')) {
      navigate(listPath, { replace: true });
      return;
    }
    navigate(`${basePath}${location.search}`, { replace: true });
  }, [basePath, location.search, location.state, navigate]);

  return { recordId, closeRecord };
}
