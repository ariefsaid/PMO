import { useCallback, useEffect, useState } from 'react';
import { KEEP_SCREENS_EVENT, keepScreensOnDevice, setKeepScreensOnDevice } from '@/src/lib/queryPersistence';

/** The shared-device setting (#3021): per device, like text size; default on. */
export function useKeepScreens() {
  const [keepScreens, setState] = useState(keepScreensOnDevice);
  useEffect(() => {
    const sync = () => setState(keepScreensOnDevice());
    window.addEventListener(KEEP_SCREENS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(KEEP_SCREENS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const setKeepScreens = useCallback((on: boolean) => setKeepScreensOnDevice(on), []);
  return { keepScreens, setKeepScreens };
}
