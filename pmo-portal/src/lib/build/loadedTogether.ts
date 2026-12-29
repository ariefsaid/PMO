type Info = { importedIds: readonly string[]; dynamicallyImportedIds: readonly string[] };
type Graph = {
  /** The files the browser starts from. */
  entries: readonly string[];
  /** The modules that may move. */
  ids: readonly string[];
  info: (id: string) => Info | null;
  /** True for a module that already has a chunk: the startup files, the packages and the page groups. */
  owned: (id: string) => boolean;
};

/**
 * #3617: which modules are always downloaded together, as module id to chunk name. The bundler splits files by every lazy
 * file that imports them, so a page's helper and a helper its own later panel also uses become two files. The panel only opens
 * inside the page, which has both already. Here a module counts only the lazy files that are the FIRST to load it. Modules
 * with the same first loaders share a chunk, so no page downloads a file or a byte that it did not download before.
 */
export function loadedTogether({ entries, ids, info, owned }: Graph): Map<string, string> {
  const lazy = new Set([...ids, ...entries].flatMap((id) => [...(info(id)?.dynamicallyImportedIds ?? [])]));
  const loads = new Map<string, { files: Set<string>; opens: Set<string> }>();
  for (const root of [...entries, ...lazy]) {
    const files = new Set<string>();
    const opens = new Set<string>();
    for (let queue = [root], id = queue.pop(); id !== undefined; id = queue.pop()) {
      if (files.has(id)) continue;
      files.add(id);
      const found = info(id);
      queue.push(...(found?.importedIds ?? []));
      for (const next of found?.dynamicallyImportedIds ?? []) opens.add(next);
    }
    loads.set(root, { files, opens });
  }
  /** Follow the lazy imports from the entry and stop at the first file that brings the module. */
  const firstLoaders = (id: string) => {
    const first: string[] = [];
    const seen = new Set<string>();
    for (let queue = [...entries], root = queue.pop(); root !== undefined; root = queue.pop()) {
      if (seen.has(root)) continue;
      seen.add(root);
      const { files, opens } = loads.get(root)!;
      if (files.has(id)) first.push(root);
      else queue.push(...opens);
    }
    return first.sort().join('\n');
  };

  const allLoaders = (id: string) => [...loads].filter(([, { files }]) => files.has(id)).map(([root]) => root);

  const together = new Map<string, Set<string>>();
  for (const id of ids) {
    // A module with one loader is already inside that file.
    if (owned(id) || lazy.has(id) || entries.includes(id) || allLoaders(id).length < 2) continue;
    const key = firstLoaders(id);
    if (key) together.set(key, (together.get(key) ?? new Set()).add(id));
  }
  const names = new Map<string, string>();
  for (const members of together.values()) {
    // The bundler takes a module's imports into its chunk. One that other pages also load would then cost them this whole chunk.
    for (let size = 0; size !== members.size;) {
      size = members.size;
      for (const id of members) if (info(id)?.importedIds.some((dep) => !owned(dep) && !members.has(dep))) members.delete(id);
    }
    if (new Set([...members].map((id) => allLoaders(id).join('\n'))).size < 2) continue; // the bundler already makes one chunk of these
    // The start file lists chunk names, so the shortest one keeps the sign-in page from growing.
    const [base] = [...members].map((id) => id.split('/').pop()!.replace(/\.\w+$/, '')).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
    let name = base;
    for (let n = 2; [...names.values()].includes(name); n += 1) name = `${base}${n}`;
    for (const id of members) names.set(id, name);
  }
  return names;
}
