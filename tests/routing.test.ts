import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { createAdmin } from '../server/services/auth.service';

const app = createApp();
const base = 'http://localhost';

const login = (email: string, password: string) =>
  app.request(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

const sessionFrom = (response: Response): string => {
  const header = response.headers.get('set-cookie') ?? '';
  const match = header.match(/(?:^|;\s*)(?:__Host-)?sid=([^;]+)/);
  return match ? match[1]! : '';
};

describe('api routing', () => {
  beforeEach(async () => {
    await createAdmin({ email: 'admin@example.com', password: 'Sup3rSecret', name: 'Admin' });
  });

  it('registers the health endpoint under /api', async () => {
    const response = await app.request(`${base}/api/health`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
  });

  it('reaches the login handler and returns JSON with a session cookie', async () => {
    const response = await login('admin@example.com', 'Sup3rSecret');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(sessionFrom(response)).not.toBe('');
  });

  it('returns a JSON 404 for unknown API routes', async () => {
    const response = await app.request(`${base}/api/does-not-exist`);
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('not_found');
  });

  it('returns a JSON 401 for unauthenticated /api/auth/me', async () => {
    const response = await app.request(`${base}/api/auth/me`);
    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('unauthorized');
  });

  it('returns the current admin from /api/auth/me when authenticated', async () => {
    const loginResponse = await login('admin@example.com', 'Sup3rSecret');
    const cookie = `sid=${sessionFrom(loginResponse)}`;

    const response = await app.request(`${base}/api/auth/me`, { headers: { cookie } });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    const body = (await response.json()) as {
      admin: { email: string };
      csrfToken: string;
    };
    expect(body.admin.email).toBe('admin@example.com');
    expect(typeof body.csrfToken).toBe('string');
  });

  it('never leaks secrets, tokens or password material in responses', async () => {
    const response = await login('admin@example.com', 'Sup3rSecret');
    const text = await response.text();
    expect(text).not.toContain('Sup3rSecret');
    expect(text).not.toContain('$argon2');
    expect(text).not.toContain('passwordHash');
  });

  it('protects the cron outbox endpoint with a bearer secret', async () => {
    process.env.CRON_SECRET = 'phase4-cron-secret';
    try {
      const unauthenticated = await app.request(`${base}/api/cron/outbox`, { method: 'POST' });
      expect(unauthenticated.status).toBe(401);

      const wrongSecret = await app.request(`${base}/api/cron/outbox`, {
        method: 'POST',
        headers: { authorization: 'Bearer wrong-secret' },
      });
      expect(wrongSecret.status).toBe(401);

      const authorized = await app.request(`${base}/api/cron/outbox`, {
        method: 'POST',
        headers: { authorization: 'Bearer phase4-cron-secret' },
      });
      expect(authorized.status).toBe(200);
      const body = (await authorized.json()) as { ok: boolean };
      expect(body.ok).toBe(true);
    } finally {
      delete process.env.CRON_SECRET;
    }
  });

  it('accepts Vercel Cron GET requests with a valid bearer secret', async () => {
    process.env.CRON_SECRET = 'phase6-cron-secret';
    try {
      const response = await app.request(`${base}/api/cron/outbox`, {
        method: 'GET',
        headers: { authorization: 'Bearer phase6-cron-secret' },
      });
      expect(response.status).toBe(200);
      const text = await response.text();
      const body = JSON.parse(text) as { ok: boolean; processed: number };
      expect(body.ok).toBe(true);
      expect(body.processed).toBeGreaterThanOrEqual(0);
      expect(text).not.toContain('phase6-cron-secret');
    } finally {
      delete process.env.CRON_SECRET;
    }
  });

  it('rejects Vercel Cron GET requests with an invalid bearer secret', async () => {
    process.env.CRON_SECRET = 'phase6-cron-secret';
    try {
      const response = await app.request(`${base}/api/cron/outbox`, {
        method: 'GET',
        headers: { authorization: 'Bearer wrong-secret' },
      });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ ok: false, error: 'unauthorized' });
    } finally {
      delete process.env.CRON_SECRET;
    }
  });

  it('rejects Vercel Cron GET requests without a bearer secret', async () => {
    process.env.CRON_SECRET = 'phase6-cron-secret';
    try {
      const response = await app.request(`${base}/api/cron/outbox`, { method: 'GET' });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ ok: false, error: 'unauthorized' });
    } finally {
      delete process.env.CRON_SECRET;
    }
  });

  it('returns 503 when the cron secret is not configured', async () => {
    delete process.env.CRON_SECRET;
    const response = await app.request(`${base}/api/cron/outbox`, {
      method: 'GET',
      headers: { authorization: 'Bearer anything' },
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, error: 'cron_not_configured' });
  });

  it('allows concurrent authorized cron requests without exposing the secret', async () => {
    process.env.CRON_SECRET = 'phase6-concurrent-cron-secret';
    try {
      const requests = Array.from({ length: 4 }, () =>
        app.request(`${base}/api/cron/outbox`, {
          method: 'GET',
          headers: { authorization: 'Bearer phase6-concurrent-cron-secret' },
        }),
      );
      const responses = await Promise.all(requests);
      expect(responses.every((response) => response.status === 200)).toBe(true);
      const bodies = await Promise.all(responses.map((response) => response.json()));
      expect(bodies.every((body) => (body as { ok: boolean }).ok)).toBe(true);
      expect(JSON.stringify(bodies)).not.toContain('phase6-concurrent-cron-secret');
    } finally {
      delete process.env.CRON_SECRET;
    }
  });

  it('keeps the admin outbox POST endpoint behind admin auth and CSRF', async () => {
    const unauthenticated = await app.request(`${base}/api/admin/conversations/outbox/process`, {
      method: 'POST',
    });
    expect(unauthenticated.status).toBe(401);

    const loginResponse = await login('admin@example.com', 'Sup3rSecret');
    const cookie = `sid=${sessionFrom(loginResponse)}`;
    const me = await app.request(`${base}/api/auth/me`, { headers: { cookie } });
    const { csrfToken } = (await me.json()) as { csrfToken: string };

    const missingCsrf = await app.request(`${base}/api/admin/conversations/outbox/process`, {
      method: 'POST',
      headers: { cookie },
    });
    expect(missingCsrf.status).toBe(403);

    const authorized = await app.request(`${base}/api/admin/conversations/outbox/process`, {
      method: 'POST',
      headers: { cookie, 'x-csrf-token': csrfToken },
    });
    expect(authorized.status).toBe(200);
    const body = (await authorized.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
  });
});
