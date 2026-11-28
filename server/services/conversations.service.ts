import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getDb, json, type Db } from '../db';
import { env } from '../env';
import { AppError, badRequest, notFound } from '../lib/errors';
import { hashToken } from '../lib/webhooks';
import { isChannelConfigured, type MessageChannel } from './messaging';

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  'code' in error &&
  (error as { code?: unknown }).code === '23505';

const telegramConversationId = (chatId: string): string => {
  const bytes = createHash('sha256').update(`telegram:${chatId}`).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};

export type ConversationStatus = 'open' | 'pending' | 'archived';
export type ConversationChannel = 'web' | 'email' | 'telegram' | 'sms';
export type DeliveryStatus = 'pending' | 'sent' | 'delivered' | 'failed' | 'bounced';

export type ChatAttachment = {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
};

export type ChatMessage = {
  id: string;
  conversationId: string;
  direction: 'inbound' | 'outbound' | 'system';
  senderType: 'visitor' | 'admin' | 'system' | 'provider';
  senderName: string | null;
  body: string;
  channel: string;
  provider: string | null;
  deliveryStatus: DeliveryStatus;
  deliveryError: string | null;
  createdAt: string;
  attachments: ChatAttachment[];
};

export type ConversationNote = {
  id: string;
  adminEmail: string | null;
  body: string;
  createdAt: string;
};

export type ConversationSummary = {
  id: string;
  subject: string;
  status: ConversationStatus;
  channel: ConversationChannel;
  visitorName: string;
  visitorEmail: string | null;
  unread: boolean;
  lastMessage: string;
  lastMessageAt: string;
  lastMessageDirection: string | null;
  lastDeliveryStatus: DeliveryStatus | null;
  createdAt: string;
  updatedAt: string;
};

export type ConversationDetail = ConversationSummary & {
  visitorPhone: string | null;
  visitorIp: string | null;
  telegramStatus: string;
  telegramChatId: string | null;
  smsConsentAt: string | null;
  smsConsentSource: string | null;
  messages: ChatMessage[];
  notes: ConversationNote[];
};

type ConversationRow = {
  id: string;
  subject: string;
  status: ConversationStatus;
  channel: ConversationChannel;
  visitor_name: string;
  visitor_email: string | null;
  visitor_phone: string | null;
  visitor_ip: string | null;
  telegram_status: string;
  telegram_chat_id: string | null;
  sms_consent_at: string | null;
  sms_consent_source: string | null;
  unread: boolean;
  last_message_at: string;
  created_at: string;
  updated_at: string;
  last_message_body: string | null;
  last_message_direction: string | null;
  last_delivery_status: DeliveryStatus | null;
};

type ChatMessageRow = {
  id: string;
  conversation_id: string;
  direction: ChatMessage['direction'];
  sender_type: ChatMessage['senderType'];
  sender_name: string | null;
  body: string;
  channel: string;
  provider: string | null;
  delivery_status: DeliveryStatus;
  delivery_error: string | null;
  created_at: string;
};

type NoteRow = {
  id: string;
  admin_email: string | null;
  body: string;
  created_at: string;
};

type AttachmentRow = {
  id: string;
  message_id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
};

const mapSummary = (row: ConversationRow): ConversationSummary => ({
  id: row.id,
  subject: row.subject,
  status: row.status,
  channel: row.channel,
  visitorName: row.visitor_name,
  visitorEmail: row.visitor_email,
  unread: row.unread,
  lastMessage: row.last_message_body ?? '',
  lastMessageAt: row.last_message_body ? row.last_message_at : row.created_at,
  lastMessageDirection: row.last_message_direction,
  lastDeliveryStatus: row.last_delivery_status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const conversationSelect = `
  select c.*,
    (select body from chat_messages m where m.conversation_id = c.id order by m.created_at desc limit 1) as last_message_body,
    (select direction from chat_messages m where m.conversation_id = c.id order by m.created_at desc limit 1) as last_message_direction,
    (select delivery_status from chat_messages m where m.conversation_id = c.id order by m.created_at desc limit 1) as last_delivery_status
  from conversations c
`;

export const listConversations = async (options: {
  status?: ConversationStatus;
  channel?: ConversationChannel;
  unread?: boolean;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<{ items: ConversationSummary[]; total: number; page: number; pageSize: number }> => {
  const db = await getDb();
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (options.status) {
    params.push(options.status);
    conditions.push(`c.status = $${params.length}`);
  }
  if (options.channel) {
    params.push(options.channel);
    conditions.push(`c.channel = $${params.length}`);
  }
  if (options.unread !== undefined) {
    params.push(options.unread);
    conditions.push(`c.unread = $${params.length}`);
  }
  if (options.search) {
    params.push(`%${options.search.toLowerCase()}%`);
    const index = params.length;
    conditions.push(`(
      lower(c.subject) like $${index}
      or lower(c.visitor_name) like $${index}
      or lower(coalesce(c.visitor_email,'')) like $${index}
      or exists (
        select 1 from chat_messages sm
        where sm.conversation_id = c.id and lower(sm.body) like $${index}
      )
    )`);
  }

  const where = conditions.length ? `where ${conditions.join(' and ')}` : '';
  const countRows = await db.query<{ count: string }>(
    `select count(*)::text as count from conversations c ${where}`,
    params,
  );

  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 20));
  params.push(pageSize);
  const limitIndex = params.length;
  params.push((page - 1) * pageSize);
  const offsetIndex = params.length;

  const rows = await db.query<ConversationRow>(
    `${conversationSelect} ${where}
     order by c.last_message_at desc, c.created_at desc
     limit $${limitIndex} offset $${offsetIndex}`,
    params,
  );

  return {
    items: rows.map(mapSummary),
    total: Number(countRows[0]?.count ?? 0),
    page,
    pageSize,
  };
};

const loadAttachments = async (
  db: Db,
  conversationId: string,
): Promise<Map<string, ChatAttachment[]>> => {
  const rows = await db.query<AttachmentRow>(
    `select a.id, a.message_id, a.filename, a.mime_type, a.size_bytes
     from message_attachments a
     join chat_messages m on m.id = a.message_id
     where m.conversation_id = $1
     order by a.created_at`,
    [conversationId],
  );
  const map = new Map<string, ChatAttachment[]>();
  for (const row of rows) {
    const list = map.get(row.message_id) ?? [];
    list.push({
      id: row.id,
      filename: row.filename,
      mimeType: row.mime_type,
      sizeBytes: row.size_bytes,
    });
    map.set(row.message_id, list);
  }
  return map;
};

export const getConversation = async (id: string): Promise<ConversationDetail | null> => {
  const db = await getDb();
  const rows = await db.query<ConversationRow>(`${conversationSelect} where c.id = $1`, [id]);
  const row = rows[0];
  if (!row) return null;

  const messageRows = await db.query<ChatMessageRow>(
    'select * from chat_messages where conversation_id = $1 order by created_at asc',
    [id],
  );
  const noteRows = await db.query<NoteRow>(
    'select id, admin_email, body, created_at from conversation_notes where conversation_id = $1 order by created_at desc',
    [id],
  );
  const attachments = await loadAttachments(db, id);

  return {
    ...mapSummary(row),
    visitorPhone: row.visitor_phone,
    visitorIp: row.visitor_ip,
    telegramStatus: row.telegram_status,
    telegramChatId: row.telegram_chat_id,
    smsConsentAt: row.sms_consent_at,
    smsConsentSource: row.sms_consent_source,
    messages: messageRows.map((message) => ({
      id: message.id,
      conversationId: message.conversation_id,
      direction: message.direction,
      senderType: message.sender_type,
      senderName: message.sender_name,
      body: message.body,
      channel: message.channel,
      provider: message.provider,
      deliveryStatus: message.delivery_status,
      deliveryError: message.delivery_error,
      createdAt: message.created_at,
      attachments: attachments.get(message.id) ?? [],
    })),
    notes: noteRows.map((note) => ({
      id: note.id,
      adminEmail: note.admin_email,
      body: note.body,
      createdAt: note.created_at,
    })),
  };
};

export const createContactConversation = async (input: {
  name: string;
  email: string;
  subject: string;
  body: string;
  ip: string | null;
  phone?: string | null;
  smsConsent?: boolean;
  idempotencyKey: string;
}): Promise<{ conversationId: string; messageId: string; duplicate: boolean }> => {
  const db = await getDb();
  const findExisting = () =>
    db.query<{
      id: string;
      conversation_id: string;
      legacy_message_id: string | null;
    }>(
      `select cm.id, cm.conversation_id, c.legacy_message_id
       from chat_messages cm
       join conversations c on c.id = cm.conversation_id
       where cm.idempotency_key = $1
       limit 1`,
      [input.idempotencyKey],
    );

  const existing = await findExisting();
  if (existing[0]) {
    return {
      conversationId: existing[0].conversation_id,
      messageId: existing[0].id,
      duplicate: true,
    };
  }

  try {
    return await db.transaction(async (tx) => {
      const messageId = randomUUID();
      const conversationId = randomUUID();
      const chatMessageId = randomUUID();

      await tx.query(
        `insert into messages (id, name, email, subject, body, ip)
         values ($1,$2,$3,$4,$5,$6)`,
        [messageId, input.name, input.email, input.subject, input.body, input.ip],
      );

      await tx.query(
        `insert into conversations (
           id, subject, channel, visitor_name, visitor_email, visitor_phone, visitor_ip,
           sms_consent_at, sms_consent_source, unread, legacy_message_id, last_message_at
         )
         values ($1,$2,'web',$3,$4,$5,$6,$7,$8,true,$9,now())`,
        [
          conversationId,
          input.subject,
          input.name,
          input.email,
          input.phone ?? null,
          input.ip,
          input.smsConsent ? new Date().toISOString() : null,
          input.smsConsent ? 'contact_form' : null,
          messageId,
        ],
      );

      await tx.query(
        `insert into chat_messages (
           id, conversation_id, direction, sender_type, sender_name, body, channel,
           delivery_status, idempotency_key
         )
         values ($1,$2,'inbound','visitor',$3,$4,'web','sent',$5)`,
        [chatMessageId, conversationId, input.name, input.body, input.idempotencyKey],
      );

      await tx.query(
        `insert into conversation_participants (id, conversation_id, participant_type, participant_id)
         values ($1,$2,'visitor',$3)`,
        [randomUUID(), conversationId, input.email.toLowerCase()],
      );

      return { conversationId, messageId: chatMessageId, duplicate: false };
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const raced = await findExisting();
    if (!raced[0]) throw error;
    return {
      conversationId: raced[0].conversation_id,
      messageId: raced[0].id,
      duplicate: true,
    };
  }
};

export const updateConversation = async (
  id: string,
  input: { status?: ConversationStatus; unread?: boolean; markReadAdminId?: string },
): Promise<ConversationSummary> => {
  const db = await getDb();
  const sets: string[] = [];
  const params: unknown[] = [];

  if (input.status) {
    params.push(input.status);
    sets.push(`status = $${params.length + 1}`);
  }
  if (input.unread !== undefined) {
    params.push(input.unread);
    sets.push(`unread = $${params.length + 1}`);
  }
  if (sets.length === 0) throw badRequest('No conversation changes provided');

  const before = await db.query<{ id: string }>(
    'select id from conversations where id = $1',
    [id],
  );
  if (!before[0]) throw notFound('Conversation not found');

  await db.query(
    `update conversations set ${sets.join(', ')}, updated_at = now() where id = $1`,
    [id, ...params],
  );
  if (input.unread === false && input.markReadAdminId) {
    await db.query(
      `insert into conversation_participants (id, conversation_id, participant_type, participant_id, last_read_at)
       values ($1,$2,'admin',$3,now())
       on conflict (conversation_id, participant_type, participant_id)
       do update set last_read_at = now(), updated_at = now()`,
      [randomUUID(), id, input.markReadAdminId],
    );
  }
  const rows = await db.query<ConversationRow>(`${conversationSelect} where c.id = $1`, [id]);
  const row = rows[0];
  if (!row) throw notFound('Conversation not found');
  return mapSummary(row);
};

export const createNote = async (input: {
  conversationId: string;
  adminId: string;
  adminEmail: string;
  body: string;
}): Promise<ConversationNote> => {
  const db = await getDb();
  const rows = await db.query<NoteRow>(
    `insert into conversation_notes (id, conversation_id, admin_id, admin_email, body)
     values ($1,$2,$3,$4,$5)
     returning id, admin_email, body, created_at`,
    [randomUUID(), input.conversationId, input.adminId, input.adminEmail, input.body],
  );
  const row = rows[0]!;
  return { id: row.id, adminEmail: row.admin_email, body: row.body, createdAt: row.created_at };
};

export const createReply = async (input: {
  conversationId: string;
  channel: MessageChannel;
  body: string;
  idempotencyKey: string;
  adminId: string;
  adminName: string;
  attachmentMediaIds?: string[];
}): Promise<{ message: ChatMessage; deliveryStatus: DeliveryStatus; error: string | null }> => {
  const db = await getDb();
  const loadResult = async (messageId: string, conversationId: string) => {
    const detail = await getConversation(conversationId);
    const message = detail?.messages.find((item) => item.id === messageId);
    if (!message) return null;
    return {
      message,
      deliveryStatus: message.deliveryStatus,
      error: message.deliveryError,
    };
  };

  const existing = await db.query<ChatMessageRow>(
    'select * from chat_messages where idempotency_key = $1',
    [input.idempotencyKey],
  );
  if (existing[0]) {
    const result = await loadResult(existing[0].id, existing[0].conversation_id);
    if (result) return result;
  }

  try {
    const conversationRows = await db.query<ConversationRow>(
      'select * from conversations where id = $1',
      [input.conversationId],
    );
    const conversation = conversationRows[0];
    if (!conversation) throw notFound('Conversation not found');

    const to =
      input.channel === 'email'
        ? conversation.visitor_email
        : input.channel === 'telegram'
          ? conversation.telegram_chat_id
          : conversation.visitor_phone;
    const reason =
      input.channel === 'email'
        ? 'Visitor email is not available'
        : input.channel === 'telegram'
          ? conversation.telegram_status !== 'connected' || !to
            ? 'Telegram is not connected for this visitor'
            : null
          : !to || !conversation.sms_consent_at
            ? 'SMS requires a phone number and visitor consent'
            : null;

    if (reason || !isChannelConfigured(input.channel)) {
      const error = reason ?? 'Messaging provider is not configured';
      return await db.transaction(async (tx) => {
        const messageId = randomUUID();
        const attachments = await createAttachments(tx, messageId, input.attachmentMediaIds ?? []);
        await tx.query(
          `insert into chat_messages (
             id, conversation_id, direction, sender_type, sender_id, sender_name, body, channel,
             provider, delivery_status, delivery_error, idempotency_key
           )
           values ($1,$2,'outbound','admin',$3,$4,$5,$6,$7,'failed',$8,$9)`,
          [
            messageId,
            input.conversationId,
            input.adminId,
            input.adminName,
            input.body,
            input.channel,
            input.channel,
            error,
            input.idempotencyKey,
          ],
        );
        await tx.query(
          `insert into message_deliveries (id, message_id, channel, provider, status, attempt, error)
           values ($1,$2,$3,$4,'failed',0,$5)`,
          [randomUUID(), messageId, input.channel, input.channel, error],
        );
        await tx.query(
          'update conversations set last_message_at = now(), updated_at = now() where id = $1',
          [input.conversationId],
        );
        return {
          message: {
            id: messageId,
            conversationId: input.conversationId,
            direction: 'outbound',
            senderType: 'admin',
            senderName: input.adminName,
            body: input.body,
            channel: input.channel,
            provider: input.channel,
            deliveryStatus: 'failed',
            deliveryError: error,
            createdAt: new Date().toISOString(),
            attachments,
          },
          deliveryStatus: 'failed',
          error,
        };
      });
    }

    const messageId = randomUUID();
    const deliveryId = randomUUID();
    const outboxId = randomUUID();
    const payload = {
      to,
      subject: conversation.subject || input.conversationId,
      body: input.body,
    };

    return await db.transaction(async (tx) => {
      const attachments = await createAttachments(tx, messageId, input.attachmentMediaIds ?? []);
      await tx.query(
        `insert into chat_messages (
           id, conversation_id, direction, sender_type, sender_id, sender_name, body, channel,
           provider, delivery_status, idempotency_key
         )
         values ($1,$2,'outbound','admin',$3,$4,$5,$6,$7,'pending',$8)`,
        [
          messageId,
          input.conversationId,
          input.adminId,
          input.adminName,
          input.body,
          input.channel,
          input.channel,
          input.idempotencyKey,
        ],
      );
      await tx.query(
        `insert into message_deliveries (id, message_id, channel, provider, status, attempt)
         values ($1,$2,$3,$4,'pending',0)`,
        [deliveryId, messageId, input.channel, input.channel],
      );
      await tx.query(
        `insert into message_outbox (id, message_id, channel, provider, payload, idempotency_key)
         values ($1,$2,$3,$4,$5,$6)`,
        [outboxId, messageId, input.channel, input.channel, json(payload), input.idempotencyKey],
      );
      await tx.query(
        'update conversations set last_message_at = now(), updated_at = now() where id = $1',
        [input.conversationId],
      );

      return {
        message: {
          id: messageId,
          conversationId: input.conversationId,
          direction: 'outbound',
          senderType: 'admin',
          senderName: input.adminName,
          body: input.body,
          channel: input.channel,
          provider: input.channel,
          deliveryStatus: 'pending',
          deliveryError: null,
          createdAt: new Date().toISOString(),
          attachments,
        },
        deliveryStatus: 'pending',
        error: null,
      };
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const raced = await db.query<ChatMessageRow>(
      'select * from chat_messages where idempotency_key = $1',
      [input.idempotencyKey],
    );
    const result = raced[0]
      ? await loadResult(raced[0].id, raced[0].conversation_id)
      : null;
    if (result) return result;
    throw error;
  }
};

const createAttachments = async (
  db: Db,
  messageId: string,
  mediaIds: string[],
): Promise<ChatAttachment[]> => {
  const result: ChatAttachment[] = [];
  for (const mediaId of mediaIds) {
    const rows = await db.query<{
      id: string;
      storage_key: string;
      filename: string;
      mime_type: string;
      size_bytes: number;
    }>(
      'select id, storage_key, filename, mime_type, size_bytes from media where id = $1',
      [mediaId],
    );
    const media = rows[0];
    if (!media) throw badRequest('Attachment media was not found');
    const attachmentId = randomUUID();
    await db.query(
      `insert into message_attachments (id, message_id, media_id, storage_key, filename, mime_type, size_bytes)
       values ($1,$2,$3,$4,$5,$6,$7)`,
      [
        attachmentId,
        messageId,
        media.id,
        media.storage_key,
        media.filename,
        media.mime_type,
        media.size_bytes,
      ],
    );
    result.push({
      id: attachmentId,
      filename: media.filename,
      mimeType: media.mime_type,
      sizeBytes: media.size_bytes,
    });
  }
  return result;
};

export const getAttachment = async (
  conversationId: string,
  attachmentId: string,
): Promise<{ storageKey: string; filename: string; mimeType: string } | null> => {
  const db = await getDb();
  const rows = await db.query<{
    storage_key: string;
    filename: string;
    mime_type: string;
  }>(
    `select a.storage_key, a.filename, a.mime_type
     from message_attachments a
     join chat_messages m on m.id = a.message_id
     where a.id = $1 and m.conversation_id = $2`,
    [attachmentId, conversationId],
  );
  const row = rows[0];
  if (!row || !row.storage_key) return null;
  return {
    storageKey: row.storage_key,
    filename: row.filename,
    mimeType: row.mime_type,
  };
};

export const createTelegramToken = async (input: {
  conversationId: string;
  visitorEmail: string | null;
}): Promise<{ url: string; expiresAt: string }> => {
  const { botUsername } = env.messaging.telegram;
  if (!botUsername) throw new AppError(422, 'provider_not_configured', 'Telegram bot username is not configured');
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const db = await getDb();
  await db.query(
    "update telegram_connections set status = 'expired' where status = 'pending' and expires_at <= now()",
  );
  await db.query(
    `insert into telegram_connections (id, conversation_id, visitor_email, token_hash, expires_at)
     values ($1,$2,$3,$4,$5)`,
    [randomUUID(), input.conversationId, input.visitorEmail, hashToken(token), expiresAt],
  );
  await db.query(
    `update conversations
     set telegram_status = case
       when telegram_status = 'not_connected' then 'pending'
       else telegram_status
     end, updated_at = now()
     where id = $1`,
    [input.conversationId],
  );
  return {
    url: `https://t.me/${botUsername}?start=${token}`,
    expiresAt,
  };
};

export const connectTelegram = async (
  token: string,
  chatId: string,
  senderName?: string,
): Promise<{ conversationId: string }> => {
  const db = await getDb();
  const rows = await db.query<{ id: string; conversation_id: string | null }>(
    `select id, conversation_id from telegram_connections
     where token_hash = $1 and status = 'pending' and used_at is null and expires_at > now()`,
    [hashToken(token)],
  );
  const connection = rows[0];
  if (!connection) {
    throw new AppError(400, 'invalid_telegram_token', 'Telegram token is invalid or expired');
  }
  if (!connection.conversation_id) {
    throw new AppError(409, 'conversation_missing', 'Conversation for this token no longer exists');
  }
  const existingChat = await db.query<{ id: string }>(
    `select id from conversations
     where telegram_chat_id = $1 and telegram_status = 'connected' and id <> $2
     limit 1`,
    [chatId, connection.conversation_id],
  );
  if (existingChat[0]) {
    throw new AppError(409, 'telegram_chat_conflict', 'This Telegram chat is already connected');
  }

  let connected: { id: string }[];
  try {
    connected = await db.query<{ id: string }>(
      `update telegram_connections
       set chat_id = $2, status = 'connected', connected_at = now(), used_at = now()
       where id = $1 and status = 'pending' and used_at is null
       returning id`,
      [connection.id, chatId],
    );
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AppError(409, 'telegram_chat_conflict', 'This Telegram chat is already connected');
    }
    throw error;
  }
  if (!connected[0]) {
    throw new AppError(400, 'invalid_telegram_token', 'Telegram token is invalid or expired');
  }

  await db.query(
    `update conversations
     set telegram_chat_id = $2, telegram_status = 'connected', updated_at = now()
     where id = $1`,
    [connection.conversation_id, chatId],
  );
  await db.query(
    `insert into chat_messages (
       id, conversation_id, direction, sender_type, sender_name, body, channel, delivery_status
     )
     values ($1,$2,'system','system','Telegram', $3,'system','sent')`,
    [
      randomUUID(),
      connection.conversation_id,
      `Telegram connected${senderName ? ` as ${senderName}` : ''}.`,
    ],
  );
  return { conversationId: connection.conversation_id };
};

export const addTelegramInbound = async (input: {
  chatId: string;
  body: string;
  senderName?: string;
  providerMessageId?: string;
}): Promise<boolean> => {
  const db = await getDb();
  const rows = await db.query<{ id: string }>(
    "select id from conversations where telegram_chat_id = $1 and telegram_status = 'connected'",
    [input.chatId],
  );
  let conversation = rows[0];
  if (!conversation) {
    const conversationId = telegramConversationId(input.chatId);
    await db.query(
      `insert into conversations (
         id, subject, channel, visitor_name, telegram_chat_id, telegram_status, unread, last_message_at
       )
       values ($1,'Telegram conversation','telegram',$2,$3,'connected',false,now())
       on conflict (id) do nothing`,
      [conversationId, input.senderName ?? 'Telegram visitor', input.chatId],
    );
    await db.query(
      `insert into conversation_participants (id, conversation_id, participant_type, participant_id)
       values ($1,$2,'visitor',$3)
       on conflict (conversation_id, participant_type, participant_id) do nothing`,
      [randomUUID(), conversationId, `telegram:${input.chatId}`],
    );
    conversation = { id: conversationId };
  }
  const idempotencyKey = input.providerMessageId
    ? `telegram:${input.providerMessageId}`
    : `telegram:${randomUUID()}`;
  const inserted = await db.query<{ id: string }>(
    `insert into chat_messages (
       id, conversation_id, direction, sender_type, sender_name, body, channel,
       provider, provider_message_id, delivery_status, idempotency_key
     )
     values ($1,$2,'inbound','visitor',$3,$4,'telegram','telegram',$5,'sent',$6)
     on conflict (idempotency_key) do nothing
     returning id`,
    [
      randomUUID(),
      conversation.id,
      input.senderName ?? 'Telegram visitor',
      input.body,
      input.providerMessageId ?? null,
      idempotencyKey,
    ],
  );
  if (!inserted[0]) return true;
  await db.query(
    'update conversations set unread = true, last_message_at = now(), updated_at = now() where id = $1',
    [conversation.id],
  );
  return true;
};

export const getConversationStats = async (): Promise<{
  total: number;
  unread: number;
  open: number;
  archived: number;
  channels: Record<ConversationChannel, number>;
}> => {
  const db = await getDb();
  const rows = await db.query<{
    total: string;
    unread: string;
    open: string;
    archived: string;
    web: string;
    email: string;
    telegram: string;
    sms: string;
  }>(
    `select
       count(*)::text as total,
       count(*) filter (where unread)::text as unread,
       count(*) filter (where status = 'open')::text as open,
       count(*) filter (where status = 'archived')::text as archived,
       count(*) filter (where channel = 'web')::text as web,
       count(*) filter (where channel = 'email')::text as email,
       count(*) filter (where channel = 'telegram')::text as telegram,
       count(*) filter (where channel = 'sms')::text as sms
     from conversations`,
  );
  const row = rows[0];
  return {
    total: Number(row?.total ?? 0),
    unread: Number(row?.unread ?? 0),
    open: Number(row?.open ?? 0),
    archived: Number(row?.archived ?? 0),
    channels: {
      web: Number(row?.web ?? 0),
      email: Number(row?.email ?? 0),
      telegram: Number(row?.telegram ?? 0),
      sms: Number(row?.sms ?? 0),
    },
  };
};

export const listContacts = async (): Promise<Array<{
  name: string;
  email: string;
  phone: string | null;
  telegramStatus: string;
  conversations: number;
  lastActivityAt: string;
}>> => {
  const db = await getDb();
  const rows = await db.query<{
    name: string;
    email: string;
    phone: string | null;
    telegram_status: string;
    conversations: string;
    last_activity_at: string;
  }>(
    `select
       min(visitor_name) as name,
       lower(visitor_email) as email,
       max(visitor_phone) as phone,
       max(telegram_status) as telegram_status,
       count(*)::text as conversations,
       max(last_message_at) as last_activity_at
     from conversations
     where visitor_email is not null
     group by lower(visitor_email)
     order by max(last_message_at) desc`,
  );
  return rows.map((row) => ({
    name: row.name,
    email: row.email,
    phone: row.phone,
    telegramStatus: row.telegram_status,
    conversations: Number(row.conversations),
    lastActivityAt: row.last_activity_at,
  }));
};
