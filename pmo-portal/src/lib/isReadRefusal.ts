/** The server answered that this role may not read (42501, or HTTP 403). A fault or a timeout is not a refusal. */
export function isReadRefusal(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  const { code, status, statusCode } = error as { code?: unknown; status?: unknown; statusCode?: unknown };
  return code === '42501' || [code, status, statusCode].some((value) => value === 403 || value === '403');
}
