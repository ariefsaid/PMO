export function matchesApprovalSearch(query: string, ...values: Array<string | number | null | undefined>): boolean {
  const normalized = query.trim().toLocaleLowerCase();
  return !normalized || values.some((value) => String(value ?? '').toLocaleLowerCase().includes(normalized));
}
