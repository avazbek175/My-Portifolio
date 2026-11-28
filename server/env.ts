/**
 * Environment configuration for the CMS backend.
 * Fails closed in production when required configuration is missing.
 */

import type { ConnectionOptions as TlsConnectionOptions } from 'node:tls';
import { resolveDatabaseSslOptions } from './lib/db-ssl';

export type StorageDriver = 'local' | 'vercel-blob';

export const parsePositiveInt = (
  name: string,
  raw: string | undefined,
  fallback: number,
): number => {
  const value = raw?.trim();
  if (!value) return fallback;
  if (!/^\d+$/.test(value)) {
    throw new Error(`Invalid ${name}: expected a positive integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${name}: expected a positive integer`);
  }
  return parsed;
};

const blobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim() || '';

export const parseTelegramAdminIds = (raw: string | undefined): readonly string[] => {
  const value = raw?.trim();
  if (!value) return Object.freeze([]);
  const parts = value.split(',').map((part) => part.trim());
  if (parts.some((part) => !/^[1-9]\d{0,18}$/.test(part))) {
    throw new Error('Invalid TELEGRAM_ADMIN_IDS: expected comma-separated numeric Telegram user IDs');
  }
  return Object.freeze([...new Set(parts)]);
};

const telegramAdminIds = parseTelegramAdminIds(process.env.TELEGRAM_ADMIN_IDS);

const rawStorageDriver = process.env.STORAGE_DRIVER?.trim().toLowerCase();
if (rawStorageDriver && rawStorageDriver !== 'local' && rawStorageDriver !== 'vercel-blob') {
  throw new Error('Invalid STORAGE_DRIVER: expected local or vercel-blob');
}

const storageDriver: StorageDriver =
  (rawStorageDriver as StorageDriver | undefined) ?? (blobToken ? 'vercel-blob' : 'local');

const rawBlobAccess = process.env.BLOB_ACCESS?.trim().toLowerCase() || 'private';
if (rawBlobAccess !== 'private' && rawBlobAccess !== 'public') {
  throw new Error('Invalid BLOB_ACCESS: expected private or public');
}

const rawTrustedProxyHeader = process.env.TRUSTED_PROXY_HEADER?.trim().toLowerCase();
if (rawTrustedProxyHeader && !/^[a-z0-9-]{1,64}$/.test(rawTrustedProxyHeader)) {
  throw new Error('Invalid TRUSTED_PROXY_HEADER');
}

const databaseSsl = resolveDatabaseSslOptions({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
  ca: process.env.DATABASE_SSL_CA?.trim() || undefined,
  cert: process.env.DATABASE_SSL_CERT?.trim() || undefined,
  key: process.env.DATABASE_SSL_KEY?.trim() || undefined,
});

const maxTotalBytes = parsePositiveInt(
  'UPLOAD_MAX_TOTAL_SIZE',
  process.env.UPLOAD_MAX_TOTAL_SIZE,
  32 * 1024 * 1024,
);

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isProduction: process.env.NODE_ENV === 'production',
  isTest: process.env.NODE_ENV === 'test',

  /** Postgres connection string. When absent, an embedded PGlite database is used. */
  databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
  databaseSsl: databaseSsl as TlsConnectionOptions | undefined,
  /** Directory used by the embedded PGlite database (development). */
  pgliteDir:
    process.env.PGLITE_DIR?.trim() || '.data/pglite',

  appUrl: process.env.APP_URL?.trim() || 'http://localhost:5173',
  trustedProxyHeader: rawTrustedProxyHeader,
  cronSecret: process.env.CRON_SECRET?.trim() || undefined,

  storage: {
    driver: storageDriver,
    blobToken: blobToken || undefined,
    blobAccess: rawBlobAccess as 'private' | 'public',
    localDir: process.env.LOCAL_STORAGE_DIR?.trim() || '.data/uploads',
    publicPrefix: process.env.LOCAL_STORAGE_PUBLIC_PREFIX?.trim() || '/api/files',
  },

  uploads: {
    maxFileSizeBytes: parsePositiveInt(
      'UPLOAD_MAX_FILE_SIZE',
      process.env.UPLOAD_MAX_FILE_SIZE,
      8 * 1024 * 1024,
    ),
    maxFilesPerRequest: parsePositiveInt(
      'UPLOAD_MAX_FILES',
      process.env.UPLOAD_MAX_FILES,
      8,
    ),
    maxTotalBytes,
    maxDimension: parsePositiveInt(
      'UPLOAD_MAX_DIMENSION',
      process.env.UPLOAD_MAX_DIMENSION,
      8000,
    ),
    allowedFormats: ['jpeg', 'png', 'webp', 'avif'] as const,
  },

  requests: {
    maxBodyBytes: maxTotalBytes + 1024 * 1024,
  },

  session: {
    /** Idle timeout in seconds. */
    idleTtlSeconds: parsePositiveInt(
      'SESSION_IDLE_TTL',
      process.env.SESSION_IDLE_TTL,
      60 * 60 * 24,
    ),
    /** Absolute timeout in seconds. */
    absoluteTtlSeconds: parsePositiveInt(
      'SESSION_ABSOLUTE_TTL',
      process.env.SESSION_ABSOLUTE_TTL,
      60 * 60 * 24 * 30,
    ),
  },

  rateLimit: {
    loginWindowSeconds: parsePositiveInt(
      'LOGIN_RATE_WINDOW',
      process.env.LOGIN_RATE_WINDOW,
      15 * 60,
    ),
    loginMaxAttempts: parsePositiveInt('LOGIN_RATE_MAX', process.env.LOGIN_RATE_MAX, 8),
    contactWindowSeconds: parsePositiveInt(
      'CONTACT_RATE_WINDOW',
      process.env.CONTACT_RATE_WINDOW,
      10 * 60,
    ),
    contactMaxRequests: parsePositiveInt(
      'CONTACT_RATE_MAX',
      process.env.CONTACT_RATE_MAX,
      5,
    ),
    uploadWindowSeconds: parsePositiveInt(
      'UPLOAD_RATE_WINDOW',
      process.env.UPLOAD_RATE_WINDOW,
      60,
    ),
    uploadMaxRequests: parsePositiveInt(
      'UPLOAD_RATE_MAX',
      process.env.UPLOAD_RATE_MAX,
      30,
    ),
    messageWindowSeconds: parsePositiveInt(
      'MESSAGE_RATE_WINDOW',
      process.env.MESSAGE_RATE_WINDOW,
      60,
    ),
    messageMaxRequests: parsePositiveInt(
      'MESSAGE_RATE_MAX',
      process.env.MESSAGE_RATE_MAX,
      10,
    ),
  },

  messaging: {
    email: {
      provider: process.env.EMAIL_PROVIDER?.trim().toLowerCase() || 'resend',
      apiKey: process.env.EMAIL_PROVIDER_API_KEY?.trim() || undefined,
      apiUrl:
        process.env.EMAIL_PROVIDER_API_URL?.trim() ||
        'https://api.resend.com/emails',
      from: process.env.EMAIL_FROM?.trim() || undefined,
      webhookSecret: process.env.EMAIL_WEBHOOK_SECRET?.trim() || undefined,
    },
    telegram: {
      botToken: process.env.TELEGRAM_BOT_TOKEN?.trim() || undefined,
      botUsername: process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, '') || undefined,
      webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || undefined,
      adminIds: telegramAdminIds,
      apiBaseUrl:
        process.env.TELEGRAM_API_BASE_URL?.trim() || 'https://api.telegram.org',
    },
    sms: {
      provider: process.env.SMS_PROVIDER?.trim().toLowerCase() || 'generic',
      apiKey: process.env.SMS_PROVIDER_API_KEY?.trim() || undefined,
      apiUrl: process.env.SMS_PROVIDER_API_URL?.trim() || undefined,
      from: process.env.SMS_FROM?.trim() || undefined,
      webhookSecret: process.env.SMS_WEBHOOK_SECRET?.trim() || undefined,
    },
    outbox: {
      maxAttempts: parsePositiveInt(
        'OUTBOX_MAX_ATTEMPTS',
        process.env.OUTBOX_MAX_ATTEMPTS,
        5,
      ),
      retryBaseSeconds: parsePositiveInt(
        'OUTBOX_RETRY_BASE_SECONDS',
        process.env.OUTBOX_RETRY_BASE_SECONDS,
        30,
      ),
      claimLeaseSeconds: parsePositiveInt(
        'OUTBOX_CLAIM_LEASE_SECONDS',
        process.env.OUTBOX_CLAIM_LEASE_SECONDS,
        300,
      ),
    },
  },
} as const;

/** Fail closed on missing production configuration. */
export const validateProductionEnv = () => {
  if (!env.isProduction) return;

  const missing: string[] = [];
  if (!env.databaseUrl) missing.push('DATABASE_URL');
  if (env.storage.driver === 'vercel-blob' && !env.storage.blobToken) {
    missing.push('BLOB_READ_WRITE_TOKEN');
  }
  if (env.storage.driver === 'local') missing.push('STORAGE_DRIVER (local storage is not persistent in production)');
  if (env.databaseUrl && env.databaseSsl?.rejectUnauthorized !== true) {
    missing.push('verified DATABASE_SSL configuration');
  }
  if (env.messaging.telegram.botToken && !env.messaging.telegram.apiBaseUrl.startsWith('https://')) {
    missing.push('HTTPS TELEGRAM_API_BASE_URL');
  }
  if (
    env.messaging.telegram.webhookSecret &&
    (env.messaging.telegram.webhookSecret.length < 1 || env.messaging.telegram.webhookSecret.length > 256)
  ) {
    missing.push('TELEGRAM_WEBHOOK_SECRET length 1-256');
  }

  if (missing.length > 0) {
    throw new Error(
      `Invalid production configuration. Missing: ${missing.join(', ')}`,
    );
  }
};

export const sensitiveEnvValues: string[] = [
  env.cronSecret,
  env.storage.blobToken,
  env.messaging.email.apiKey,
  env.messaging.email.webhookSecret,
  env.messaging.telegram.botToken,
  env.messaging.telegram.webhookSecret,
  env.messaging.sms.apiKey,
  env.messaging.sms.webhookSecret,
].filter((value): value is string => Boolean(value));

export type Env = typeof env;
