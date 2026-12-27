import { describe, expect, it } from 'vitest';
import { usesPageFirstReads } from './pageFirstReadPaths';

describe('usesPageFirstReads', () => {
  it.each(['/calendar', '/projects', '/tasks/:taskId', '/procurement/:procurementId'])('is true for %s, whose first reads are in that file', (route) => {
    expect(usesPageFirstReads(route)).toBe(true);
  });
  it.each(['/', '/my-tasks', '/meetings', '/meetings/new', '/projects/:projectId/tasks'])('is false for %s', (route) => {
    expect(usesPageFirstReads(route)).toBe(false);
  });
});
