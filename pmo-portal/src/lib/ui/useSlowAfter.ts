import { useEffect, useState } from 'react';

/** True once `active` has stayed true for `ms`. It resets when `active` ends. The "still loading" line uses it. */
export function useSlowAfter(active: boolean, ms = 5_000): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setSlow(true), ms);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [active, ms]);
  return active && slow;
}
