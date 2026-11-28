import { createHash } from 'node:crypto';
import { Hono } from 'hono';
import { env, sensitiveEnvValues } from '../env';
import { recordAudit } from '../services/audit.service';
import {
  addTelegramInbound,
  connectTelegram,
} from '../services/conversations.service';
import {
  applyProviderDeliveryEvent,
  recordProviderEvent,
} from '../services/messaging';
import {
  handleTelegramAdminCallback,
  handleTelegramAdminCommand,
  isTelegramAdmin,
  parseTelegramCommand,
  sendTelegramAdminMenu,
} from '../services/telegram-admin.service';
import {
  redactSecrets,
  verifyHmacSignature,
  verifySharedSecret,
} from '../lib/webhooks';
import type { AppEnv } from '../types';

const parseBody = (raw: string): Record<string, unknown> => {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
};

const stringValue = (...values: unknown[]): string | null => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number') return String(value);
  }
  return null;
};

const nested = (value: unknown, key: string): unknown =>
  value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;

export const webhookRoutes = new Hono<AppEnv>();

webhookRoutes.post('/email', async (c) => {
  const secret = env.messaging.email.webhookSecret;
  if (!secret) return c.json({ ok: false, error: 'webhook_not_configured' }, 503);
  const raw = await c.req.text();
  const signature =
    c.req.header('x-webhook-signature') ?? c.req.header('x-signature') ?? undefined;
  if (!verifyHmacSignature({ secret, body: raw, signature })) {
    return c.json({ ok: false, error: 'invalid_signature' }, 401);
  }

  const body = parseBody(raw);
  const data = nested(body, 'data') ?? body;
  const eventId =
    stringValue(nested(body, 'id'), nested(data, 'id'), nested(data, 'message_id')) ??
    createHash('sha256').update(raw).digest('hex');
  const eventType =
    stringValue(nested(body, 'type'), nested(data, 'type'), nested(data, 'event')) ?? 'unknown';
  const providerMessageId = stringValue(
    nested(data, 'message_id'),
    nested(data, 'provider_message_id'),
    nested(data, 'id'),
  );

  const recorded = await recordProviderEvent({
    id: `email:${eventId}`,
    provider: 'email',
    eventType,
    payload: body,
  });
  if (!recorded) return c.json({ ok: true, ignored: true });

  const applied = await applyProviderDeliveryEvent({
    provider: 'email',
    eventType,
    providerMessageId,
  });
  return c.json({ ok: true, applied });
});

webhookRoutes.post('/sms', async (c) => {
  const secret = env.messaging.sms.webhookSecret;
  if (!secret) return c.json({ ok: false, error: 'webhook_not_configured' }, 503);
  const raw = await c.req.text();
  const signature =
    c.req.header('x-webhook-signature') ?? c.req.header('x-signature') ?? undefined;
  if (!verifyHmacSignature({ secret, body: raw, signature })) {
    return c.json({ ok: false, error: 'invalid_signature' }, 401);
  }

  const body = parseBody(raw);
  const eventId =
    stringValue(body.MessageSid, body.message_id, body.id, nested(body, 'id')) ??
    createHash('sha256').update(raw).digest('hex');
  const eventType =
    stringValue(body.SmsStatus, body.status, body.event, nested(body, 'type')) ?? 'unknown';
  const providerMessageId = stringValue(body.MessageSid, body.message_id, body.id);

  const recorded = await recordProviderEvent({
    id: `sms:${eventId}`,
    provider: 'sms',
    eventType,
    payload: body,
  });
  if (!recorded) return c.json({ ok: true, ignored: true });

  const applied = await applyProviderDeliveryEvent({
    provider: 'sms',
    eventType,
    providerMessageId,
  });
  return c.json({ ok: true, applied });
});

webhookRoutes.post('/telegram', async (c) => {
  const secret = env.messaging.telegram.webhookSecret;
  if (!secret) return c.json({ ok: false, error: 'webhook_not_configured' }, 503);
  if (!verifySharedSecret(secret, c.req.header('x-telegram-bot-api-secret-token'))) {
    return c.json({ ok: false, error: 'invalid_signature' }, 401);
  }

  const raw = await c.req.text();
  const body = parseBody(raw);
  const updateId = stringValue(body.update_id);
  const fallbackEventId = updateId ?? createHash('sha256').update(raw).digest('hex');

  const callbackQuery = nested(body, 'callback_query');
  if (callbackQuery) {
    const callbackId = stringValue(nested(callbackQuery, 'id')) ?? fallbackEventId;
    const callbackRecorded = await recordProviderEvent({
      id: `telegram:callback:${callbackId}`,
      provider: 'telegram',
      eventType: 'callback_query',
      payload: body,
    });
    if (!callbackRecorded) return c.json({ ok: true, ignored: true });

    const callbackMessage = nested(callbackQuery, 'message');
    const result = await handleTelegramAdminCallback({
      callbackId,
      data: stringValue(nested(callbackQuery, 'data')),
      chatId: stringValue(nested(nested(callbackMessage, 'chat'), 'id')),
      fromId: stringValue(nested(nested(callbackQuery, 'from'), 'id')),
    });
    return c.json({ ok: true, ...result });
  }

  const message = nested(body, 'message') ?? nested(body, 'edited_message');
  const text = stringValue(nested(message, 'text'), nested(message, 'caption'));
  const chat = nested(message, 'chat');
  const chatId = stringValue(nested(chat, 'id'));
  const providerMessageId = stringValue(nested(message, 'message_id'));
  const eventId = updateId ?? providerMessageId ?? fallbackEventId;

  const recorded = await recordProviderEvent({
    id: `telegram:${eventId}`,
    provider: 'telegram',
    eventType: text ? 'message' : 'update',
    payload: body,
  });
  if (!recorded || !text || !chatId) return c.json({ ok: true, ignored: true });

  const sender = nested(message, 'from');
  const senderId = stringValue(nested(sender, 'id'));
  const admin = isTelegramAdmin(senderId);
  const senderName =
    stringValue(nested(sender, 'first_name'), nested(sender, 'username')) ?? 'Telegram visitor';
  const startMatch = text.match(/\/start(?:@\S+)?\s+([A-Za-z0-9_-]{20,200})/);
  if (startMatch?.[1]) {
    const connection = await connectTelegram(startMatch[1], chatId, senderName);
    recordAudit({
      action: 'conversation.telegram.connected',
      entityType: 'conversation',
      entityId: connection.conversationId,
      metadata: { chatId },
    }).catch((error) => {
      console.error('[webhooks] telegram audit failed', {
        message: redactSecrets(
          error instanceof Error ? error.message : String(error),
          sensitiveEnvValues,
        ),
      });
    });
    if (admin) await sendTelegramAdminMenu(chatId);
    return c.json({ ok: true, connected: true, admin });
  }

  const command = parseTelegramCommand(text);
  if (command) {
    const result = await handleTelegramAdminCommand({ text, chatId, fromId: senderId });
    return c.json({ ok: true, ...result, command: command.name });
  }

  const handled = await addTelegramInbound({
    chatId,
    body: text.slice(0, 5000),
    senderName,
    providerMessageId: providerMessageId ?? undefined,
  });
  return c.json({ ok: true, handled });
});
