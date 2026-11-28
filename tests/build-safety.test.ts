import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readSource = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('production build safety', () => {
  it('gates the contact API test page behind the dev flag', () => {
    const source = readSource('src/admin/AdminShell.tsx');
    expect(source).toContain('const ContactTestPage = import.meta.env.DEV');
    expect(source).toMatch(/ContactTestPage\s*\?\s*<Route path='contact-test'/);
  });

  it('uses PATCH for profile updates in the admin client', () => {
    const source = readSource('src/admin/admin-api.ts');
    expect(source).toContain("'/api/auth/profile', { method: 'PATCH', body: input }");
    expect(source).not.toContain("'/api/auth/profile', { method: 'PUT'");
  });

  it('never disables Postgres certificate verification', () => {
    const source = readSource('server/db/index.ts');
    expect(source).not.toContain('rejectUnauthorized: false');
  });

  it('does not trust client-supplied forwarded headers', () => {
    const source = readSource('server/lib/http.ts');
    expect(source).not.toContain("'x-forwarded-for'");
  });

  it('does not configure Vercel Cron on the Hobby deployment', () => {
    const raw = readSource('vercel.json');
    const config = JSON.parse(raw) as Record<string, unknown>;
    expect(config).not.toHaveProperty('crons');
    expect(raw).not.toContain('"crons"');
    expect(raw).not.toContain('*/5 * * * *');
    expect(config.rewrites).toEqual([
      { source: '/api/:path*', destination: '/api/index' },
      { source: '/projects/:slug', destination: '/projects/:slug.html' },
      { source: '/((?!api/).*)', destination: '/index.html' },
    ]);
    expect(config.functions).toEqual({ 'api/index.js': { maxDuration: 30 } });
  });

  it('allows external scheduler GET requests to the protected outbox route', () => {
    const source = readSource('server/routes/conversations.ts');
    expect(source).toContain("outboxRoutes.on(['GET', 'POST'], '/', runCronOutbox)");
  });

  it('fails prerender when a configured database cannot provide CMS data', () => {
    const source = readSource('scripts/prerender.ts');
    expect(source).toContain('databaseConfigured');
    expect(source).toContain('CMS unavailable while a database is configured');
  });
});
