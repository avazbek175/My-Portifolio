import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const safeEqual = (left: string, right: string): boolean => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
};

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

export const verifyHmacSignature = ({
  secret,
  body,
  signature,
  algorithm = 'sha256',
}: {
  secret: string | undefined;
  body: string;
  signature: string | undefined;
  algorithm?: 'sha256' | 'sha512';
}): boolean => {
  if (!secret || !signature) return false;
  const expected = createHmac(algorithm, secret).update(body).digest('hex');
  const normalized = signature.trim().replace(/^sha256=/i, '').replace(/^sha512=/i, '');
  return safeEqual(expected.toLowerCase(), normalized.toLowerCase());
};

export const verifySharedSecret = (
  expected: string | undefined,
  provided: string | undefined,
): boolean => {
  if (!expected || !provided) return false;
  return safeEqual(expected, provided);
};

const REDACTED = '[REDACTED]';

export const redactSecrets = (
  value: string,
  secrets: Array<string | undefined> = [],
): string => {
  let output = value;
  for (const secret of secrets) {
    if (secret) output = output.split(secret).join(REDACTED);
  }
  return output
    .replace(/\/bot[^/\s?"']+/gi, `/bot${REDACTED}`)
    .replace(/(authorization\s*[:=]\s*bearer\s+)[^\s"',]+/gi, `$1${REDACTED}`)
    .replace(/(secret_token\s*[:=]\s*)[^\s"',]+/gi, `$1${REDACTED}`);
};
