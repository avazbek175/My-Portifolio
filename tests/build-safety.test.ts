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
});
