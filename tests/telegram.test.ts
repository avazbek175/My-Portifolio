import { afterEach, describe, expect, it, vi } from 'vitest';

import { redactSecrets } from '../server/lib/webhooks';

const BOT_TOKEN = '123456:TEST_TOKEN_ABCDEF';
const WEBHOOK_SECRET = 'telegram-webhook-secret';
const BOT_USERNAME = 'test_portfolio_bot';

const savedEnv: Record<string, string | undefined> = {};

const setEnv = (key: string, value: string | undefined): void => {
  if (!(key in savedEnv)) savedEnv[key] = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
};

type SetupOptions = {
  secret?: string | null;
};

const setupTelegram = async (options: SetupOptions = {}) => {
  vi.resetModules();
  setEnv('APP_URL', 'http://localhost:5173');
  setEnv('TELEGRAM_BOT_TOKEN', BOT_TOKEN);
  setEnv('TELEGRAM_BOT_USERNAME', BOT_USERNAME);
  setEnv('TELEGRAM_API_BASE_URL', 'https://api.telegram.test');
  const secret = options.secret === undefined ? WEBHOOK_SECRET : options.secret;
  setEnv('TELEGRAM_WEBHOOK_SECRET', secret ?? undefined);

  const [appModule, dbModule, seedModule, conversationsModule, messagingModule] =
    await Promise.all([
      import('../server/app'),
      import('../server/db'),
      import('../server/services/seed.service'),
      import('../server/services/conversations.service'),
      import('../server/services/messaging'),
    ]);

  await dbModule.resetDb();
  await dbModule.ensureDatabase(seedModule.seedDefaultsOn);
  messagingModule.clearTelegramHealthCache();

  return {
    app: appModule.createApp(),
    db: dbModule,
    conversations: conversationsModule,
    messaging: messagingModule,
  };
};

const telegramUpdate = (input: {
  updateId: number;
  messageId: number;
  chatId: string;
  text: string;
}) => ({
  update_id: input.updateId,
  message: {
    message_id: input.messageId,
    chat: { id: input.chatId },
    from: { first_name: 'Ada', username: 'ada_test' },
    text: input.text,
  },
});

type TelegramSetup = Awaited<ReturnType<typeof setupTelegram>>;

const postUpdate = async (
  app: TelegramSetup['app'],
  body: unknown,
  secret: string | null = WEBHOOK_SECRET,
) =>
  app.request('http://localhost/api/webhooks/telegram', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(secret === null ? {} : { 'x-telegram-bot-api-secret-token': secret }),
    },
    body: JSON.stringify(body),
  });

afterEach(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    delete savedEnv[key];
  }
  vi.resetModules();
});

describe('Telegram integration audit fixes', () => {
  it('redacts bot tokens and shared secrets from error text', () => {
    const output = redactSecrets(
      `GET https://api.telegram.org/bot${BOT_TOKEN}/getMe failed ` +
        `secret_token=${WEBHOOK_SECRET} Authorization: Bearer ${WEBHOOK_SECRET}`,
      [BOT_TOKEN, WEBHOOK_SECRET],
    );

    expect(output).not.toContain(BOT_TOKEN);
    expect(output).not.toContain(WEBHOOK_SECRET);
    expect(output).toContain('[REDACTED]');
  });

  it('does not write bot tokens or webhook secrets to unhandled error logs', async () => {
    const { app } = await setupTelegram();
    app.get('/__telegram-error-probe', () => {
      throw new Error(`boom bot${BOT_TOKEN} secret_token=${WEBHOOK_SECRET}`);
    });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const response = await app.request('http://localhost/__telegram-error-probe');
      expect(response.status).toBe(500);
      const logged = JSON.stringify(errorSpy.mock.calls);
      expect(logged).not.toContain(BOT_TOKEN);
      expect(logged).not.toContain(WEBHOOK_SECRET);
      expect(logged).toContain('[REDACTED]');
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('requires admin authentication for Telegram-related admin endpoints', async () => {
    const { app } = await setupTelegram({ secret: null });
    const response = await app.request(
      'http://localhost/api/admin/conversations/integrations',
    );
    expect(response.status).toBe(401);
  });

  it('fails closed when the Telegram webhook secret is missing or invalid', async () => {
    const missing = await setupTelegram({ secret: null });
    const missingResponse = await postUpdate(
      missing.app,
      telegramUpdate({ updateId: 1, messageId: 1, chatId: '100', text: 'hello' }),
    );
    expect(missingResponse.status).toBe(503);

    const invalid = await setupTelegram();
    const invalidResponse = await postUpdate(
      invalid.app,
      telegramUpdate({ updateId: 2, messageId: 2, chatId: '100', text: 'hello' }),
      'wrong-secret',
    );
    expect(invalidResponse.status).toBe(401);
  });

  it('creates a CRM conversation for an unlinked chat and deduplicates webhook retries', async () => {
    const { app, db } = await setupTelegram();
    const body = telegramUpdate({
      updateId: 9001,
      messageId: 7001,
      chatId: '555',
      text: 'Hello from Telegram',
    });

    const first = await postUpdate(app, body);
    const firstPayload = (await first.json()) as { ok: boolean; handled?: boolean };
    expect(first.status).toBe(200);
    expect(firstPayload).toMatchObject({ ok: true, handled: true });

    const conversations = await (await db.getDb()).query<{ id: string }>(
      "select id from conversations where telegram_chat_id = '555' and telegram_status = 'connected'",
    );
    expect(conversations).toHaveLength(1);

    const messages = await (await db.getDb()).query<{ count: number }>(
      'select count(*)::int as count from chat_messages where conversation_id = $1',
      [conversations[0].id],
    );
    expect(messages[0].count).toBe(1);

    const retry = await postUpdate(app, body);
    const retryPayload = (await retry.json()) as { ok: boolean; ignored?: boolean };
    expect(retryPayload).toMatchObject({ ok: true, ignored: true });

    const afterRetry = await (await db.getDb()).query<{ count: number }>(
      'select count(*)::int as count from chat_messages where conversation_id = $1',
      [conversations[0].id],
    );
    expect(afterRetry[0].count).toBe(1);
  });

  it('connects a /start token to an existing CRM conversation', async () => {
    const { app, db, conversations } = await setupTelegram();
    const created = await conversations.createContactConversation({
      name: 'Visitor',
      email: 'visitor@example.com',
      subject: 'Website enquiry',
      body: 'Please contact me on Telegram',
      ip: null,
      idempotencyKey: 'telegram-link-test',
    });
    const link = await conversations.createTelegramToken({
      conversationId: created.conversationId,
      visitorEmail: 'visitor@example.com',
    });
    const token = new URL(link.url).searchParams.get('start');
    expect(token).toBeTruthy();

    const response = await postUpdate(
      app,
      telegramUpdate({
        updateId: 9101,
        messageId: 7101,
        chatId: '556',
        text: `/start ${token}`,
      }),
    );
    const payload = (await response.json()) as { ok: boolean; connected?: boolean };
    expect(payload).toMatchObject({ ok: true, connected: true });

    const rows = await (await db.getDb()).query<{ telegram_status: string; telegram_chat_id: string | null }>(
      'select telegram_status, telegram_chat_id from conversations where id = $1',
      [created.conversationId],
    );
    expect(rows[0]).toMatchObject({
      telegram_status: 'connected',
      telegram_chat_id: '556',
    });
  });

  it('reports Telegram API and webhook health from mocked API responses', async () => {
    const { messaging } = await setupTelegram();
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith('/getMe')) {
        return new Response(
          JSON.stringify({
            ok: true,
            result: { id: 1, is_bot: true, first_name: 'Test Bot', username: BOT_USERNAME },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          result: {
            url: 'http://localhost:5173/api/webhooks/telegram',
            pending_update_count: 3,
            has_custom_certificate: false,
          },
        }),
        { status: 200 },
      );
    });

    const health = await messaging.checkTelegramHealth(fetchImpl as unknown as typeof fetch);

    expect(health.botValid).toBe(true);
    expect(health.botUsername).toBe(BOT_USERNAME);
    expect(health.secretConfigured).toBe(true);
    expect(health.webhookUrlMatchesExpected).toBe(true);
    expect(health.pendingUpdateCount).toBe(3);
  });

  it('caches getMe and getWebhookInfo responses until explicitly cleared', async () => {
    const { messaging } = await setupTelegram();
    const fetchImpl = vi.fn(async (url: string) =>
      new Response(
        JSON.stringify({
          ok: true,
          result: url.endsWith('/getMe')
            ? { id: 1, is_bot: true, first_name: 'Test Bot', username: BOT_USERNAME }
            : { url: 'http://localhost:5173/api/webhooks/telegram', pending_update_count: 0 },
        }),
        { status: 200 },
      ),
    );

    const first = await messaging.checkTelegramHealth(fetchImpl as unknown as typeof fetch);
    const second = await messaging.checkTelegramHealth(fetchImpl as unknown as typeof fetch);

    expect(second).toBe(first);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls.map(([url]) => String(url).split('/').pop())).toEqual([
      'getMe',
      'getWebhookInfo',
    ]);

    messaging.clearTelegramHealthCache();
    await messaging.checkTelegramHealth(fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it('redacts Telegram API errors that contain the bot token', async () => {
    const { messaging } = await setupTelegram();
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({ ok: false, description: `Unauthorized for bot${BOT_TOKEN}` }),
        { status: 401 },
      ),
    );

    const health = await messaging.checkTelegramHealth(fetchImpl as unknown as typeof fetch);
    expect(health.botValid).toBe(false);
    expect(health.error).toBeTruthy();
    expect(health.error).not.toContain(BOT_TOKEN);
    expect(health.error).toContain('[REDACTED]');
  });

  it('redacts Telegram send errors that contain the bot token', async () => {
    const { messaging } = await setupTelegram();
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({ ok: false, description: `send failed for bot${BOT_TOKEN}` }),
        { status: 400 },
      ),
    );

    const result = await messaging
      .getAdapter('telegram', {}, fetchImpl as unknown as typeof fetch)
      .send({ to: '555', body: 'hello', idempotencyKey: 'telegram-redaction-test' });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).not.toContain(BOT_TOKEN);
      expect(result.error).toContain('[REDACTED]');
    }
  });
});
