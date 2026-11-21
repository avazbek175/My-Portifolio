/**
 * Stored file serving.
 *
 * Local uploads and private Vercel Blobs are both streamed back to the browser
 * through this route. Objects use content-addressed, immutable keys.
 */

import { Hono } from 'hono';
import { env } from '../env';
import { notFound, unauthorized } from '../lib/errors';
import { findMediaByStorageKey } from '../services/media.service';
import { getStorage } from '../storage';
import { isSafeStorageKey } from '../storage/keys';
import type { AppEnv } from '../types';

const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};

const contentTypeFor = (key: string): string => {
  const extension = key.split('.').pop()?.toLowerCase() ?? '';
  return CONTENT_TYPES[extension] ?? 'application/octet-stream';
};

export const filesRoutes = new Hono<AppEnv>();

filesRoutes.get('/:key{.+}', async (c) => {
  const key = c.req.param('key');
  if (!isSafeStorageKey(key)) throw notFound('File not found');

  const isPrivateBlob = env.storage.driver === 'vercel-blob' && env.storage.blobAccess === 'private';
  if (isPrivateBlob && !c.get('admin')) {
    throw unauthorized('Authentication required for private media');
  }

  const media = await findMediaByStorageKey(key);
  if (!media) throw notFound('File not found');

  const storage = getStorage();
  if (!storage.read) throw notFound('File not found');

  try {
    const buffer = await storage.read(key);
    const cacheControl =
      env.storage.driver === 'vercel-blob' && env.storage.blobAccess === 'public'
        ? 'public, max-age=31536000, immutable'
        : 'private, no-store';
    return c.body(new Uint8Array(buffer), 200, {
      'Content-Type': media.mimeType || contentTypeFor(key),
      'Cache-Control': cacheControl,
    });
  } catch {
    throw notFound('File not found');
  }
});
