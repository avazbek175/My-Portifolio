import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { createAdmin, createSession, findAdminByEmail } from '../server/services/auth.service';
import { hashPassword, verifyPassword } from '../server/services/password';

const app = createApp();

const base = 'http://localhost';

const login = async (email: string, password: string) => {
  const response = await app.request(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return response;
};

const sessionFrom = (response: Response): string => {
  const header = response.headers.get('set-cookie') ?? '';
  const match = header.match(/(?:^|;\s*)(?:__Host-)?sid=([^;]+)/);
  return match ? match[1]! : '';
};

const authenticate = async (email: string, password: string) => {
  const response = await login(email, password);
  const body = (await response.json()) as { csrfToken: string };
  const sessionId = sessionFrom(response);
  return { cookie: `sid=${sessionId}`, csrf: body.csrfToken, sessionId };
};

describe('password hashing', () => {
  it('hashes and verifies a password', async () => {
    const digest = await hashPassword('Sup3rSecret');
    expect(digest).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(digest, 'Sup3rSecret')).toBe(true);
    expect(await verifyPassword(digest, 'wrong')).toBe(false);
  });
});

describe('auth routes', () => {
  beforeEach(async () => {
    await createAdmin({ email: 'admin@example.com', password: 'Sup3rSecret', name: 'Admin' });
  });

  it('rejects invalid credentials', async () => {
    const response = await login('admin@example.com', 'wrong-password');
    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('invalid_credentials');
  });

  it('logs in and returns a session plus csrf token', async () => {
    const response = await login('admin@example.com', 'Sup3rSecret');
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      admin: { email: string };
      csrfToken: string;
    };
    expect(body.admin.email).toBe('admin@example.com');
    expect(typeof body.csrfToken).toBe('string');
    expect(sessionFrom(response)).not.toBe('');
  });

  it('requires a valid csrf token for unsafe admin requests', async () => {
    const response = await login('admin@example.com', 'Sup3rSecret');
    const cookie = `sid=${sessionFrom(response)}`;

    const withoutCsrf = await app.request(`${base}/api/admin/projects`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Test' }),
    });
    expect(withoutCsrf.status).toBe(403);
  });

  it('blocks unauthenticated access to admin routes', async () => {
    const response = await app.request(`${base}/api/admin/projects`);
    expect(response.status).toBe(401);
  });

  it('updates a profile with the PATCH endpoint used by the admin client', async () => {
    const { cookie, csrf } = await authenticate('admin@example.com', 'Sup3rSecret');

    const putResponse = await app.request(`${base}/api/auth/profile`, {
      method: 'PUT',
      headers: { cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Should Not Apply' }),
    });
    expect(putResponse.status).toBe(404);

    const patchResponse = await app.request(`${base}/api/auth/profile`, {
      method: 'PATCH',
      headers: { cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Updated Admin' }),
    });
    expect(patchResponse.status).toBe(200);
    const body = (await patchResponse.json()) as { admin: { name: string } };
    expect(body.admin.name).toBe('Updated Admin');
  });

  it('requires authentication and CSRF for profile updates', async () => {
    const unauth = await app.request(`${base}/api/auth/profile`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Nope' }),
    });
    expect(unauth.status).toBe(401);

    const { cookie } = await authenticate('admin@example.com', 'Sup3rSecret');
    const noCsrf = await app.request(`${base}/api/auth/profile`, {
      method: 'PATCH',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Nope' }),
    });
    expect(noCsrf.status).toBe(403);
  });

  it('cannot revoke a session belonging to another administrator', async () => {
    await createAdmin({ email: 'other@example.com', password: 'Sup3rSecret', name: 'Other' });
    const owner = await authenticate('admin@example.com', 'Sup3rSecret');
    await authenticate('other@example.com', 'Sup3rSecret');
    const otherAdmin = await findAdminByEmail('other@example.com');
    const foreign = await createSession({
      adminId: otherAdmin!.id,
      ip: null,
      userAgent: null,
    });

    const response = await app.request(`${base}/api/auth/sessions/${foreign.id}`, {
      method: 'DELETE',
      headers: { cookie: owner.cookie, 'x-csrf-token': owner.csrf },
    });
    expect(response.status).toBe(404);

    const stillValid = await app.request(`${base}/api/auth/me`, {
      headers: { cookie: `sid=${foreign.id}` },
    });
    expect(stillValid.status).toBe(200);
  });

  it('can revoke its own session', async () => {
    const session = await authenticate('admin@example.com', 'Sup3rSecret');
    const response = await app.request(`${base}/api/auth/sessions/${session.sessionId}`, {
      method: 'DELETE',
      headers: { cookie: session.cookie, 'x-csrf-token': session.csrf },
    });
    expect(response.status).toBe(200);

    const after = await app.request(`${base}/api/auth/me`, { headers: { cookie: session.cookie } });
    expect(after.status).toBe(401);
  });

  it('rotates the current csrf token after a password change', async () => {
    const session = await authenticate('admin@example.com', 'Sup3rSecret');
    const response = await app.request(`${base}/api/auth/password`, {
      method: 'POST',
      headers: {
        cookie: session.cookie,
        'x-csrf-token': session.csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        currentPassword: 'Sup3rSecret',
        newPassword: 'EvenBetter123',
      }),
    });
    expect(response.status).toBe(200);

    const me = await app.request(`${base}/api/auth/me`, { headers: { cookie: session.cookie } });
    const body = (await me.json()) as { csrfToken: string };
    expect(body.csrfToken).not.toBe(session.csrf);

    const staleCsrf = await app.request(`${base}/api/admin/projects`, {
      method: 'POST',
      headers: {
        cookie: session.cookie,
        'x-csrf-token': session.csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ title: 'Should fail' }),
    });
    expect(staleCsrf.status).toBe(403);
  });
});
