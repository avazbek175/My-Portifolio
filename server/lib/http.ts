/**
 * HTTP helpers.
 */

import type { Context } from 'hono';
import { env } from '../env';

const normalizeIp = (value: string): string | null => {
  const first = value.split(',')[0]?.trim() ?? '';
  if (!first) return null;
  const candidate = first.startsWith('[')
    ? first.slice(1, first.indexOf(']'))
    : first.includes('.') && first.includes(':')
      ? first.split(':')[0]!
      : first;
  return /^[0-9a-f:.]{1,64}$/i.test(candidate ?? '') ? candidate! : null;
};

/** Client IP extraction from platform-controlled headers only. */
export const getClientIp = (c: Context): string => {
  const names = [
    ...(env.trustedProxyHeader ? [env.trustedProxyHeader] : []),
    'x-vercel-forwarded-for',
    'x-real-ip',
    'cf-connecting-ip',
  ];

  for (const name of names) {
    const value = c.req.header(name);
    if (!value) continue;
    const ip = normalizeIp(value);
    if (ip) return ip;
  }
  return 'unknown';
};

export const getUserAgent = (c: Context): string =>
  c.req.header('user-agent')?.slice(0, 512) ?? 'unknown';

/** Parse a positive integer query param with bounds. */
export const intParam = (
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number => {
  const parsed = Number.parseInt(value ?? '', 10);
  if (Number.isNaN(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
};
