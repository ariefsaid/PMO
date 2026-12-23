import React from 'react';
import { useSearchParams } from 'react-router';
import { useIncidentsPage } from '@/src/hooks/useIncidents';
import { INCIDENTS_PAGE_SIZE } from '@/src/lib/db/incidents';

/** The address parameters that change which page of issues the list reads. */
const LIST_PARAMS = ['status', 'q', 'due', 'page', 'pageSize'];

/**
 * Starts the Issues tab's first page with the project record, with the cache key the list uses, so the read does
 * not wait for the tab's code to load and mount. A filtered or paged address is a different read: none is started.
 */
export const IssuesReadAhead: React.FC<{ projectId: string }> = ({ projectId }) => {
  const [params] = useSearchParams();
  const plain = LIST_PARAMS.every((key) => !params.get(key));
  useIncidentsPage({ page: 1, pageSize: INCIDENTS_PAGE_SIZE, projectId }, plain);
  return null;
};
