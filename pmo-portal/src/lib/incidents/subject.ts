const MAX = 60;

/** "Material · Cable drum damaged": an issue has no title of its own, so its type is followed by the first line of what was reported. */
export function incidentSubject(typeLabel: string, description: string | null | undefined): string {
  const line = (description ?? '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).find(Boolean);
  if (!line) return typeLabel;
  if (line.length <= MAX) return `${typeLabel} · ${line}`;
  const cut = line.slice(0, MAX + 1);
  const space = cut.lastIndexOf(' ');
  return `${typeLabel} · ${(space > 0 ? cut.slice(0, space) : line.slice(0, MAX))}…`;
}
