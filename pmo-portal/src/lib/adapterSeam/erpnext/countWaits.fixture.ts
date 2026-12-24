/** Wraps a fake ERP fetch and counts how many of its reads had to wait for an earlier one: reads that run together count once. */
export function countWaits(inner: (url: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  const reads: { path: string; wait: number }[] = [];
  let answered = 0;
  const fetchImpl = async (url: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const wait = answered + 1;
    if ((init?.method ?? 'GET') === 'GET') reads.push({ path: decodeURIComponent(new URL(String(url)).pathname), wait });
    await new Promise((done) => setTimeout(done, 5));
    answered = Math.max(answered, wait);
    return inner(url, init);
  };
  return { fetchImpl: fetchImpl as typeof fetch, reads, waits: () => Math.max(0, ...reads.map((read) => read.wait)) };
}
