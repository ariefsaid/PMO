type Info = { importedIds: readonly string[]; dynamicallyImportedIds: readonly string[] };
type Graph = {
  /** The files the browser starts from. */
  entries: readonly string[];
  /** Every module of the build. */
  ids: readonly string[];
  info: (id: string) => Info | null;
  /** True for a module that already has a chunk: the startup files, the packages and the page groups. */
  owned: (id: string) => boolean;
  /** True for what every signed-in page has loaded: the start files and the route table. The screens these open lazily are the pages. */
  started: (id: string) => boolean;
  /** True for a screen: a page or a panel. A lazy file that is not one only holds data access or helpers. */
  screen: (id: string) => boolean;
  /** Length of a module's source. */
  size: (id: string) => number;
};
/** The modules the bundler would put in one file, because the same lazy files load them. */
type Chunk = { members: string[]; loaders: string[] };

/**
 * The most source text a later panel may take on when files are joined. Minified and compressed this is under 1 kB.
 * A page itself never takes on any.
 */
export const LATER_EXTRA = 4_000;
const STYLE = /\.css(\?|$)/;

/**
 * #3617: which modules are always downloaded together, as module id to chunk name. The bundler splits files by every lazy
 * file that imports them, so a page's helper and a helper its own later panel also uses become two files. Two rules join them:
 * 1. The same lazy files are the FIRST to load both. A panel that only opens inside the page has both already, so nobody
 *    downloads a file or a byte more.
 * 2. The same pages open with both. No page downloads more, and it downloads one file less. A panel or a data file that is also
 *    loaded elsewhere may take on the other file, up to LATER_EXTRA in all.
 * The chunk group must not take a module's imports along (vendorChunk.ts), so a chunk never holds a module this did not name.
 */
export function loadedTogether({ entries, ids, info, owned, started, screen, size }: Graph): Map<string, string> {
  const lazy = new Set([...ids, ...entries].flatMap((id) => [...(info(id)?.dynamicallyImportedIds ?? [])]));
  const loads = new Map<string, { files: Set<string>; opens: Set<string> }>();
  const loadersOf = new Map<string, string[]>();
  for (const root of new Set([...entries, ...lazy])) {
    const files = new Set<string>();
    const opens = new Set<string>();
    for (let left = [root], id = left.pop(); id !== undefined; id = left.pop()) {
      if (files.has(id)) continue;
      files.add(id);
      const loaders = loadersOf.get(id);
      if (loaders) loaders.push(root);
      else loadersOf.set(id, [root]);
      const found = info(id);
      left.push(...(found?.importedIds ?? []));
      for (const next of found?.dynamicallyImportedIds ?? []) opens.add(next);
    }
    loads.set(root, { files, opens });
  }
  // What is surely loaded before each lazy file, besides the start files: the part that every way to open it has in common.
  const before = new Map<string, Set<string>>(entries.map((id) => [id, new Set()]));
  const queue = [...entries];
  for (const root of queue) { // grows while it runs
    const { files, opens } = loads.get(root)!;
    const earlier = before.get(root)!;
    for (const next of opens) {
      const known = before.get(next);
      if (!known) before.set(next, new Set([...earlier, ...[...files].filter((id) => !started(id))]));
      else {
        const gone = [...known].filter((id) => !earlier.has(id) && !files.has(id));
        if (gone.length === 0) continue;
        for (const id of gone) known.delete(id);
      }
      queue.push(next);
    }
  }
  const has = (root: string, id: string) => started(id) || loads.get(root)!.files.has(id) || !!before.get(root)?.has(id);
  /** The lazy files that are the first to load one of the modules. */
  const firstLoaders = (loaders: readonly string[], members: readonly string[]) => loaders.filter((root) => !members.every((id) => before.get(root)?.has(id))).sort();
  const needed = new Map<string, Set<string>>();
  /** A module and everything it imports. */
  const needs = (id: string) => {
    const known = needed.get(id);
    if (known) return known;
    const all = new Set<string>();
    for (let queue = [id], next = queue.pop(); next !== undefined; next = queue.pop()) {
      if (all.has(next)) continue;
      all.add(next);
      queue.push(...(info(next)?.importedIds ?? []));
    }
    needed.set(id, all);
    return all;
  };

  // What the bundler makes by itself. A module with one loader is already inside that file.
  const byLoaders = new Map<string, Chunk>();
  for (const id of ids) {
    const loaders = loadersOf.get(id) ?? [];
    if (owned(id) || STYLE.test(id) || loaders.length < 2) continue;
    const key = [...loaders].sort().join('\n');
    const chunk = byLoaders.get(key) ?? { members: [], loaders };
    chunk.members.push(id);
    byLoaders.set(key, chunk);
  }
  const chunkOf = new Map<string, Chunk>();
  for (const chunk of byLoaders.values()) for (const id of chunk.members) chunkOf.set(id, chunk);
  // A lazy screen keeps its own chunk, and a style sheet stays with the file that imports it. Taking a helper out of such a
  // chunk would save no file.
  const fixed = (id: string) => (lazy.has(id) && screen(id)) || entries.includes(id) || !!info(id)?.importedIds.some((dep) => STYLE.test(dep));
  let chunks = [...byLoaders.values()].filter(({ members }) => !members.some(fixed));

  const weight = (members: readonly string[]) => members.reduce((sum, id) => sum + size(id), 0);
  /** The most source text that one lazy file would load without using it, with what that text imports. */
  const extra = ({ members, loaders }: Chunk) => {
    const all = [...new Set(members.flatMap((id) => [...needs(id)]))];
    return Math.max(0, ...firstLoaders(loaders, members).map((root) => weight(all.filter((id) => !has(root, id)))));
  };
  /** True when a file outside the joined chunk would stand between its members: two chunks that import each other can run in the wrong order. */
  const loops = (members: readonly string[]) => {
    const inside = new Set(members);
    const seen = new Set<string>();
    const outside = (from: readonly string[]) => from.flatMap((id) => [...(info(id)?.importedIds ?? [])]).filter((dep) => !owned(dep));
    for (let queue = outside(members).filter((dep) => !inside.has(dep)), id = queue.pop(); id !== undefined; id = queue.pop()) {
      if (inside.has(id)) return true;
      if (seen.has(id)) continue;
      const chunk = chunkOf.get(id)?.members ?? [id];
      for (const member of chunk) seen.add(member);
      queue.push(...outside(chunk));
    }
    return false;
  };
  const join = (sameKey: (chunk: Chunk) => readonly string[]) => {
    const alike = new Map<string, Chunk[]>();
    for (const chunk of chunks) {
      const key = [...sameKey(chunk)].sort().join('\n') || chunk.members[0]; // no key: joins nothing
      alike.set(key, [...(alike.get(key) ?? []), chunk]);
    }
    chunks = [...alike.values()].flatMap((group) => {
      const joined: Chunk[] = [];
      for (const chunk of [...group].sort((a, b) => weight(a.members) - weight(b.members) || (a.members[0] < b.members[0] ? -1 : 1))) {
        const both = ({ members, loaders }: Chunk): Chunk => ({ members: [...members, ...chunk.members], loaders: [...new Set([...loaders, ...chunk.loaders])] });
        const at = joined.findIndex((other) => extra(both(other)) <= LATER_EXTRA && !loops(both(other).members));
        const next = at < 0 ? chunk : both(joined[at]);
        if (at < 0) joined.push(next);
        else joined[at] = next;
        for (const id of next.members) chunkOf.set(id, next);
      }
      return joined;
    });
  };
  const made = new Set(chunks);
  const pages = new Set([...ids, ...entries].filter(started).flatMap((id) => [...(info(id)?.dynamicallyImportedIds ?? [])]).filter(screen));
  join(({ members, loaders }) => firstLoaders(loaders, members));
  join(({ loaders }) => loaders.filter((root) => pages.has(root)));

  const names = new Map<string, string>();
  const used = new Set<string>();
  for (const chunk of chunks) {
    if (made.has(chunk)) continue; // the bundler already makes one chunk of these
    // The start file lists chunk names, so the shortest one keeps the sign-in page from growing.
    const [base] = chunk.members.map((id) => id.split('/').pop()!.replace(/\.\w+$/, '')).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
    let name = base;
    for (let n = 2; used.has(name); n += 1) name = `${base}${n}`;
    used.add(name);
    for (const id of chunk.members) names.set(id, name);
  }
  return names;
}
