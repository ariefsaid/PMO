import { useMenuSwitchOn } from './useMenuSwitchOn';

/** Whether the clearance checklist is on, for the rail (#3275). */
export const useClearanceMenuOn = (enabled = true): boolean => useMenuSwitchOn('clearance', enabled);
