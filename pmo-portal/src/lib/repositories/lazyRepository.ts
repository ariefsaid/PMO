import { importWithRetry } from '../chunkReload';

/** An enumerable, typed repository object whose implementation loads on first call. */
export type RepositoryShape<T> = {
  [K in keyof T]: T[K] extends (...args: never[]) => unknown ? true : RepositoryShape<T[K]>;
};

const loaders = new WeakMap<object, () => Promise<unknown>>();

/** Loads a repository's code before its first call, so that call starts its request at once (#3785). */
export const preloadRepository = (repository: object): void => { void loaders.get(repository)?.().catch(() => undefined); };

export function lazyRepository<T extends object>(load: () => Promise<T>, shape: RepositoryShape<T>): T {
  let pending: Promise<T> | undefined;
  const implementation = () => {
    if (!pending) {
      // Pages do not wait for this file (#3289), so it gets the same repeats here as a page file.
      pending = importWithRetry(load).catch((error: unknown) => {
        pending = undefined;
        throw error;
      });
    }
    return pending;
  };
  const build = (node: object, path: string[]): object => Object.fromEntries(
    Object.entries(node).map(([key, value]) => [key, value === true
      ? (...args: unknown[]) => implementation().then((repository) => {
        const owner = path.reduce<Record<string, unknown>>(
          (parent, part) => parent[part] as Record<string, unknown>,
          repository as Record<string, unknown>,
        );
        const method = owner[key] as (...parameters: unknown[]) => unknown;
        return method.apply(owner, args);
      })
      : build(value as object, [...path, key])]),
  );
  const repository = build(shape, []) as T;
  loaders.set(repository, implementation);
  return repository;
}
