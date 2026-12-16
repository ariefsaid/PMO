/** The leave switch read (#3534). The rail reads it on every signed-in screen, so it has its own seam apart from `leave.ts`. */
import { getLeaveSettings } from '@/src/lib/db/leaveSettings';
import { wrap } from './repositoryErrors';

export const leaveSettingsRepository = {
  settings: () => wrap(() => getLeaveSettings()),
};
