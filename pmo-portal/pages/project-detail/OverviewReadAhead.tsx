import React from 'react';
import { useTasks } from '@/src/hooks/useTasks';

/**
 * The Overview summary read seeds the budget, phases and committed-spend keys, so the blocks wait for it
 * to avoid a second request. It does not carry the tasks, so the delivery block's own read starts here,
 * beside the summary read, with the same cache key. The block then finds it cached.
 */
export const OverviewReadAhead: React.FC<{ projectId: string }> = ({ projectId }) => {
  useTasks(projectId);
  return null;
};
