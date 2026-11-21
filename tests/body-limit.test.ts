import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { AppError } from '../server/lib/errors';
import { getClientIp } from '../server/lib/http';
import { createBodyLimitMiddleware } from '../server/middleware/body-limit';
import type { AppEnv } from '../server/types';

const makeApp = (maxBytes: number) => {
  const app = new Hono<AppEnv>();
  app.use('*', createBodyLimitMiddleware(maxBytes));
  app.post('/json', async (c) => c.json(await c.req.json()));
  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: { code: error.code } }, error.status as never);
    }
    return c.json({ error: { code: 'server_error' } }, 500);
  });
  return app;
};

describe('request body limits', () => {
  it('rejects an oversized declared content length before parsing', async () => {
    const response = await makeApp(32).request('http://localhost/json', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': '1000' },
      body: '{}',
    });
    expect(response.status).toBe(413);
  });

  it('rejects an oversized streamed body without content length', async () => {
    const encoder = new TextEncoder();
    const request = new Request('http://localhost/json', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('x'.repeat(64)));
          controller.close();
        },
      }),
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });

    const response = await makeApp(32).request(request);
    expect(response.status).toBe(413);
  });

  it('accepts a body within the limit', async () => {
    const response = await makeApp(32).request('http://localhost/json', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ok: true }),
    });
    expect(response.status).toBe(200);
  });
});

describe('trusted client IP extraction', () => {
  const app = new Hono<AppEnv>();
  app.get('/ip', (c) => c.json({ ip: getClientIp(c) }));

  it('ignores spoofable x-forwarded-for', async () => {
    const response = await app.request('http://localhost/ip', {
      headers: { 'x-forwarded-for': '203.0.113.1' },
    });
    expect((await response.json()) as { ip: string }).toEqual({ ip: 'unknown' });
  });

  it('uses the platform-provided Vercel header', async () => {
    const response = await app.request('http://localhost/ip', {
      headers: { 'x-vercel-forwarded-for': '203.0.113.2, 10.0.0.1' },
    });
    expect((await response.json()) as { ip: string }).toEqual({ ip: '203.0.113.2' });
  });

  it('uses x-real-ip when provided', async () => {
    const response = await app.request('http://localhost/ip', {
      headers: { 'x-real-ip': '203.0.113.3' },
    });
    expect((await response.json()) as { ip: string }).toEqual({ ip: '203.0.113.3' });
  });

  it('does not break application setup with the global limit', () => {
    expect(createApp).toBeTypeOf('function');
  });
});
