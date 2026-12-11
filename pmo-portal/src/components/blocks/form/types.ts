import type React from 'react';

/** A rejected mutation, already classified for humans (see `classifyMutationError`). */
export interface SubmitError {
  headline: string;
  detail?: string;
  /** Optional way to fix it, rendered under the detail (e.g. a link to where the missing setting is recorded). */
  action?: React.ReactNode;
}

