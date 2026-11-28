import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { env } from '../env';
import { badRequest, notFound } from '../lib/errors';
import { getClientIp } from '../lib/http';
import { verifySharedSecret } from '../lib/webhooks';
import { parseJson, parseQuery } from '../lib/validation';
import { recordAudit } from '../services/audit.service';
import {
  createNote,
  createReply,
  createTelegramToken,
  getAttachment,
  getConversation,
  getConversationStats,
  listContacts,
  listConversations,
  updateConversation,
} from '../services/conversations.service';
import {
  getIntegrationStatuses,
  processOutbox,
  type MessageChannel,
} from '../services/messaging';
import { consumeRateLimit } from '../services/rateLimit.service';
import { getStorage } from '../storage';
import type { AppEnv } from '../types';

const channelSchema = z.enum(['email', 'telegram', 'sms']);
const statusSchema = z.enum(['open', 'pending', 'archived']);
const sourceChannelSchema = z.enum(['web', 'email', 'telegram', 'sms']);

const listQuerySchema = z.object({
  status: statusSchema.optional(),
  channel: sourceChannelSchema.optional(),
  unread: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => (value === undefined ? undefined : value === 'true')),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

const replySchema = z.object({
  channel: channelSchema,
  body: z.string().trim().min(1).max(5000),
  idempotencyKey: z.string().trim().min(8).max(160),
  attachmentMediaIds: z.array(z.string().uuid()).max(8).optional(),
});

const noteSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

const updateSchema = z.object({
  status: statusSchema.optional(),
  unread: z.boolean().optional(),
});

export const conversationsRoutes = new Hono<AppEnv>();

conversationsRoutes.get('/stats', async (c) => c.json(await getConversationStats()));

conversationsRoutes.get('/contacts', async (c) => c.json({ items: await listContacts() }));

conversationsRoutes.get('/integrations', async (c) =>
  c.json({ items: await getIntegrationStatuses() }),
);

conversationsRoutes.post('/outbox/process', async (c) => {
  const result = await processOutbox(20);
  return c.json({ ok: true, ...result });
});

conversationsRoutes.get('/', async (c) => {
  const query = parseQuery(c, listQuerySchema);
  return c.json(await listConversations(query));
});

conversationsRoutes.get('/:id', async (c) => {
  const conversation = await getConversation(c.req.param('id'));
  if (!conversation) throw notFound('Conversation not found');
  return c.json(conversation);
});

conversationsRoutes.patch('/:id', async (c) => {
  const session = c.get('session')!;
  const id = c.req.param('id');
  const input = await parseJson(c, updateSchema);
  if (input.status === undefined && input.unread === undefined) {
    throw badRequest('No conversation changes provided');
  }

  const conversation = await updateConversation(id, {
    ...input,
    markReadAdminId: input.unread === false ? session.admin.id : undefined,
  });
  await recordAudit({
    adminId: session.admin.id,
    adminEmail: session.admin.email,
    action: 'conversation.updated',
    entityType: 'conversation',
    entityId: id,
    metadata: input,
    ip: getClientIp(c),
  });
  return c.json(conversation);
});

conversationsRoutes.post('/:id/messages', async (c) => {
  const session = c.get('session')!;
  const id = c.req.param('id');
  const input = await parseJson(c, replySchema);

  await consumeRateLimit(
    'message:reply',
    session.admin.id,
    env.rateLimit.messageMaxRequests,
    env.rateLimit.messageWindowSeconds,
  );

  const result = await createReply({
    conversationId: id,
    channel: input.channel as MessageChannel,
    body: input.body,
    idempotencyKey: `reply:${input.idempotencyKey}`,
    adminId: session.admin.id,
    adminName: session.admin.email,
    attachmentMediaIds: input.attachmentMediaIds,
  });

  await recordAudit({
    adminId: session.admin.id,
    adminEmail: session.admin.email,
    action: 'conversation.reply.created',
    entityType: 'conversation',
    entityId: id,
    metadata: {
      messageId: result.message.id,
      channel: input.channel,
      deliveryStatus: result.deliveryStatus,
      error: result.error,
      attachments: input.attachmentMediaIds?.length ?? 0,
    },
    ip: getClientIp(c),
  });

  return c.json(result, 201);
});

conversationsRoutes.post('/:id/notes', async (c) => {
  const session = c.get('session')!;
  const id = c.req.param('id');
  const input = await parseJson(c, noteSchema);
  const conversation = await getConversation(id);
  if (!conversation) throw notFound('Conversation not found');

  const note = await createNote({
    conversationId: id,
    adminId: session.admin.id,
    adminEmail: session.admin.email,
    body: input.body,
  });
  await recordAudit({
    adminId: session.admin.id,
    adminEmail: session.admin.email,
    action: 'conversation.note.created',
    entityType: 'conversation',
    entityId: id,
    metadata: { noteId: note.id },
    ip: getClientIp(c),
  });
  return c.json(note, 201);
});

conversationsRoutes.post('/:id/telegram-token', async (c) => {
  const session = c.get('session')!;
  const id = c.req.param('id');
  const conversation = await getConversation(id);
  if (!conversation) throw notFound('Conversation not found');

  const result = await createTelegramToken({
    conversationId: id,
    visitorEmail: conversation.visitorEmail,
  });
  await recordAudit({
    adminId: session.admin.id,
    adminEmail: session.admin.email,
    action: 'conversation.telegram_token.created',
    entityType: 'conversation',
    entityId: id,
    metadata: { expiresAt: result.expiresAt },
    ip: getClientIp(c),
  });
  return c.json(result, 201);
});

conversationsRoutes.get('/:id/attachments/:attachmentId', async (c) => {
  const record = await getAttachment(c.req.param('id'), c.req.param('attachmentId'));
  if (!record) throw notFound('Attachment not found');

  const storage = getStorage();
  if (!storage.read) throw badRequest('Attachment downloads are not supported by this storage driver');
  const buffer = await storage.read(record.storageKey);
  const filename = record.filename.replace(/["\r\n]/g, '_');
  return new Response(new Uint8Array(buffer), {
    headers: {
      'content-type': record.mimeType || 'application/octet-stream',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
    },
  });
});

export const outboxRoutes = new Hono<AppEnv>();

const runCronOutbox = async (c: Parameters<Parameters<typeof outboxRoutes.on>[2]>[0]) => {
  const secret = env.cronSecret || process.env.CRON_SECRET?.trim() || undefined;
  if (!secret) return c.json({ ok: false, error: 'cron_not_configured' }, 503);

  const header = c.req.header('authorization') ?? '';
  const provided = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!verifySharedSecret(secret, provided)) {
    return c.json({ ok: false, error: 'unauthorized' }, 401);
  }

  const result = await processOutbox(20);
  return c.json({ ok: true, ...result });
};

outboxRoutes.on(['GET', 'POST'], '/', runCronOutbox);

export const processOutboxManually = async (): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
}> => {
  const result = await processOutbox(20);
  return { processed: result.processed, succeeded: result.succeeded, failed: result.failed };
};

export const newReplyIdempotencyKey = (): string => randomUUID();
