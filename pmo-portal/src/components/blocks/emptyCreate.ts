import { createContext } from 'react';

/**
 * A truly empty list shows one create action, in its empty state (#2956). An empty `ListState` whose action is
 * marked `create` registers here, and the `ListPage` around it hides its header copy until the state goes away.
 */
export const EmptyCreateContext = createContext<(() => () => void) | null>(null);
