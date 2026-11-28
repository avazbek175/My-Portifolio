import { env, sensitiveEnvValues } from '../env';
import { getDb, json, type Db } from '../db';
import { redactSecrets } from '../lib/webhooks';
import { recordAudit } from './audit.service';

export type MessageChannel = 'email' | 'telegram' | 'sms';

export type ProviderSendInput = {
  to: string;
  subject?: string;
  body: string;
  idempotencyKey: string;
  replyMarkup?: Record<string, unknown>;
};

export type ProviderSendResult =
  | { ok: true; providerMessageId: string | null }
  | { ok: false; error: string; unavailable?: boolean };

export type MessagingAdapter = {
  name: string;
  send(input: ProviderSendInput): Promise<ProviderSendResult>;
};

export type AdapterOverrides = Partial<Record<MessageChannel, MessagingAdapter>>;

export type TelegramHealth = {
  checkedAt: string;
  botValid: boolean;
  botUsername: string | null;
  secretConfigured: boolean;
  webhookUrl: string | null;
  webhookUrlMatchesExpected: boolean;
  pendingUpdateCount: number | null;
  lastWebhookError: string | null;
  lastWebhookErrorAt: string | null;
  error: string | null;
};

export type IntegrationStatus = {
  provider: MessageChannel;
  configured: boolean;
  webhookConfigured: boolean;
  missing: string[];
  lastCheckAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  telegramHealth?: TelegramHealth;
};

type FetchLike = typeof fetch;

const safeError = (value: unknown): string => {
  const text = value instanceof Error ? value.message : String(value);
  return redactSecrets(text, sensitiveEnvValues).replace(/\s+/g, ' ').slice(0, 300);
};

type TelegramApiResult = {
  ok: boolean;
  result?: Record<string, unknown>;
  description?: string;
};

let telegramHealthCache: { value: TelegramHealth; expiresAt: number } | undefined;

export const clearTelegramHealthCache = (): void => {
  telegramHealthCache = undefined;
};

const fetchTelegramApi = async (
  method: string,
  fetchImpl: FetchLike,
): Promise<{ ok: boolean; result?: Record<string, unknown>; error: string | null }> => {
  const { botToken, apiBaseUrl, webhookSecret } = env.messaging.telegram;
  if (!botToken) return { ok: false, error: 'TELEGRAM_BOT_TOKEN is not configured' };
  try {
    const response = await fetchImpl(`${apiBaseUrl}/bot${botToken}/${method}`);
    const text = await response.text();
    let payload: TelegramApiResult | undefined;
    if (text) {
      try {
        const parsed: unknown = JSON.parse(text);
        if (parsed && typeof parsed === 'object') payload = parsed as TelegramApiResult;
      } catch {
        payload = undefined;
      }
    }
    const description =
      typeof payload?.description === 'string' ? payload.description : undefined;
    if (!response.ok || !payload?.ok) {
      return {
        ok: false,
        error: safeError(
          redactSecrets(description ?? `Telegram returned ${response.status}`, [
            botToken,
            webhookSecret,
          ]),
        ),
      };
    }
    return { ok: true, result: payload.result, error: null };
  } catch (cause) {
    return { ok: false, error: safeError(cause) };
  }
};

const expectedTelegramWebhookUrl = (): string | null => {
  try {
    return new URL('/api/webhooks/telegram', env.appUrl).toString().replace(/\/$/, '');
  } catch {
    return null;
  }
};

export const checkTelegramHealth = async (
  fetchImpl: FetchLike = fetch,
): Promise<TelegramHealth> => {
  const now = Date.now();
  if (telegramHealthCache && telegramHealthCache.expiresAt > now) {
    return telegramHealthCache.value;
  }

  const checkedAt = new Date(now).toISOString();
  const { botToken, webhookSecret } = env.messaging.telegram;
  if (!botToken) {
    const value: TelegramHealth = {
      checkedAt,
      botValid: false,
      botUsername: null,
      secretConfigured: Boolean(webhookSecret),
      webhookUrl: null,
      webhookUrlMatchesExpected: false,
      pendingUpdateCount: null,
      lastWebhookError: 'TELEGRAM_BOT_TOKEN is not configured',
      lastWebhookErrorAt: null,
      error: 'TELEGRAM_BOT_TOKEN is not configured',
    };
    telegramHealthCache = { value, expiresAt: now + 60_000 };
    return value;
  }

  const me = await fetchTelegramApi('getMe', fetchImpl);
  const info = await fetchTelegramApi('getWebhookInfo', fetchImpl);
  const result = info.result ?? {};
  const webhookUrl =
    typeof result.url === 'string' && result.url.trim() ? result.url.trim() : null;
  const expectedUrl = expectedTelegramWebhookUrl();
  const lastErrorDate =
    typeof result.last_error_date === 'number' && Number.isFinite(result.last_error_date)
      ? new Date(result.last_error_date * 1000).toISOString()
      : null;
  const lastErrorMessage =
    typeof result.last_error_message === 'string' && result.last_error_message.trim()
      ? safeError(result.last_error_message)
      : null;
  const botUsername =
    me.ok && typeof me.result?.username === 'string' ? me.result.username : null;
  const value: TelegramHealth = {
    checkedAt,
    botValid: me.ok,
    botUsername,
    secretConfigured: Boolean(webhookSecret),
    webhookUrl,
    webhookUrlMatchesExpected: Boolean(
      webhookUrl && expectedUrl && webhookUrl.replace(/\/$/, '') === expectedUrl,
    ),
    pendingUpdateCount:
      typeof result.pending_update_count === 'number' && Number.isFinite(result.pending_update_count)
        ? result.pending_update_count
        : null,
    lastWebhookError: lastErrorMessage,
    lastWebhookErrorAt: lastErrorDate,
    error: me.error ?? info.error ?? null,
  };
  telegramHealthCache = { value, expiresAt: now + 10 * 60 * 1000 };
  return value;
};

const postJson = async (
  url: string,
  headers: Record<string, string>,
  body: unknown,
  fetchImpl: FetchLike,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> => {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object') data = parsed as Record<string, unknown>;
    } catch {
      data = { message: text.slice(0, 200) };
    }
  }
  return { ok: response.ok, status: response.status, data };
};

const providerId = (data: Record<string, unknown>): string | null => {
  for (const key of ['id', 'message_id', 'sid', 'MessageSid']) {
    const value = data[key];
    if (typeof value === 'string' || typeof value === 'number') return String(value);
  }
  const result = data.result;
  if (result && typeof result === 'object') {
    const value = (result as Record<string, unknown>).message_id;
    if (typeof value === 'string' || typeof value === 'number') return String(value);
  }
  return null;
};

const unavailable = (message: string): Promise<ProviderSendResult> =>
  Promise.resolve({ ok: false, error: message, unavailable: true });

const createEmailAdapter = (fetchImpl: FetchLike): MessagingAdapter => ({
  name: env.messaging.email.provider,
  send: async (input) => {
    const { apiKey, from, apiUrl } = env.messaging.email;
    if (!apiKey || !from) return unavailable('Email provider is not configured');
    try {
      const response = await postJson(
        apiUrl,
        {
          authorization: `Bearer ${apiKey}`,
          'x-idempotency-key': input.idempotencyKey,
        },
        {
          from,
          to: input.to,
          subject: input.subject || 'Portfolio enquiry reply',
          text: input.body,
        },
        fetchImpl,
      );
      if (!response.ok) {
        return { ok: false, error: safeError(response.data.message ?? `Provider returned ${response.status}`) };
      }
      return { ok: true, providerMessageId: providerId(response.data) };
    } catch (cause) {
      return { ok: false, error: safeError(cause) };
    }
  },
});

const createTelegramAdapter = (fetchImpl: FetchLike): MessagingAdapter => ({
  name: 'telegram',
  send: async (input) => {
    const { botToken, apiBaseUrl } = env.messaging.telegram;
    if (!botToken || !input.to) return unavailable('Telegram bot or chat is not connected');
    try {
      const response = await postJson(
        `${apiBaseUrl}/bot${botToken}/sendMessage`,
        { 'x-idempotency-key': input.idempotencyKey },
        {
          chat_id: input.to,
          text: input.body.slice(0, 4096),
          ...(input.replyMarkup ? { reply_markup: input.replyMarkup } : {}),
        },
        fetchImpl,
      );
      if (!response.ok) {
        const description = response.data.description;
        return { ok: false, error: safeError(description ?? `Telegram returned ${response.status}`) };
      }
      return { ok: true, providerMessageId: providerId(response.data) };
    } catch (cause) {
      return { ok: false, error: safeError(cause) };
    }
  },
});

const createSmsAdapter = (fetchImpl: FetchLike): MessagingAdapter => ({
  name: env.messaging.sms.provider,
  send: async (input) => {
    const { apiKey, apiUrl, from } = env.messaging.sms;
    if (!apiKey || !apiUrl || !from) return unavailable('SMS provider is not configured');
    try {
      const response = await postJson(
        apiUrl,
        {
          authorization: `Bearer ${apiKey}`,
          'x-idempotency-key': input.idempotencyKey,
        },
        { from, to: input.to, text: input.body.slice(0, 1600), clientReference: input.idempotencyKey },
        fetchImpl,
      );
      if (!response.ok) {
        return { ok: false, error: safeError(response.data.message ?? `Provider returned ${response.status}`) };
      }
      return { ok: true, providerMessageId: providerId(response.data) };
    } catch (cause) {
      return { ok: false, error: safeError(cause) };
    }
  },
});

export const getAdapter = (
  channel: MessageChannel,
  overrides: AdapterOverrides = {},
  fetchImpl: FetchLike = fetch,
): MessagingAdapter => {
  if (overrides[channel]) return overrides[channel]!;
  if (channel === 'email') return createEmailAdapter(fetchImpl);
  if (channel === 'telegram') return createTelegramAdapter(fetchImpl);
  return createSmsAdapter(fetchImpl);
};

const missingFor = (provider: MessageChannel): string[] => {
  if (provider === 'email') {
    return [
      ...(env.messaging.email.apiKey ? [] : ['EMAIL_PROVIDER_API_KEY']),
      ...(env.messaging.email.from ? [] : ['EMAIL_FROM']),
    ];
  }
  if (provider === 'telegram') {
    return [
      ...(env.messaging.telegram.botToken ? [] : ['TELEGRAM_BOT_TOKEN']),
      ...(env.messaging.telegram.botUsername ? [] : ['TELEGRAM_BOT_USERNAME']),
    ];
  }
  return [
    ...(env.messaging.sms.apiKey ? [] : ['SMS_PROVIDER_API_KEY']),
    ...(env.messaging.sms.apiUrl ? [] : ['SMS_PROVIDER_API_URL']),
    ...(env.messaging.sms.from ? [] : ['SMS_FROM']),
  ];
};

export const isChannelConfigured = (provider: MessageChannel): boolean =>
  missingFor(provider).length === 0;

const webhookConfigured = (provider: MessageChannel): boolean => {
  if (provider === 'email') return Boolean(env.messaging.email.webhookSecret);
  if (provider === 'telegram') return Boolean(env.messaging.telegram.webhookSecret);
  return Boolean(env.messaging.sms.webhookSecret);
};

export const getIntegrationStatuses = async (): Promise<IntegrationStatus[]> => {
  const db = await getDb();
  const rows = await db.query<{
    provider: MessageChannel;
    last_check_at: string | null;
    last_success_at: string | null;
    last_error: string | null;
  }>('select provider, last_check_at, last_success_at, last_error from integration_status');

  const byProvider = new Map(rows.map((row) => [row.provider, row]));
  return Promise.all((['email', 'telegram', 'sms'] as MessageChannel[]).map(async (provider) => {
    const row = byProvider.get(provider);
    const missing = missingFor(provider);
    const telegramHealth =
      provider === 'telegram' && env.messaging.telegram.botToken
        ? await checkTelegramHealth()
        : undefined;
    return {
      provider,
      configured: missing.length === 0,
      webhookConfigured: webhookConfigured(provider),
      missing,
      lastCheckAt: row?.last_check_at ?? null,
      lastSuccessAt: row?.last_success_at ?? null,
      lastError: row?.last_error ?? null,
      ...(telegramHealth ? { telegramHealth } : {}),
    };
  }));
};

export const setIntegrationResult = async (
  provider: MessageChannel,
  success: boolean,
  error?: string,
  db?: Db,
): Promise<void> => {
  const client = db ?? (await getDb());
  await client.query(
    `insert into integration_status
       (provider, last_check_at, last_success_at, last_error, updated_at)
     values ($1, now(), case when $2 then now() else null end, $3, now())
     on conflict (provider) do update set
       last_check_at = now(),
       last_success_at = case when $2 then now() else integration_status.last_success_at end,
       last_error = case when $2 then null else $3 end,
       updated_at = now()`,
    [provider, success, error ? safeError(error) : null],
  );
};

type OutboxRow = {
  id: string;
  message_id: string;
  channel: MessageChannel;
  provider: string;
  payload: Record<string, unknown>;
  attempts: number;
  idempotency_key: string;
};

const claimNextOutboxRow = async (db: Db, leaseSeconds: number): Promise<OutboxRow[]> => {
  const due = `(status = 'pending' or (status = 'processing' and (processing_started_at is null or processing_started_at < now() - ($1 * interval '1 second'))))`;
  return db.query<OutboxRow>(
    `update message_outbox
     set status = 'processing', processing_started_at = now(), updated_at = now()
     where id = (
       select o.id
       from message_outbox o
       where (o.status = 'pending' or (o.status = 'processing' and (o.processing_started_at is null or o.processing_started_at < now() - ($1 * interval '1 second'))))
         and o.next_attempt_at <= now()
       order by o.next_attempt_at
       limit 1
     )
     and ${due}
     returning id, message_id, channel, provider, payload, attempts, idempotency_key`,
    [leaseSeconds],
  );
};

export const processOutbox = async (
  limit = 20,
  overrides: AdapterOverrides = {},
  fetchImpl: FetchLike = fetch,
): Promise<{ processed: number; succeeded: number; failed: number }> => {
  const db = await getDb();
  const batchSize = Math.min(Math.max(limit, 1), 100);
  const rows: OutboxRow[] = [];

  while (rows.length < batchSize) {
    const claimed = await claimNextOutboxRow(db, env.messaging.outbox.claimLeaseSeconds);
    const row = claimed[0];
    if (!row) break;
    rows.push(row);
  }

  const result = { processed: 0, succeeded: 0, failed: 0 };

  for (const row of rows) {
    result.processed += 1;

    const adapter = getAdapter(row.channel, overrides, fetchImpl);
    let sendResult: ProviderSendResult;
    try {
      sendResult = await adapter.send({
        to: String(row.payload.to ?? ''),
        subject: typeof row.payload.subject === 'string' ? row.payload.subject : undefined,
        body: String(row.payload.body ?? ''),
        idempotencyKey: row.idempotency_key,
      });
    } catch (cause) {
      sendResult = { ok: false, error: safeError(cause) };
    }

    if (sendResult.ok) {
      await db.query(
        `update message_outbox
         set status = 'sent', provider_message_id = $2, last_error = null,
             processing_started_at = null, updated_at = now()
         where id = $1`,
        [row.id, sendResult.providerMessageId],
      );
      await db.query(
        `update chat_messages
         set delivery_status = 'sent', provider_message_id = $2, delivery_error = null, updated_at = now()
         where id = $1`,
        [row.message_id, sendResult.providerMessageId],
      );
      await db.query(
        `update message_deliveries
         set status = 'sent', provider_message_id = $2, updated_at = now()
         where message_id = $1 and status = 'pending'`,
        [row.message_id, sendResult.providerMessageId],
      );
      await setIntegrationResult(row.channel, true, undefined, db);
      result.succeeded += 1;
      continue;
    }

    const attempts = row.attempts + 1;
    const exhausted = attempts >= env.messaging.outbox.maxAttempts || sendResult.unavailable === true;
    const delay = env.messaging.outbox.retryBaseSeconds * 2 ** Math.max(0, attempts - 1);
    await db.query(
       `update message_outbox
        set status = $2, attempts = $3, next_attempt_at = now() + ($4 * interval '1 second'),
            last_error = $5, processing_started_at = null, updated_at = now()
        where id = $1`,
      [row.id, exhausted ? 'dead' : 'pending', attempts, delay, sendResult.error],
    );
    await db.query(
      `update chat_messages
       set delivery_status = 'failed', delivery_error = $2, updated_at = now()
       where id = $1`,
      [row.message_id, sendResult.error],
    );
    await db.query(
      `update message_deliveries
       set status = 'failed', error = $2, attempt = $3, updated_at = now()
       where message_id = $1 and status = 'pending'`,
      [row.message_id, sendResult.error, attempts],
    );
    await setIntegrationResult(row.channel, false, sendResult.error, db);
    await recordAudit({
      action: 'messaging.outbox.failed',
      entityType: 'outbox',
      entityId: row.id,
      metadata: { channel: row.channel, attempts, error: sendResult.error },
    }, db);
    result.failed += 1;
  }

  return result;
};

export const recordProviderEvent = async (input: {
  id: string;
  provider: string;
  eventType: string;
  payload: Record<string, unknown>;
}): Promise<boolean> => {
  const db = await getDb();
  const rows = await db.query<{ id: string }>(
    `insert into provider_webhook_events (id, provider, event_type, payload)
     values ($1, $2, $3, $4::jsonb)
     on conflict (id) do nothing
     returning id`,
    [input.id, input.provider, input.eventType, json(input.payload)],
  );
  return rows.length > 0;
};

const DELIVERY_EVENTS: Record<string, Record<string, string>> = {
  email: {
    delivered: 'delivered',
    delivery: 'delivered',
    bounce: 'bounced',
    bounced: 'bounced',
    complaint: 'failed',
    failed: 'failed',
  },
  sms: {
    delivered: 'delivered',
    delivery: 'delivered',
    failed: 'failed',
    undelivered: 'failed',
  },
};

export const applyProviderDeliveryEvent = async (input: {
  provider: string;
  eventType: string;
  providerMessageId: string | null;
}): Promise<boolean> => {
  const status = DELIVERY_EVENTS[input.provider]?.[input.eventType.toLowerCase()];
  if (!status || !input.providerMessageId) return false;

  const db = await getDb();
  const rows = await db.query<{ message_id: string }>(
    `update message_deliveries set status = $2, updated_at = now()
     where provider_message_id = $1 returning message_id`,
    [input.providerMessageId, status],
  );
  if (rows.length === 0) return false;

  await db.query(
    `update chat_messages set delivery_status = $2, updated_at = now()
     where id = $1`,
    [rows[0]!.message_id, status],
  );
  await setIntegrationResult(input.provider as MessageChannel, status !== 'failed');
  return true;
};
