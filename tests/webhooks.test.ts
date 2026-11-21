import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashToken, verifyHmacSignature, verifySharedSecret } from '../server/lib/webhooks';

describe('webhook verification', () => {
  it('accepts a valid HMAC signature', () => {
    const secret = 'test-secret';
    const body = '{"type":"delivered"}';
    const signature = createHmac('sha256', secret).update(body).digest('hex');

    expect(verifyHmacSignature({ secret, body, signature })).toBe(true);
    expect(verifyHmacSignature({ secret, body, signature: `sha256=${signature}` })).toBe(true);
  });

  it('rejects invalid or missing signatures', () => {
    expect(verifyHmacSignature({ secret: 'secret', body: '{}', signature: undefined })).toBe(false);
    expect(verifyHmacSignature({ secret: 'secret', body: '{}', signature: 'bad' })).toBe(false);
    expect(verifyHmacSignature({ secret: undefined, body: '{}', signature: 'bad' })).toBe(false);
  });

  it('verifies shared secrets without leaking token contents', () => {
    expect(verifySharedSecret('telegram-secret', 'telegram-secret')).toBe(true);
    expect(verifySharedSecret('telegram-secret', 'other')).toBe(false);
    expect(hashToken('telegram-secret')).not.toContain('telegram-secret');
  });
});
