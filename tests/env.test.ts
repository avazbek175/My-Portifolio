import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parsePositiveInt } from '../server/env';

describe('environment parsing', () => {
  it('parses positive integers', () => {
    expect(parsePositiveInt('TEST_VALUE', '42', 8)).toBe(42);
    expect(parsePositiveInt('TEST_VALUE', undefined, 8)).toBe(8);
    expect(parsePositiveInt('TEST_VALUE', '', 8)).toBe(8);
  });

  it.each(['0', '-1', '2.5', 'abc', '1e3'])('rejects invalid numeric value %s', (raw) => {
    expect(() => parsePositiveInt('TEST_VALUE', raw, 8)).toThrow('Invalid TEST_VALUE');
  });

  it('documents the rate-limit names that the application reads', () => {
    const example = readFileSync(resolve(process.cwd(), '.env.example'), 'utf8');
    for (const name of [
      'LOGIN_RATE_MAX',
      'LOGIN_RATE_WINDOW',
      'CONTACT_RATE_MAX',
      'CONTACT_RATE_WINDOW',
      'UPLOAD_RATE_MAX',
      'UPLOAD_RATE_WINDOW',
    ]) {
      expect(example).toContain(`${name}=`);
    }
    for (const name of [
      'LOGIN_MAX_ATTEMPTS',
      'LOGIN_WINDOW_SECONDS',
      'CONTACT_MAX_REQUESTS',
      'CONTACT_WINDOW_SECONDS',
      'UPLOAD_MAX_REQUESTS',
      'UPLOAD_WINDOW_SECONDS',
    ]) {
      expect(example).not.toContain(name);
    }
  });
});
