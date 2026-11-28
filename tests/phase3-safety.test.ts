import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readSource = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('phase 3 source safety', () => {
  it('adds CRM tables with a non-destructive legacy backfill', () => {
    const migrations = readSource('server/db/migrations.ts');
    for (const table of [
      'conversations',
      'chat_messages',
      'message_deliveries',
      'message_attachments',
      'message_outbox',
      'provider_webhook_events',
      'integration_status',
    ]) {
      expect(migrations).toContain(table);
    }
    expect(migrations).toContain('legacy_message_id');
    expect(migrations).toContain('legacy:');
    expect(migrations).not.toMatch(/drop\s+table/i);
    expect(migrations).not.toMatch(/truncate/i);
  });

  it('mounts webhook and admin conversation APIs', () => {
    const app = readSource('server/app.ts');
    expect(app).toContain("app.route('/api/webhooks'");
    expect(app).toContain("admin.route('/conversations'");
  });

  it('exposes the real CRM admin screens and keeps the legacy inbox route', () => {
    const shell = readSource('src/admin/AdminShell.tsx');
    expect(shell).toContain("path='chats'");
    expect(shell).toContain("path='contacts'");
    expect(shell).toContain("path='messages/legacy'");
  });

  it('uses idempotency and explicit SMS consent on the public contact form', () => {
    const contact = readSource('src/components/sections/Contact.tsx');
    expect(contact).toContain("'x-idempotency-key'");
    expect(contact).toContain('smsConsent');
  });

  it('does not expose provider secrets to frontend code', () => {
    const files = [
      'src/admin/admin-api.ts',
      'src/admin/pages/ChatInboxPage.tsx',
      'src/admin/pages/SettingsPage.tsx',
      'src/components/sections/Contact.tsx',
    ];
    for (const file of files) {
      const source = readSource(file);
      expect(source).not.toContain('EMAIL_PROVIDER_API_KEY');
      expect(source).not.toContain('TELEGRAM_BOT_TOKEN');
      expect(source).not.toContain('SMS_PROVIDER_API_KEY');
    }
  });

  it('ignores local environment files while keeping the example tracked', () => {
    const ignore = readSource('.gitignore');
    expect(ignore).toContain('.env.*');
    expect(ignore).toContain('!.env.example');
  });

  it('adds a non-destructive outbox claim migration', () => {
    const migrations = readSource('server/db/migrations.ts');
    expect(migrations).toContain("id: '0003_outbox_claim'");
    expect(migrations).toContain('processing_started_at');
    expect(migrations).toContain('message_outbox_claim_idx');
    expect(migrations).not.toMatch(/drop\s+column/i);
  });

  it('uses an external secret-protected outbox scheduler on Vercel Hobby', () => {
    const app = readSource('server/app.ts');
    const vercel = JSON.parse(readSource('vercel.json')) as Record<string, unknown>;
    const example = readSource('.env.example');
    const scheduler = readSource('docs/EXTERNAL_SCHEDULER.md');

    expect(app).toContain("app.route('/api/cron/outbox', outboxRoutes)");
    expect(vercel).not.toHaveProperty('crons');
    expect(scheduler).toContain('GET https://<deployment-domain>/api/cron/outbox');
    expect(scheduler).toContain('Authorization: Bearer <CRON_SECRET>');
    expect(example).toContain('CRON_SECRET=');
    expect(example).toContain('OUTBOX_CLAIM_LEASE_SECONDS=');
  });
});
