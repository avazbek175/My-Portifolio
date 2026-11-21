import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app';
import { getDb } from '../server/db';
import { localStorage } from '../server/storage/local';

const app = createApp();
const base = 'http://localhost';

const registerMedia = async (key: string) => {
  await localStorage.put({
    key,
    body: Buffer.from('image-bytes'),
    contentType: 'image/png',
  });
  const db = await getDb();
  await db.query(
    `insert into media
       (id, storage_key, url, filename, mime_type, size_bytes, width, height, format)
     values ($1, $2, $3, 'image.png', 'image/png', 11, 1, 1, 'png')`,
    [randomUUID(), key, `/api/files/${key}`],
  );
};

describe('stored file serving', () => {
  it('serves a registered local media key without public immutable caching', async () => {
    const key = `media/2026/01/${randomUUID()}.png`;
    await registerMedia(key);

    const response = await app.request(`${base}/api/files/${key}`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('image-bytes');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('rejects unregistered storage keys', async () => {
    const key = `media/2026/01/${randomUUID()}.png`;
    const response = await app.request(`${base}/api/files/${key}`);
    expect(response.status).toBe(404);
  });

  it('rejects traversal and arbitrary paths', async () => {
    for (const path of [
      '/api/files/media/2026/01/../../etc/passwd',
      '/api/files/secret/key.png',
      '/api/files/%2e%2e%2fsecret.png',
    ]) {
      const response = await app.request(`${base}${path}`);
      expect(response.status).toBe(404);
    }
  });
});
