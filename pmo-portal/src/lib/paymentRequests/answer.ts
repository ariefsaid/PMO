import { toAppError } from '@/src/lib/appError';

interface RpcAnswer { data: unknown; error: unknown }

/**
 * Runs one payment request function and returns its jsonb answer. The generated types say only Json, so the keys a screen cannot do without are
 * checked here. A malformed answer throws: the screen shows its error state, never a page built from a guess.
 */
export async function answerOf<T extends object>(call: PromiseLike<RpcAnswer>, keys: readonly (keyof T & string)[]): Promise<T> {
  const { data, error } = await call;
  if (error) throw toAppError(error);
  if (typeof data !== 'object' || data === null || Array.isArray(data) || keys.some((key) => !(key in data))) throw new Error('The payment request answer is malformed.');
  return data as T;
}

/** The same for an answer that is a list of rows. */
export async function listOf<Row extends object>(call: PromiseLike<RpcAnswer>): Promise<Row[]> {
  const { data, error } = await call;
  if (error) throw toAppError(error);
  if (!Array.isArray(data)) throw new Error('The payment request answer is malformed.');
  return data as Row[];
}

/** The same for an answer that is one text, such as the id of the record. */
export async function idOf(call: PromiseLike<RpcAnswer>): Promise<string> {
  const { data, error } = await call;
  if (error) throw toAppError(error);
  if (typeof data !== 'string') throw new Error('The payment request answer is malformed.');
  return data;
}

/** The same for a function that answers nothing. */
export async function done(call: PromiseLike<RpcAnswer>): Promise<void> {
  const { error } = await call;
  if (error) throw toAppError(error);
}
