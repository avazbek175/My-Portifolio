/**
 * Public API routes: published content + contact form.
 */

import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { z } from 'zod';
import { env } from '../env';
import { getClientIp } from '../lib/http';
import { badRequest, notFound } from '../lib/errors';
import { parseJson } from '../lib/validation';
import { getPublicContent } from '../services/public.service';
import { getPublishedProjectBySlug } from '../services/projects.service';
import { createContactConversation } from '../services/conversations.service';
import { consumeRateLimit } from '../services/rateLimit.service';
import { recordAudit } from '../services/audit.service';
import { emailSchema } from '../services/password';
import type { AppEnv } from '../types';

const contactSchema = z
  .object({
    name: z.string().trim().min(2, 'Please enter your name').max(120),
    email: emailSchema,
    subject: z.string().trim().min(2, 'Please add a subject').max(160),
    message: z.string().trim().min(10, 'Message is too short').max(5000),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9][0-9\s()-]{6,20}$/, 'Please enter a valid phone number')
      .optional(),
    smsConsent: z.boolean().optional().default(false),
  })
  .refine((value) => !value.smsConsent || Boolean(value.phone), {
    message: 'A phone number is required for SMS updates',
    path: ['phone'],
  });

export const publicRoutes = new Hono<AppEnv>();

publicRoutes.get('/content', async (c) => {
  const content = await getPublicContent();
  return c.json(content);
});

publicRoutes.get('/projects', async (c) => {
  const content = await getPublicContent();
  return c.json({ items: content.projects });
});

publicRoutes.get('/projects/:slug', async (c) => {
  const slug = c.req.param('slug');
  const project = await getPublishedProjectBySlug(slug);
  if (!project) throw notFound('Project not found');
  return c.json(project);
});

publicRoutes.post('/contact', async (c) => {
  const ip = getClientIp(c);
  await consumeRateLimit(
    'contact:ip',
    ip,
    env.rateLimit.contactMaxRequests,
    env.rateLimit.contactWindowSeconds,
  );

  const payload = await parseJson(c, contactSchema);
  await consumeRateLimit(
    'contact:email',
    payload.email,
    env.rateLimit.contactMaxRequests,
    env.rateLimit.contactWindowSeconds,
  );

  const rawIdempotencyKey = c.req.header('x-idempotency-key')?.trim();
  if (rawIdempotencyKey && (rawIdempotencyKey.length < 8 || rawIdempotencyKey.length > 160)) {
    throw badRequest('Invalid idempotency key');
  }

  const conversation = await createContactConversation({
    name: payload.name,
    email: payload.email,
    subject: payload.subject,
    body: payload.message,
    ip,
    phone: payload.phone ?? null,
    smsConsent: payload.smsConsent,
    idempotencyKey: rawIdempotencyKey ?? randomUUID(),
  });

  await recordAudit({
    action: conversation.duplicate ? 'message.duplicate' : 'message.received',
    entityType: 'conversation',
    entityId: conversation.conversationId,
    metadata: {
      email: payload.email,
      smsConsent: payload.smsConsent,
      duplicate: conversation.duplicate,
    },
    ip,
  });

  return c.json({ ok: true, id: conversation.messageId || conversation.conversationId }, 201);
});
