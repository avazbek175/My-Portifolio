import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { getDb } from '../server/db';
import {
  createContactConversation,
  createReply,
  getConversation,
  updateConversation,
} from '../server/services/conversations.service';
import { processOutbox, recordProviderEvent } from '../server/services/messaging';

const contactInput = (idempotencyKey: string) => ({
  name: 'Ada Visitor',
  email: 'ada@example.com',
  subject: 'Website project',
  body: 'I would like to discuss a new portfolio website.',
  ip: '127.0.0.1',
  idempotencyKey,
});

const queueEmail = async (conversationId: string, key: string) => {
  const db = await getDb();
  const messageId = randomUUID();
  const outboxId = randomUUID();
  await db.query(
    `insert into chat_messages (
       id, conversation_id, direction, sender_type, sender_name, body, channel,
       provider, delivery_status, idempotency_key
     )
     values ($1,$2,'outbound','admin','admin@example.com','Queued reply','email','email','pending',$3)`,
    [messageId, conversationId, `message-${key}`],
  );
  await db.query(
    `insert into message_deliveries (id, message_id, channel, provider, status)
     values ($1,$2,'email','email','pending')`,
    [randomUUID(), messageId],
  );
  await db.query(
    `insert into message_outbox (id, message_id, channel, provider, payload, idempotency_key)
     values ($1,$2,'email','email',$3,$4)`,
    [
      outboxId,
      messageId,
      JSON.stringify({ to: 'ada@example.com', body: 'Queued reply' }),
      `outbox-${key}`,
    ],
  );
  return { messageId, outboxId };
};

describe('conversation CRM', () => {
  it('creates a conversation and preserves the legacy message', async () => {
    const result = await createContactConversation(contactInput(`contact-${randomUUID()}`));
    const db = await getDb();

    expect(result.duplicate).toBe(false);
    expect(result.conversationId).toBeTruthy();
    expect(result.messageId).toBeTruthy();

    const storedMessage = await db.query<{ id: string }>(
      'select id from chat_messages where id = $1',
      [result.messageId],
    );
    const detail = await getConversation(result.conversationId);
    expect(storedMessage).toHaveLength(1);
    expect(detail?.messages).toHaveLength(1);
    expect(detail?.messages[0]?.deliveryStatus).toBe('sent');
  });

  it('does not duplicate a contact submission for the same idempotency key', async () => {
    const key = `contact-${randomUUID()}`;
    const first = await createContactConversation(contactInput(key));
    const second = await createContactConversation(contactInput(key));
    const db = await getDb();

    expect(second.duplicate).toBe(true);
    expect(second.conversationId).toBe(first.conversationId);

    const messages = await db.query<{ count: string }>(
      "select count(*)::text as count from messages where email = 'ada@example.com' and subject = 'Website project'",
    );
    expect(Number(messages[0]?.count)).toBe(1);
  });

  it('records an honest failed delivery when a channel is unavailable', async () => {
    const conversation = await createContactConversation(contactInput(`contact-${randomUUID()}`));
    const result = await createReply({
      conversationId: conversation.conversationId,
      channel: 'telegram',
      body: 'This should not be sent without a connected chat.',
      idempotencyKey: `reply-${randomUUID()}`,
      adminId: randomUUID(),
      adminName: 'admin@example.com',
    });
    const db = await getDb();
    const outbox = await db.query<{ count: string }>(
      'select count(*)::text as count from message_outbox where message_id = $1',
      [result.message.id],
    );

    expect(result.deliveryStatus).toBe('failed');
    expect(result.error).toBeTruthy();
    expect(Number(outbox[0]?.count)).toBe(0);
  });

  it('sends queued messages through an adapter and updates delivery state', async () => {
    const conversation = await createContactConversation(contactInput(`contact-${randomUUID()}`));
    const db = await getDb();
    const messageId = randomUUID();
    const outboxId = randomUUID();

    await db.query(
      `insert into chat_messages (
         id, conversation_id, direction, sender_type, sender_name, body, channel,
         provider, delivery_status, idempotency_key
       )
       values ($1,$2,'outbound','admin','admin@example.com','Queued reply','email','email','pending',$3)`,
      [messageId, conversation.conversationId, `outbox-${randomUUID()}`],
    );
    await db.query(
      `insert into message_deliveries (id, message_id, channel, provider, status)
       values ($1,$2,'email','email','pending')`,
      [randomUUID(), messageId],
    );
    await db.query(
      `insert into message_outbox (id, message_id, channel, provider, payload, idempotency_key)
       values ($1,$2,'email','email',$3,$4)`,
      [
        outboxId,
        messageId,
        JSON.stringify({ to: 'ada@example.com', body: 'Queued reply' }),
        `outbox-${randomUUID()}`,
      ],
    );

    const result = await processOutbox(10, {
      email: {
        name: 'test-email',
        send: async () => ({ ok: true, providerMessageId: 'provider-message-1' }),
      },
    });

    const outbox = await db.query<{ status: string; provider_message_id: string | null }>(
      'select status, provider_message_id from message_outbox where id = $1',
      [outboxId],
    );
    const message = await db.query<{ delivery_status: string; provider_message_id: string | null }>(
      'select delivery_status, provider_message_id from chat_messages where id = $1',
      [messageId],
    );

    expect(result.succeeded).toBe(1);
    expect(outbox[0]?.status).toBe('sent');
    expect(outbox[0]?.provider_message_id).toBe('provider-message-1');
    expect(message[0]?.delivery_status).toBe('sent');
    expect(message[0]?.provider_message_id).toBe('provider-message-1');
  });

  it('keeps one conversation when identical contact submissions race', async () => {
    const key = `contact-race-${randomUUID()}`;
    const results = await Promise.all([
      createContactConversation(contactInput(key)),
      createContactConversation(contactInput(key)),
    ]);
    const db = await getDb();

    expect(results.filter((item) => !item.duplicate)).toHaveLength(1);
    expect(new Set(results.map((item) => item.conversationId)).size).toBe(1);
    expect(new Set(results.map((item) => item.messageId)).size).toBe(1);

    const count = await db.query<{ count: string }>(
      'select count(*)::text as count from messages where email = $1',
      ['ada@example.com'],
    );
    expect(Number(count[0]?.count)).toBe(1);
  });

  it('keeps one reply when identical reply requests race', async () => {
    const conversation = await createContactConversation(contactInput(`contact-${randomUUID()}`));
    const key = `reply-race-${randomUUID()}`;
    const results = await Promise.all([
      createReply({
        conversationId: conversation.conversationId,
        channel: 'email',
        body: 'Racing reply',
        idempotencyKey: key,
        adminId: randomUUID(),
        adminName: 'admin@example.com',
      }),
      createReply({
        conversationId: conversation.conversationId,
        channel: 'email',
        body: 'Racing reply',
        idempotencyKey: key,
        adminId: randomUUID(),
        adminName: 'admin@example.com',
      }),
    ]);
    const db = await getDb();
    const rows = await db.query<{ count: string }>(
      'select count(*)::text as count from chat_messages where idempotency_key = $1',
      [key],
    );

    expect(new Set(results.map((item) => item.message.id)).size).toBe(1);
    expect(Number(rows[0]?.count)).toBe(1);
  });

  it('returns the updated conversation after changing status and marking it read', async () => {
    const conversation = await createContactConversation(contactInput(`contact-${randomUUID()}`));
    const updated = await updateConversation(conversation.conversationId, {
      status: 'pending',
      unread: false,
    });

    expect(updated.unread).toBe(false);
    expect(updated.status).toBe('pending');
    const detail = await getConversation(conversation.conversationId);
    expect(detail?.unread).toBe(false);
    expect(detail?.status).toBe('pending');
  });

  it('does not send the same outbox row twice under concurrent workers', async () => {
    const conversation = await createContactConversation(contactInput(`contact-${randomUUID()}`));
    await queueEmail(conversation.conversationId, 'worker-1');
    await queueEmail(conversation.conversationId, 'worker-2');

    const calls = new Map<string, number>();
    const adapter = {
      name: 'counting-email',
      send: async ({ idempotencyKey }: { idempotencyKey: string }) => {
        calls.set(idempotencyKey, (calls.get(idempotencyKey) ?? 0) + 1);
        await new Promise((resolve) => setTimeout(resolve, 25));
        return { ok: true as const, providerMessageId: `provider-${idempotencyKey}` };
      },
    };

    const [first, second] = await Promise.all([
      processOutbox(10, { email: adapter }),
      processOutbox(10, { email: adapter }),
    ]);

    expect(first.succeeded + second.succeeded).toBe(2);
    expect(calls.size).toBe(2);
    expect([...calls.values()].every((count) => count === 1)).toBe(true);
  });

  it('reclaims an outbox row after its processing lease expires', async () => {
    const conversation = await createContactConversation(contactInput(`contact-${randomUUID()}`));
    const { messageId, outboxId } = await queueEmail(conversation.conversationId, 'expired-lease');
    const db = await getDb();
    await db.query(
      `update message_outbox
       set status = 'processing', processing_started_at = now() - interval '10 minutes',
           next_attempt_at = now() - interval '1 minute'
       where id = $1`,
      [outboxId],
    );

    let sends = 0;
    const result = await processOutbox(10, {
      email: {
        name: 'recovery-email',
        send: async () => {
          sends += 1;
          return { ok: true as const, providerMessageId: 'recovered-message' };
        },
      },
    });

    const row = await db.query<{
      status: string;
      processing_started_at: string | null;
      provider_message_id: string | null;
    }>(
      'select status, processing_started_at, provider_message_id from message_outbox where id = $1',
      [outboxId],
    );
    const message = await db.query<{ delivery_status: string }>(
      'select delivery_status from chat_messages where id = $1',
      [messageId],
    );

    expect(result.succeeded).toBe(1);
    expect(sends).toBe(1);
    expect(row[0]?.status).toBe('sent');
    expect(row[0]?.processing_started_at).toBeNull();
    expect(row[0]?.provider_message_id).toBe('recovered-message');
    expect(message[0]?.delivery_status).toBe('sent');
  });

  it('does not steal an active lease but recovers the row after expiry', async () => {
    const conversation = await createContactConversation(contactInput(`contact-${randomUUID()}`));
    const { outboxId } = await queueEmail(conversation.conversationId, 'active-lease');
    const db = await getDb();
    await db.query(
      `update message_outbox
       set status = 'processing', processing_started_at = now(),
           next_attempt_at = now() - interval '1 minute'
       where id = $1`,
      [outboxId],
    );

    const adapter = {
      name: 'counting-recovery-email',
      send: async () => ({ ok: true as const, providerMessageId: 'recovered-after-expiry' }),
    };
    const whileLeased = await processOutbox(10, { email: adapter });
    expect(whileLeased.processed).toBe(0);

    await db.query(
      `update message_outbox
       set processing_started_at = now() - interval '10 minutes'
       where id = $1`,
      [outboxId],
    );
    const afterExpiry = await processOutbox(10, { email: adapter });
    expect(afterExpiry.succeeded).toBe(1);

    const row = await db.query<{ status: string; processing_started_at: string | null }>(
      'select status, processing_started_at from message_outbox where id = $1',
      [outboxId],
    );
    expect(row[0]?.status).toBe('sent');
    expect(row[0]?.processing_started_at).toBeNull();
  });

  it('never sends the same outbox row twice after completion', async () => {
    const conversation = await createContactConversation(contactInput(`contact-${randomUUID()}`));
    await queueEmail(conversation.conversationId, 'idempotent-outbox');

    let sends = 0;
    const adapter = {
      name: 'idempotent-email',
      send: async () => {
        sends += 1;
        return { ok: true as const, providerMessageId: `provider-${sends}` };
      },
    };

    const first = await processOutbox(10, { email: adapter });
    const second = await processOutbox(10, { email: adapter });

    expect(first.succeeded).toBe(1);
    expect(second.processed).toBe(0);
    expect(sends).toBe(1);
  });

  it('dead-letters unavailable providers without retrying them', async () => {
    const conversation = await createContactConversation(contactInput(`contact-${randomUUID()}`));
    const { outboxId } = await queueEmail(conversation.conversationId, 'unavailable-provider');

    const result = await processOutbox(10, {
      email: {
        name: 'unavailable-email',
        send: async () => ({
          ok: false as const,
          error: 'Provider not configured',
          unavailable: true,
        }),
      },
    });

    const row = await dbRow(outboxId);
    expect(result.failed).toBe(1);
    expect(row[0]?.status).toBe('dead');
    expect(row[0]?.processing_started_at).toBeNull();
  });

  it('records duplicate provider webhook events only once', async () => {
    const event = {
      id: `webhook-${randomUUID()}`,
      provider: 'email',
      eventType: 'delivered',
      payload: { messageId: 'provider-1' },
    };

    const first = await recordProviderEvent(event);
    const second = await recordProviderEvent(event);
    const db = await getDb();
    const rows = await db.query<{ count: string }>(
      'select count(*)::text as count from provider_webhook_events where id = $1',
      [event.id],
    );

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(Number(rows[0]?.count)).toBe(1);
  });
});

const dbRow = async (outboxId: string) => {
  const db = await getDb();
  return db.query<{
    status: string;
    processing_started_at: string | null;
  }>('select status, processing_started_at from message_outbox where id = $1', [outboxId]);
};
