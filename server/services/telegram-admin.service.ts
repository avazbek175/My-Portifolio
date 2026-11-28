import { createHash } from 'node:crypto';
import { env } from '../env';
import { getConversationStats, listContacts } from './conversations.service';
import { getAdapter } from './messaging';

type FetchLike = typeof fetch;

export const TELEGRAM_ADMIN_SECTIONS = [
  { action: 'messages', label: 'Xabarlar', command: 'messages' },
  { action: 'clients', label: 'Mijozlar', command: 'clients' },
  { action: 'stats', label: 'Statistika', command: 'stats' },
  { action: 'settings', label: 'Bot sozlamalari', command: 'settings' },
  { action: 'status', label: 'Sayt holati', command: 'status' },
] as const;

type TelegramAdminSection = (typeof TELEGRAM_ADMIN_SECTIONS)[number]['action'];

export type TelegramAdminCommandResult = {
  handled: boolean;
  admin: boolean;
  menu?: boolean;
  section?: TelegramAdminSection;
};

export type TelegramAdminCallbackResult = {
  handled: boolean;
  admin: boolean;
  section?: TelegramAdminSection;
};

const sectionByCommand = new Map<string, TelegramAdminSection>(
  TELEGRAM_ADMIN_SECTIONS.map((section) => [section.command, section.action]),
);

export const parseTelegramCommand = (
  text: string,
): { name: string; argument: string | null } | null => {
  const match = text.trim().match(/^\/([A-Za-z][A-Za-z0-9_]*)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/);
  if (!match) return null;
  return { name: match[1]!.toLowerCase(), argument: match[2]?.trim() || null };
};

export const isTelegramAdmin = (userId: string | number | null | undefined): boolean => {
  if (userId === null || userId === undefined) return false;
  const value = typeof userId === 'number' ? String(userId) : userId.trim();
  if (!/^[1-9]\d{0,18}$/.test(value)) return false;
  return env.messaging.telegram.adminIds.includes(value);
};

const adminKeyboard = () => ({
  inline_keyboard: [
    [
      { text: 'Xabarlar', callback_data: 'admin:messages' },
      { text: 'Mijozlar', callback_data: 'admin:clients' },
    ],
    [
      { text: 'Statistika', callback_data: 'admin:stats' },
      { text: 'Bot sozlamalari', callback_data: 'admin:settings' },
    ],
    [{ text: 'Sayt holati', callback_data: 'admin:status' }],
  ],
});

const ADMIN_MENU_TEXT =
  'Admin menyusi\n\n' +
  'Bo‘limlarni tanlang yoki buyruqlardan foydalaning:\n' +
  '/messages — Xabarlar\n' +
  '/clients — Mijozlar\n' +
  '/stats — Statistika\n' +
  '/settings — Bot sozlamalari\n' +
  '/status — Sayt holati';

const WELCOME_TEXT =
  'Assalomu alaykum! Bu portfel saytining mijozlar bo‘limi. ' +
  'Savolingizni yozing, administrator javob beradi.';

const UNAUTHORIZED_TEXT = 'Bu amal faqat administratorlar uchun.';

const sendText = async (
  chatId: string,
  body: string,
  fetchImpl: FetchLike,
  replyMarkup?: Record<string, unknown>,
): Promise<boolean> => {
  const idempotencyKey = createHash('sha256')
    .update(`${chatId}:${Date.now()}:${body}`)
    .digest('hex');
  const result = await getAdapter('telegram', {}, fetchImpl).send({
    to: chatId,
    body,
    idempotencyKey,
    ...(replyMarkup ? { replyMarkup } : {}),
  });
  return result.ok;
};

const answerCallback = async (
  callbackId: string,
  text: string,
  fetchImpl: FetchLike,
): Promise<void> => {
  const { botToken, apiBaseUrl } = env.messaging.telegram;
  if (!botToken) return;
  try {
    await fetchImpl(`${apiBaseUrl}/bot${botToken}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        callback_query_id: callbackId,
        text: text.slice(0, 200),
        show_alert: false,
      }),
    });
  } catch {
    return;
  }
};

const sectionText = async (section: TelegramAdminSection): Promise<string> => {
  if (section === 'settings') {
    return (
      'Bot sozlamalari\n\n' +
      `Telegram token: ${env.messaging.telegram.botToken ? 'sozlangan' : 'sozlanmagan'}\n` +
      `Webhook secret: ${env.messaging.telegram.webhookSecret ? 'sozlangan' : 'sozlanmagan'}\n` +
      `Admin ID soni: ${env.messaging.telegram.adminIds.length}\n` +
      `API manzili: ${env.messaging.telegram.apiBaseUrl}`
    );
  }
  if (section === 'status') {
    return (
      'Sayt holati\n\n' +
      `Muhit: ${env.nodeEnv}\n` +
      `Storage: ${env.storage.driver}\n` +
      `CRM: ${env.databaseUrl ? 'tashqi database' : 'ichki database'}`
    );
  }

  const stats = await getConversationStats();
  if (section === 'messages') {
    return (
      'Xabarlar\n\n' +
      `Jami suhbat: ${stats.total}\n` +
      `O‘qilmagan: ${stats.unread}\n` +
      `Ochiq: ${stats.open}\n` +
      `Arxivlangan: ${stats.archived}`
    );
  }
  if (section === 'stats') {
    return (
      'Statistika\n\n' +
      `Web: ${stats.channels.web}\n` +
      `Email: ${stats.channels.email}\n` +
      `Telegram: ${stats.channels.telegram}\n` +
      `SMS: ${stats.channels.sms}`
    );
  }

  const contacts = await listContacts();
  const linked = contacts.filter((contact) => contact.telegramStatus === 'connected').length;
  return `Mijozlar\n\nJami mijoz: ${contacts.length}\nTelegram ulangan: ${linked}`;
};

export const sendTelegramAdminMenu = async (
  chatId: string,
  fetchImpl: FetchLike = fetch,
): Promise<boolean> => sendText(chatId, ADMIN_MENU_TEXT, fetchImpl, adminKeyboard());

export const handleTelegramAdminCommand = async (input: {
  text: string;
  chatId: string;
  fromId: string | number | null | undefined;
  fetchImpl?: FetchLike;
}): Promise<TelegramAdminCommandResult> => {
  const command = parseTelegramCommand(input.text);
  if (!command) return { handled: false, admin: isTelegramAdmin(input.fromId) };

  const fetchImpl = input.fetchImpl ?? fetch;
  const admin = isTelegramAdmin(input.fromId);

  if (command.name === 'start') {
    if (admin) {
      await sendTelegramAdminMenu(input.chatId, fetchImpl);
      return { handled: true, admin: true, menu: true };
    }
    await sendText(input.chatId, WELCOME_TEXT, fetchImpl);
    return { handled: true, admin: false };
  }

  if (!admin) {
    await sendText(input.chatId, UNAUTHORIZED_TEXT, fetchImpl);
    return { handled: true, admin: false };
  }

  const section = sectionByCommand.get(command.name);
  if (!section) {
    await sendText(input.chatId, 'Noma’lum buyruq. Menyu uchun /start yuboring.', fetchImpl);
    return { handled: true, admin: true };
  }

  await sendText(input.chatId, await sectionText(section), fetchImpl, adminKeyboard());
  return { handled: true, admin: true, section };
};

export const handleTelegramAdminCallback = async (input: {
  callbackId: string;
  data: string | null;
  chatId: string | null;
  fromId: string | number | null | undefined;
  fetchImpl?: FetchLike;
}): Promise<TelegramAdminCallbackResult> => {
  const fetchImpl = input.fetchImpl ?? fetch;
  const admin = isTelegramAdmin(input.fromId);

  if (!admin) {
    await answerCallback(input.callbackId, 'Ruxsat etilmadi', fetchImpl);
    if (input.chatId) await sendText(input.chatId, UNAUTHORIZED_TEXT, fetchImpl);
    return { handled: true, admin: false };
  }

  await answerCallback(input.callbackId, 'OK', fetchImpl);
  const action = input.data?.startsWith('admin:') ? input.data.slice(6) : null;
  const section = action
    ? TELEGRAM_ADMIN_SECTIONS.find((item) => item.action === action)
    : undefined;
  if (!input.chatId) return { handled: true, admin: true };
  if (!section) {
    await sendText(input.chatId, 'Noma’lum bo‘lim. Menyu uchun /start yuboring.', fetchImpl);
    return { handled: true, admin: true };
  }
  await sendText(input.chatId, await sectionText(section.action), fetchImpl, adminKeyboard());
  return { handled: true, admin: true, section: section.action };
};
