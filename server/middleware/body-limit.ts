import type { Context, MiddlewareHandler } from 'hono';
import { env } from '../env';
import { payloadTooLarge } from '../lib/errors';
import type { AppEnv } from '../types';

const tooLargeRequests = new WeakSet<object>();

export const isBodyTooLarge = (c: Context): boolean => tooLargeRequests.has(c);

export const createBodyLimitMiddleware = (maxBytes: number): MiddlewareHandler<AppEnv> => {
  return async (c, next) => {
    const method = c.req.method;
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      await next();
      return;
    }

    const declared = Number(c.req.header('content-length') ?? '0');
    if (Number.isFinite(declared) && declared > maxBytes) {
      tooLargeRequests.add(c);
      throw payloadTooLarge();
    }

    const original = c.req.raw;
    if (!original.body) {
      await next();
      return;
    }

    let received = 0;
    const limiter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (received > maxBytes) {
          tooLargeRequests.add(c);
          controller.error(payloadTooLarge());
          return;
        }
        controller.enqueue(chunk);
      },
    });

    c.req.raw = new Request(original.url, {
      method,
      headers: original.headers,
      body: original.body.pipeThrough(limiter),
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });
    c.req.bodyCache = {};

    await next();
  };
};

export const bodyLimitMiddleware = createBodyLimitMiddleware(env.requests.maxBodyBytes);
