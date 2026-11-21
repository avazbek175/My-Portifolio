import { badRequest } from './errors';

export type UrlValidationOptions = {
  allowHttp?: boolean;
  allowPlainToken?: boolean;
};

const hasControlChars = (value: string): boolean =>
  Array.from(value).some((char) => {
    const code = char.charCodeAt(0);
    return code <= 31 || code === 127;
  });
const PLAIN_TOKEN = /^[a-z0-9][a-z0-9._-]*$/i;
const MAILTO = /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i;
const TEL = /^tel:\+?[0-9][0-9\s().-]{3,24}$/i;
const BASE = 'https://cms.invalid';
const URL_LIKE_KEYS = new Set([
  'href',
  'link',
  'links',
  'url',
  'urls',
  'coverurl',
  'gallery',
  'repo',
  'repourl',
  'live',
  'liveurl',
  'image',
  'images',
  'icon',
  'logo',
  'avatar',
  'ogimage',
  'website',
  'github',
  'linkedin',
  'twitter',
  'instagram',
  'facebook',
  'youtube',
  'social',
]);

const isSafeHttpUrl = (value: string, allowHttp: boolean): boolean => {
  try {
    const parsed = new URL(value);
    const expected = allowHttp ? ['https:', 'http:'] : ['https:'];
    return (
      expected.includes(parsed.protocol) &&
      Boolean(parsed.hostname) &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
};

const isSafeRelativeUrl = (value: string): boolean => {
  if (value.includes('..') || value.includes('<') || value.includes('>')) return false;
  try {
    const parsed = new URL(value, BASE);
    return parsed.origin === BASE && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
};

export const isSafeCmsUrl = (raw: string, options: UrlValidationOptions = {}): boolean => {
  if (typeof raw !== 'string') return false;
  const value = raw.trim();
  if (!value || value.length > 1000 || hasControlChars(value) || value.includes('\\')) {
    return false;
  }

  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(value);
  if (schemeMatch) {
    const scheme = schemeMatch[1]!.toLowerCase();
    if (scheme === 'https') return isSafeHttpUrl(value, false);
    if (scheme === 'http') return options.allowHttp === true && isSafeHttpUrl(value, true);
    if (scheme === 'mailto') return MAILTO.test(value);
    if (scheme === 'tel') return TEL.test(value);
    return false;
  }

  if (value.startsWith('//')) return false;
  if (value.startsWith('/') || value.startsWith('#') || value.startsWith('?')) {
    return isSafeRelativeUrl(value);
  }
  if (options.allowPlainToken && PLAIN_TOKEN.test(value)) return true;
  return isSafeRelativeUrl(value);
};

export const normalizeCmsUrl = (
  raw: string,
  options: UrlValidationOptions = {},
): string => {
  if (!isSafeCmsUrl(raw, options)) throw badRequest('Invalid URL');
  return raw.trim();
};

const isUrlLikeValue = (key: string, value: string): boolean => {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (URL_LIKE_KEYS.has(key.toLowerCase())) return true;
  return (
    /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('?')
  );
};

export const assertSafeUrlLikeValues = (value: unknown): void => {
  const walk = (node: unknown, key: string): void => {
    if (typeof node === 'string') {
      if (isUrlLikeValue(key, node) && !isSafeCmsUrl(node, { allowPlainToken: true })) {
        throw badRequest(`Invalid URL in field: ${key}`);
      }
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((entry) => walk(entry, key));
      return;
    }
    if (node && typeof node === 'object') {
      for (const [childKey, childValue] of Object.entries(node)) {
        walk(childValue, childKey);
      }
    }
  };
  walk(value, '');
};

export const sanitizeUrlLikeValues = (value: unknown, fallback = '#'): unknown => {
  const walk = (node: unknown, key: string): unknown => {
    if (typeof node === 'string') {
      if (!isUrlLikeValue(key, node)) return node;
      return isSafeCmsUrl(node, { allowPlainToken: true }) ? node.trim() : fallback;
    }
    if (Array.isArray(node)) return node.map((entry) => walk(entry, key));
    if (node && typeof node === 'object') {
      return Object.fromEntries(
        Object.entries(node).map(([childKey, childValue]) => [childKey, walk(childValue, childKey)]),
      );
    }
    return node;
  };
  return walk(value, '');
};
