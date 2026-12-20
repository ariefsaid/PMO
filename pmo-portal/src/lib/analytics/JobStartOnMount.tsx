import { useEffect } from 'react';
import { safeTrack, trackJobStarted } from '@/src/lib/analytics';
import type { JobId } from './jobs';

/** Sends `user_job_started` for a job when it mounts. Render it inside the surface whose opening is the job's first step. */
export function JobStartOnMount({ id }: { id: JobId }): null {
  useEffect(() => { safeTrack(() => trackJobStarted(id)); }, [id]);
  return null;
}
