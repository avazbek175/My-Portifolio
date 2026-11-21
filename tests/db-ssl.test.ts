import { describe, expect, it } from 'vitest';
import { resolveDatabaseSslOptions } from '../server/lib/db-ssl';

const CA = `-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n`;

const base = {
  nodeEnv: 'production',
  databaseUrl: 'postgresql://user:secret@db.example.com:5432/app?sslmode=verify-full',
};

describe('database TLS configuration', () => {
  it('verifies certificates by default in production', () => {
    const options = resolveDatabaseSslOptions(base);
    expect(options).toMatchObject({ rejectUnauthorized: true });
    expect(options?.ca).toBeUndefined();
  });

  it('rejects disabled TLS in production without exposing the connection string', () => {
    let message = '';
    try {
      resolveDatabaseSslOptions({
        ...base,
        databaseUrl: 'postgresql://user:secret@db.example.com/app?sslmode=disable',
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('sslmode=disable');
    expect(message).not.toContain('secret');
  });

  it('rejects unsupported sslmode values', () => {
    expect(() =>
      resolveDatabaseSslOptions({ ...base, databaseUrl: 'postgresql://db/app?sslmode=bogus' }),
    ).toThrow('unsupported sslmode');
  });

  it('accepts an inline provider CA', () => {
    const options = resolveDatabaseSslOptions({ ...base, ca: CA });
    expect(options?.ca).toBe(CA);
    expect(options?.rejectUnauthorized).toBe(true);
  });

  it('rejects an unreadable CA path', () => {
    expect(() =>
      resolveDatabaseSslOptions({ ...base, ca: '/does/not/exist/ca.pem' }),
    ).toThrow('DATABASE_SSL_CA');
  });

  it('requires a matching client certificate and key', () => {
    expect(() => resolveDatabaseSslOptions({ ...base, cert: 'cert.pem' })).toThrow(
      'DATABASE_SSL_CERT/DATABASE_SSL_KEY',
    );
  });

  it('keeps local TLS-disabled development connections unchanged', () => {
    expect(
      resolveDatabaseSslOptions({
        nodeEnv: 'development',
        databaseUrl: 'postgresql://localhost/app?sslmode=disable',
      }),
    ).toBeUndefined();
  });

  it('does not configure TLS without a database URL', () => {
    expect(resolveDatabaseSslOptions({ nodeEnv: 'production', databaseUrl: undefined })).toBeUndefined();
  });
});
