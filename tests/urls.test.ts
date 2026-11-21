import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { getDb } from '../server/db';
import { isSafeCmsUrl, sanitizeUrlLikeValues } from '../server/lib/urls';
import { createAdmin } from '../server/services/auth.service';

const app = createApp();
const base = 'http://localhost';

const login = async () => {
  const response = await app.request(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'admin@example.com', password: 'Sup3rSecret' }),
  });
  const body = (await response.json()) as { csrfToken: string };
  const cookie = (response.headers.get('set-cookie') ?? '').match(/sid=([^;]+)/)?.[1] ?? '';
  return { cookie: `sid=${cookie}`, csrf: body.csrfToken };
};

describe('CMS URL validation', () => {
  it('allows safe internal, https, mailto and tel URLs', () => {
    for (const value of [
      '#projects',
      '/images/project.jpeg',
      '?tab=one',
      'https://example.com/path',
      'mailto:hello@example.com',
      'tel:+998901234567',
    ]) {
      expect(isSafeCmsUrl(value)).toBe(true);
    }
  });

  it('rejects dangerous or ambiguous URLs', () => {
    for (const value of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      '//evil.example',
      'http://example.com',
      'https://user:pass@example.com',
      '/images/../secrets',
      'java\\nscript:alert(1)',
    ]) {
      expect(isSafeCmsUrl(value)).toBe(false);
    }
  });

  it('allows http only when explicitly justified', () => {
    expect(isSafeCmsUrl('http://localhost:5173/preview')).toBe(false);
    expect(isSafeCmsUrl('http://localhost:5173/preview', { allowHttp: true })).toBe(true);
  });

  it('replaces unsafe stored URLs without touching unrelated copy', () => {
    const sanitized = sanitizeUrlLikeValues({
      copy: 'Hello world.',
      cta: { label: 'Click', href: 'javascript:alert(1)' },
      icon: 'layers',
      gallery: ['/images/a.png', 'data:text/html,x'],
    }) as { copy: string; cta: { href: string }; icon: string; gallery: string[] };

    expect(sanitized.copy).toBe('Hello world.');
    expect(sanitized.cta.href).toBe('#');
    expect(sanitized.icon).toBe('layers');
    expect(sanitized.gallery).toEqual(['/images/a.png', '#']);
  });
});

describe('CMS URL validation in API routes', () => {
  beforeEach(async () => {
    await createAdmin({ email: 'admin@example.com', password: 'Sup3rSecret', name: 'Admin' });
  });

  it('rejects unsafe URLs in page updates', async () => {
    const { cookie, csrf } = await login();
    const response = await app.request(`${base}/api/admin/content/pages/home`, {
      method: 'PUT',
      headers: { cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' },
      body: JSON.stringify({ content: { cta: { href: 'javascript:alert(1)' } } }),
    });
    expect(response.status).toBe(400);
  });

  it('rejects unsafe URLs in settings updates', async () => {
    const { cookie, csrf } = await login();
    const response = await app.request(`${base}/api/admin/content/settings`, {
      method: 'PUT',
      headers: { cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'site', value: { social: { github: 'javascript:alert(1)' } } }),
    });
    expect(response.status).toBe(400);
  });

  it('rejects unsafe project URLs', async () => {
    const { cookie, csrf } = await login();
    const response = await app.request(`${base}/api/admin/projects`, {
      method: 'POST',
      headers: { cookie, 'x-csrf-token': csrf, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Unsafe project', repoUrl: 'javascript:alert(1)' }),
    });
    expect(response.status).toBe(400);
  });

  it('sanitizes legacy unsafe links in public content', async () => {
    const db = await getDb();
    const label = `Legacy ${randomUUID()}`;
    await db.query(
      `insert into nav_links (id, label, href, location, external, sort_order, visible)
       values ($1, $2, 'javascript:alert(1)', 'header', false, 100, true)`,
      [randomUUID(), label],
    );

    const response = await app.request(`${base}/api/public/content`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { nav: { header: Array<{ label: string; href: string }> } };
    const link = body.nav.header.find((item) => item.label === label);
    expect(link?.href).toBe('#');
  });
});
