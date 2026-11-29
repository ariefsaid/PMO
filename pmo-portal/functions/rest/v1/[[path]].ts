import { handleProxy, type ProxyEnv } from '../../_lib/proxy';

// Cloudflare Pages Function (route: this folder). Logic and tests live in functions/_lib/proxy.ts.
export const onRequest = (context: { request: Request; env: ProxyEnv }): Promise<Response> =>
  handleProxy(context.request, context.env);
