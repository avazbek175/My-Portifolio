import { afterEach, describe, expect, it, vi } from 'vitest';

const BOT_TOKEN = '123456:ADMIN_TEST_TOKEN';
const WEBHOOK_SECRET = 'admin-webhook-secret';
const BOT_USERNAME = 'test_admin_bot';

const savedEnv: Record<string, string | undefined> = {};

const setEnv = (key: string, value: string | undefined): void => {
  if (!(key in savedEnv)) savedEnv[key] = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
};

type SetupOptions = {
  adminIds?: string;
  botUsername?: string;
};

const setupAdminBot = async (options: SetupOptions = {}) => {
  vi.resetModules();
  setEnv('APP_URL', 'http://localhost:5173');
  setEnv('TELEGRAM_BOT_TOKEN', BOT_TOKEN);
  setEnv('TELEGRAM_BOT_USERNAME', options.botUsername ?? BOT_USERNAME);
  setEnv('TELEGRAM_WEBHOOK_SECRET', WEBHOOK_SECRET);
  setEnv('TELEGRAM_API_BASE_URL', 'https://api.telegram.test');
  setEnv('TELEGRAM_ADMIN_IDS', options.adminIds ?? '');

  const [appModule, dbModule, seedModule, envModule, adminModule] = await Promise.all([
    import('../server/app'),
    import('../server/db'),
    import('../server/services/seed.service'),
    import('../server/env'),
    import('../server/services/telegram-admin.service'),
  ]);

  await dbModule.resetDb();
  await dbModule.ensureDatabase(seedModule.seedDefaultsOn);

  return {
    app: appModule.createApp(),
    env: envModule.env,
    admin: adminModule,
  };
};

type SetupResult = Awaited<ReturnType<typeof setupAdminBot>>;

const stubTelegramFetch = () => {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    const body =
      typeof init?.body === 'string'
        ? (JSON.parse(init.body) as Record<string, unknown>)
        : {};
    calls.push({ url: String(url), body });
    return new Response(JSON.stringify({ ok: true, result: { message_id: calls.length } }), {
      status: 200,
    });
  });
  vi.stubGlobal('fetch', fetchImpl);
  return calls;
};

const sentMessages = (calls: Array<{ url: string; body: Record<string, unknown> }>) =>
  calls
    .filter((call) => call.url.endsWith('/sendMessage'))
    .map((call) => ({
      text: String(call.body.text ?? ''),
      replyMarkup: call.body.reply_markup as Record<string, unknown> | undefined,
    }));

const postUpdate = async (app: SetupResult['app'], body: unknown) =>
  app.request('http://localhost/api/webhooks/telegram', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-telegram-bot-api-secret-token': WEBHOOK_SECRET,
    },
    body: JSON.stringify(body),
  });

const messageUpdate = (input: {
  updateId: number;
  messageId: number;
  chatId: string;
  fromId: number;
  username?: string;
  text: string;
}) => ({
  update_id: input.updateId,
  message: {
    message_id: input.messageId,
    chat: { id: input.chatId },
    from: {
      id: input.fromId,
      username: input.username ?? 'tester',
      first_name: 'Test User',
    },
    text: input.text,
  },
});

const callbackUpdate = (input: {
  updateId: number;
  callbackId: string;
  chatId: string;
  fromId: number;
  username?: string;
  data: string;
}) => ({
  update_id: input.updateId,
  callback_query: {
    id: input.callbackId,
    from: {
      id: input.fromId,
      username: input.username ?? 'tester',
      first_name: 'Test User',
    },
    chat_instance: 'test-instance',
    data: input.data,
    message: { message_id: 1, chat: { id: input.chatId } },
  },
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    delete savedEnv[key];
  }
  vi.resetModules();
});

describe('Telegram admin ID authentication', () => {
  it('parses empty, duplicated, and comma-separated numeric admin IDs', async () => {
    const empty = await setupAdminBot({ adminIds: '' });
    expect(empty.env.messaging.telegram.adminIds).toEqual([]);

    const multiple = await setupAdminBot({ adminIds: '100, 200,100' });
    expect(multiple.env.messaging.telegram.adminIds).toEqual(['100', '200']);
  });

  it('rejects invalid admin ID values', async () => {
    vi.resetModules();
    setEnv('TELEGRAM_ADMIN_IDS', '100,not-a-number');
    await expect(import('../server/env')).rejects.toThrow('Invalid TELEGRAM_ADMIN_IDS');
  });

  it('shows the admin menu only to an allowed admin ID on /start', async () => {
    const { app } = await setupAdminBot({ adminIds: '100' });
    const calls = stubTelegramFetch();

    const response = await postUpdate(
      app,
      messageUpdate({
        updateId: 1,
        messageId: 1,
        chatId: '100',
        fromId: 100,
        text: '/start',
      }),
    );
    const payload = (await response.json()) as {
      ok: boolean;
      admin?: boolean;
      menu?: boolean;
    };
    const messages = sentMessages(calls);

    expect(payload).toMatchObject({ ok: true, admin: true, menu: true });
    expect(messages).toHaveLength(1);
    expect(messages[0].text).toContain('Admin menyusi');
    expect(JSON.stringify(messages[0].replyMarkup)).toContain('admin:messages');
    expect(JSON.stringify(messages[0].replyMarkup)).toContain('admin:clients');
    expect(JSON.stringify(messages[0].replyMarkup)).toContain('admin:stats');
    expect(JSON.stringify(messages[0].replyMarkup)).toContain('admin:settings');
    expect(JSON.stringify(messages[0].replyMarkup)).toContain('admin:status');
  });

  it('sends a safe welcome instead of the admin menu to an unknown user', async () => {
    const { app } = await setupAdminBot({ adminIds: '100' });
    const calls = stubTelegramFetch();

    const response = await postUpdate(
      app,
      messageUpdate({
        updateId: 2,
        messageId: 2,
        chatId: '999',
        fromId: 999,
        text: '/start',
      }),
    );
    const payload = (await response.json()) as {
      ok: boolean;
      admin?: boolean;
      menu?: boolean;
    };
    const messages = sentMessages(calls);

    expect(payload).toMatchObject({ ok: true, admin: false });
    expect(payload.menu).toBeUndefined();
    expect(messages).toHaveLength(1);
    expect(messages[0].text).toContain('Assalomu alaykum');
    expect(messages[0].text).not.toContain('Admin menyusi');
    expect(messages[0].replyMarkup).toBeUndefined();
  });

  it('grants no admin rights when TELEGRAM_ADMIN_IDS is empty', async () => {
    const { app } = await setupAdminBot({ adminIds: '' });
    const calls = stubTelegramFetch();

    const response = await postUpdate(
      app,
      messageUpdate({
        updateId: 3,
        messageId: 3,
        chatId: '123',
        fromId: 123,
        text: '/start',
      }),
    );
    const payload = (await response.json()) as { ok: boolean; admin?: boolean };
    const messages = sentMessages(calls);

    expect(payload).toMatchObject({ ok: true, admin: false });
    expect(messages[0].text).not.toContain('Admin menyusi');
  });

  it('accepts every configured admin ID and rejects other IDs', async () => {
    const { app } = await setupAdminBot({ adminIds: '100,200' });
    const calls = stubTelegramFetch();

    const first = await postUpdate(
      app,
      messageUpdate({
        updateId: 4,
        messageId: 4,
        chatId: '100',
        fromId: 100,
        text: '/stats',
      }),
    );
    const second = await postUpdate(
      app,
      messageUpdate({
        updateId: 5,
        messageId: 5,
        chatId: '200',
        fromId: 200,
        text: '/stats',
      }),
    );
    const rejected = await postUpdate(
      app,
      messageUpdate({
        updateId: 6,
        messageId: 6,
        chatId: '300',
        fromId: 300,
        text: '/stats',
      }),
    );

    expect(await first.json()).toMatchObject({ ok: true, admin: true });
    expect(await second.json()).toMatchObject({ ok: true, admin: true });
    expect(await rejected.json()).toMatchObject({ ok: true, admin: false });

    const texts = sentMessages(calls).map((message) => message.text);
    expect(texts.filter((text) => text.startsWith('Statistika'))).toHaveLength(2);
    expect(texts).toContain('Bu amal faqat administratorlar uchun.');
  });

  it('does not authenticate by username', async () => {
    const { app } = await setupAdminBot({ adminIds: '100', botUsername: 'spoofed_admin' });
    const calls = stubTelegramFetch();

    const response = await postUpdate(
      app,
      messageUpdate({
        updateId: 7,
        messageId: 7,
        chatId: '999',
        fromId: 999,
        username: 'spoofed_admin',
        text: '/messages',
      }),
    );
    const payload = (await response.json()) as { ok: boolean; admin?: boolean };
    const texts = sentMessages(calls).map((message) => message.text);

    expect(payload).toMatchObject({ ok: true, admin: false });
    expect(texts).toContain('Bu amal faqat administratorlar uchun.');
    expect(texts.some((text) => text.startsWith('Xabarlar'))).toBe(false);
  });

  it('protects admin callbacks and serves sections only to allowed IDs', async () => {
    const { app } = await setupAdminBot({ adminIds: '100' });
    const calls = stubTelegramFetch();

    const unauthorized = await postUpdate(
      app,
      callbackUpdate({
        updateId: 8,
        callbackId: 'cb-unauthorized',
        chatId: '999',
        fromId: 999,
        data: 'admin:status',
      }),
    );
    expect(await unauthorized.json()).toMatchObject({ ok: true, admin: false });

    const authorized = await postUpdate(
      app,
      callbackUpdate({
        updateId: 9,
        callbackId: 'cb-authorized',
        chatId: '100',
        fromId: 100,
        data: 'admin:status',
      }),
    );
    expect(await authorized.json()).toMatchObject({
      ok: true,
      admin: true,
      section: 'status',
    });

    const texts = sentMessages(calls).map((message) => message.text);
    expect(texts).toContain('Bu amal faqat administratorlar uchun.');
    expect(texts.some((text) => text.startsWith('Sayt holati'))).toBe(true);
    expect(calls.some((call) => call.url.endsWith('/answerCallbackQuery'))).toBe(true);
  });

  it('denies callbacks when no admin IDs are configured', async () => {
    const { app } = await setupAdminBot({ adminIds: '' });
    const calls = stubTelegramFetch();

    const response = await postUpdate(
      app,
      callbackUpdate({
        updateId: 10,
        callbackId: 'cb-empty',
        chatId: '123',
        fromId: 123,
        data: 'admin:settings',
      }),
    );
    expect(await response.json()).toMatchObject({ ok: true, admin: false });
    expect(sentMessages(calls).some((message) => message.text.startsWith('Bot sozlamalari'))).toBe(
      false,
    );
  });
});
