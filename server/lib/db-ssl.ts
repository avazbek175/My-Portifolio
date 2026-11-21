import { readFileSync } from 'node:fs';
import type { ConnectionOptions as TlsConnectionOptions } from 'node:tls';

export type DatabaseSslInput = {
  nodeEnv: string;
  databaseUrl: string | undefined;
  ca?: string;
  cert?: string;
  key?: string;
};

const loadPem = (name: string, value: string, header: string): string => {
  if (value.includes(header)) return value;

  let contents: string;
  try {
    contents = readFileSync(value, 'utf8');
  } catch {
    throw new Error(`Invalid ${name}: expected inline PEM or a readable file path`);
  }

  if (!contents.includes(header)) {
    throw new Error(`Invalid ${name}: expected a PEM-encoded value`);
  }
  return contents;
};

const parseSslMode = (databaseUrl: string): string => {
  try {
    return new URL(databaseUrl).searchParams.get('sslmode')?.toLowerCase() ?? '';
  } catch {
    throw new Error('Invalid DATABASE_URL: expected a PostgreSQL connection string');
  }
};

export const resolveDatabaseSslOptions = (
  input: DatabaseSslInput,
): TlsConnectionOptions | undefined => {
  if (!input.databaseUrl) return undefined;

  const sslMode = parseSslMode(input.databaseUrl);
  const isProduction = input.nodeEnv === 'production';

  if (isProduction && sslMode === 'disable') {
    throw new Error('Invalid DATABASE_URL: sslmode=disable is not allowed in production');
  }
  if (sslMode && !['disable', 'require', 'verify-ca', 'verify-full'].includes(sslMode)) {
    throw new Error('Invalid DATABASE_URL: unsupported sslmode');
  }

  if (!isProduction && (sslMode === 'disable' || sslMode === '')) return undefined;

  if ((input.cert && !input.key) || (!input.cert && input.key)) {
    throw new Error('Invalid DATABASE_SSL_CERT/DATABASE_SSL_KEY: both must be set together');
  }

  const options: TlsConnectionOptions = { rejectUnauthorized: true };
  if (input.ca) {
    options.ca = loadPem('DATABASE_SSL_CA', input.ca, '-----BEGIN CERTIFICATE-----');
  }
  if (input.cert && input.key) {
    options.cert = loadPem('DATABASE_SSL_CERT', input.cert, '-----BEGIN CERTIFICATE-----');
    options.key = loadPem('DATABASE_SSL_KEY', input.key, 'PRIVATE KEY-----');
  }
  return options;
};
