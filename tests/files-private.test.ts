import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '../server/types';

const getMock = vi.fn();

vi.mock('@vercel/blob', () => ({
  get: (...args: unknown[]) => getMock(...args),
  put: vi.fn(),
  del: vi.fn(),
}));

const setup = async (authenticated: boolean) => {
  vi.resetModules();
  process.env.STORAGE_DRIVER = 'vercel-blob';
  process.env.BLOB_ACCESS = 'private';
  process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test';

  const [{ filesRoutes }, dbModule, { seedDefaultsOn }, { AppError }] = await Promise.all([
    import('../server/routes/files'),
    import('../server/db'),
    import('../server/services/seed.service'),
    import('../server/lib/errors'),
  ]);

  await dbModule.resetDb();
  await dbModule.ensureDatabase(seedDefaultsOn);
  const db = await dbModule.getDb();
  const key = `media/2026/01/${randomUUID()}.png`;
  await db.query(
    `insert into media
       (id, storage_key, url, filename, mime_type, size_bytes, width, height, format)
     values ($1, $2, $3, 'image.png', 'image/png', 3, 1, 1, 'png')`,
    [randomUUID(), key, `/api/files/${key}`],
  );

  getMock.mockResolvedValue({
    statusCode: 200,
    stream: new Response(new Uint8Array([1, 2, 3])).body,
    headers: new Headers(),
    blob: { contentType: 'image/png', size: 3 },
  });

  const app = new Hono<AppEnv>();
  app.use('*', async (c, next) => {
    c.set('session', null);
    c.set('admin', authenticated ? {
      id: randomUUID(),
      email: 'admin@example.com',
      name: 'Admin',
      totp_enabled: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    } : null);
    c.set('requestId', 'test');
    await next();
  });
  app.route('/api/files', filesRoutes);
  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: { code: error.code } }, error.status as never);
    }
    return c.json({ error: { code: 'server_error' } }, 500);
  });

  return { app, key, resetDb: dbModule.resetDb };
};

describe('private blob file access', () => {
  afterEach(async () => {
    getMock.mockReset();
    delete process.env.STORAGE_DRIVER;
    delete process.env.BLOB_ACCESS;
    delete process.env.BLOB_READ_WRITE_TOKEN;
  });

  it('denies unauthenticated access to a registered private key', async () => {
    const { app, key, resetDb } = await setup(false);
    const response = await app.request(`http://localhost/api/files/${key}`);
    expect(response.status).toBe(401);
    expect(getMock).not.toHaveBeenCalled();
    await resetDb();
  });

  it('allows authenticated access without public immutable caching', async () => {
    const { app, key, resetDb } = await setup(true);
    const response = await app.request(`http://localhost/api/files/${key}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect([...(new Uint8Array(await response.arrayBuffer()))]).toEqual([1, 2, 3]);
    await resetDb();
  });
});
