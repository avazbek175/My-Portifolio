/**
 * API response types shared between the public site and the admin panel.
 * These mirror the shapes returned by the Hono backend.
 */

export type ProjectStatus = 'draft' | 'published';

export type Project = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  coverMediaId: string | null;
  coverUrl: string | null;
  gallery: string[];
  category: string;
  tags: string[];
  repoUrl: string | null;
  liveUrl: string | null;
  featured: boolean;
  status: ProjectStatus;
  sortOrder: number;
  startDate: string | null;
  endDate: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
};

export type Skill = {
  id: string;
  name: string;
  category: string;
  icon: string | null;
  description: string | null;
  proficiency: number | null;
  sortOrder: number;
  visible: boolean;
};

export type Experience = {
  id: string;
  company: string;
  position: string;
  description: string | null;
  period: string | null;
  kind: 'work' | 'education';
  link: string | null;
  sortOrder: number;
  visible: boolean;
};

export type ServiceItem = {
  id: string;
  title: string;
  description: string | null;
  icon: string | null;
  price: string | null;
  sortOrder: number;
  visible: boolean;
};

export type NavLink = {
  id: string;
  label: string;
  href: string;
  location: 'header' | 'footer' | 'social';
  external: boolean;
  sortOrder: number;
  visible: boolean;
};

export type Page = {
  id: string;
  title: string | null;
  content: Record<string, unknown>;
  seoTitle: string | null;
  seoDescription: string | null;
  updatedAt: string;
};

export type PublicPageMeta = {
  title: string;
  seoTitle: string;
  seoDescription: string;
};

export type PublicContent = {
  settings: Record<string, Record<string, unknown>>;
  pages: {
    home: Record<string, unknown> | null;
    about: Record<string, unknown> | null;
    contact: Record<string, unknown> | null;
  };
  pageMeta: {
    home: PublicPageMeta;
    about: PublicPageMeta;
    contact: PublicPageMeta;
  };
  nav: {
    header: NavLink[];
    footer: NavLink[];
    social: NavLink[];
  };
  skills: Skill[];
  experiences: Experience[];
  services: ServiceItem[];
  projects: Project[];
};

export type Admin = {
  id: string;
  email: string;
  name: string;
  totp_enabled: boolean;
  created_at: string;
  updated_at: string;
};

export type SessionSummary = {
  id: string;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  current: boolean;
};

export type MediaItem = {
  id: string;
  url: string;
  storageKey: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  format: string | null;
  createdAt: string;
};

export type MessageStatus = 'unread' | 'read' | 'archived';

export type Message = {
  id: string;
  name: string;
  email: string;
  subject: string;
  body: string;
  status: MessageStatus;
  createdAt: string;
  updatedAt: string;
};

export type ConversationStatus = 'open' | 'pending' | 'archived';
export type ConversationChannel = 'web' | 'email' | 'telegram' | 'sms';
export type MessageChannel = 'email' | 'telegram' | 'sms';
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

export type ConversationStats = {
  total: number;
  unread: number;
  open: number;
  archived: number;
  channels: Record<ConversationChannel, number>;
};

export type ContactSummary = {
  name: string;
  email: string;
  phone: string | null;
  telegramStatus: string;
  conversations: number;
  lastActivityAt: string;
};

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

export type AuditEntry = {
  id: number;
  admin_email: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  metadata: Record<string, unknown> | null;
  ip: string | null;
  created_at: string;
};

export type DashboardStats = {
  projects: { total: number; published: number; draft: number; featured: number };
  media: { total: number; totalBytes: number };
  messages: { total: number; unread: number };
  conversations: { total: number; unread: number; open: number; archived: number };
  recentProjects: Array<{
    id: string;
    title: string;
    status: ProjectStatus;
    updatedAt: string;
  }>;
  recentMessages: Array<{
    id: string;
    name: string;
    subject: string;
    status: MessageStatus;
    createdAt: string;
  }>;
  recentConversations: Array<{
    id: string;
    name: string;
    subject: string;
    channel: string;
    unread: boolean;
    lastMessageAt: string;
  }>;
  recentMedia: Array<{
    id: string;
    filename: string;
    url: string;
    createdAt: string;
  }>;
};

export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};
