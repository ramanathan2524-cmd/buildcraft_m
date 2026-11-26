import type { ExecutionContext } from '@nestjs/common';

/** Minimal ExecutionContext fake for guard unit tests. */
export function mockExec(
  req: unknown,
  handler: () => void = () => undefined,
  cls: new () => unknown = class {},
): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({}), getNext: () => ({}) }),
    getHandler: () => handler,
    getClass: () => cls,
    getType: () => 'http',
    getArgs: () => [],
    getArgByIndex: () => undefined,
    switchToRpc: () => ({}) as never,
    switchToWs: () => ({}) as never,
  } as unknown as ExecutionContext;
}

/** DbService fake whose withUser/withTenant invoke the callback with a client
 *  that returns the provided rows from any query. */
export function fakeDb(rows: unknown[]) {
  const client = { query: async () => ({ rows }) };
  return {
    withUser: async <T>(_u: string, fn: (c: typeof client) => Promise<T>) => fn(client),
    withTenant: async <T>(_c: unknown, fn: (c: typeof client) => Promise<T>) => fn(client),
    query: async () => rows,
  };
}
