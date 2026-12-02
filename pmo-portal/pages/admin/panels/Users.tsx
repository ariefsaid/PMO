import React from 'react';
import AdminUsers from '../../AdminUsers';

/** Administration › Users. Its own chunk (#3243): the directory is not part of any other section. */
export default function UsersPanel() {
  return (
    <div data-testid="administration-panel-users" className="min-w-0">
      <AdminUsers embedded />
    </div>
  );
}
