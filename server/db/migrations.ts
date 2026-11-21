/**
 * Database migrations.
 *
 * Migrations are embedded as strings so they are always available inside
 * serverless bundles (no filesystem dependency at runtime).
 */

export type Migration = {
  id: string;
  sql: string;
};

export const migrations: Migration[] = [
  {
    id: '0001_init',
    sql: `
      create table if not exists admins (
        id uuid primary key,
        email text not null unique,
        name text not null default 'Administrator',
        password_hash text not null,
        totp_secret text,
        totp_enabled boolean not null default false,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );

      create table if not exists sessions (
        id text primary key,
        admin_id uuid not null references admins(id) on delete cascade,
        csrf_token text not null,
        ip text,
        user_agent text,
        created_at timestamptz not null default now(),
        last_seen_at timestamptz not null default now(),
        expires_at timestamptz not null,
        revoked_at timestamptz
      );
      create index if not exists sessions_admin_idx on sessions(admin_id);

      create table if not exists login_attempts (
        id bigserial primary key,
        identifier text not null,
        ip text,
        success boolean not null default false,
        created_at timestamptz not null default now()
      );
      create index if not exists login_attempts_idx on login_attempts(identifier, created_at);

      create table if not exists rate_limits (
        bucket text not null,
        key text not null,
        count integer not null default 0,
        reset_at timestamptz not null,
        primary key (bucket, key)
      );

      create table if not exists media (
        id uuid primary key,
        storage_key text not null unique,
        url text not null,
        filename text not null,
        mime_type text not null,
        size_bytes integer not null,
        width integer,
        height integer,
        format text,
        created_at timestamptz not null default now()
      );

      create table if not exists projects (
        id uuid primary key,
        slug text not null unique,
        title text not null,
        summary text not null default '',
        description text not null default '',
        cover_media_id uuid references media(id) on delete set null,
        cover_url text,
        gallery jsonb not null default '[]'::jsonb,
        category text not null default 'General',
        tags jsonb not null default '[]'::jsonb,
        repo_url text,
        live_url text,
        featured boolean not null default false,
        status text not null default 'draft' check (status in ('draft','published')),
        sort_order integer not null default 0,
        start_date text,
        end_date text,
        seo_title text,
        seo_description text,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        published_at timestamptz
      );
      create index if not exists projects_status_idx on projects(status);
      create index if not exists projects_order_idx on projects(sort_order);

      create table if not exists skills (
        id uuid primary key,
        name text not null,
        category text not null default 'General',
        icon text,
        description text,
        proficiency integer,
        sort_order integer not null default 0,
        visible boolean not null default true,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );

      create table if not exists experiences (
        id uuid primary key,
        company text not null,
        position text not null,
        description text,
        period text,
        kind text not null default 'work' check (kind in ('work','education')),
        link text,
        sort_order integer not null default 0,
        visible boolean not null default true,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );

      create table if not exists services (
        id uuid primary key,
        title text not null,
        description text,
        icon text,
        price text,
        sort_order integer not null default 0,
        visible boolean not null default true,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );

      create table if not exists nav_links (
        id uuid primary key,
        label text not null,
        href text not null,
        location text not null default 'header' check (location in ('header','footer','social')),
        external boolean not null default false,
        sort_order integer not null default 0,
        visible boolean not null default true,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );

      create table if not exists pages (
        id text primary key,
        title text,
        content jsonb not null default '{}'::jsonb,
        seo_title text,
        seo_description text,
        updated_at timestamptz not null default now()
      );

      create table if not exists settings (
        key text primary key,
        value jsonb not null default '{}'::jsonb,
        updated_at timestamptz not null default now()
      );

      create table if not exists messages (
        id uuid primary key,
        name text not null,
        email text not null,
        subject text not null,
        body text not null,
        status text not null default 'unread' check (status in ('unread','read','archived')),
        ip text,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create index if not exists messages_status_idx on messages(status);

      create table if not exists audit_logs (
        id bigserial primary key,
        admin_id uuid references admins(id) on delete set null,
        admin_email text,
        action text not null,
        entity_type text,
        entity_id text,
        metadata jsonb,
        ip text,
        created_at timestamptz not null default now()
      );
      create index if not exists audit_logs_created_idx on audit_logs(created_at desc);
    `,
  },
  {
    id: '0002_conversation_crm',
    sql: `
      create table if not exists conversations (
        id uuid primary key,
        subject text not null default 'Website enquiry',
        status text not null default 'open' check (status in ('open','pending','archived')),
        channel text not null default 'web' check (channel in ('web','email','telegram','sms')),
        visitor_name text not null default 'Visitor',
        visitor_email text,
        visitor_phone text,
        visitor_ip text,
        telegram_chat_id text,
        telegram_status text not null default 'not_connected' check (telegram_status in ('not_connected','pending','connected','expired')),
        sms_consent_at timestamptz,
        sms_consent_source text,
        unread boolean not null default true,
        legacy_message_id uuid unique references messages(id) on delete set null,
        last_message_at timestamptz not null default now(),
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create index if not exists conversations_status_idx on conversations(status);
      create index if not exists conversations_channel_idx on conversations(channel);
      create index if not exists conversations_last_message_idx on conversations(last_message_at desc);
      create index if not exists conversations_unread_idx on conversations(unread) where unread = true;
      create index if not exists conversations_email_idx on conversations(lower(visitor_email));

      create table if not exists chat_messages (
        id uuid primary key,
        conversation_id uuid not null references conversations(id) on delete cascade,
        direction text not null check (direction in ('inbound','outbound','system')),
        sender_type text not null check (sender_type in ('visitor','admin','system','provider')),
        sender_id text,
        sender_name text,
        body text not null,
        channel text not null default 'web' check (channel in ('web','email','telegram','sms','system')),
        provider text,
        provider_message_id text,
        delivery_status text not null default 'sent' check (delivery_status in ('pending','sent','delivered','failed','bounced')),
        delivery_error text,
        idempotency_key text unique,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create index if not exists chat_messages_conversation_idx on chat_messages(conversation_id, created_at);
      create index if not exists chat_messages_provider_id_idx on chat_messages(provider_message_id);

      create table if not exists conversation_participants (
        id uuid primary key,
        conversation_id uuid not null references conversations(id) on delete cascade,
        participant_type text not null check (participant_type in ('visitor','admin')),
        participant_id text not null,
        last_read_at timestamptz,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        unique (conversation_id, participant_type, participant_id)
      );
      create index if not exists conversation_participants_conversation_idx on conversation_participants(conversation_id);

      create table if not exists conversation_notes (
        id uuid primary key,
        conversation_id uuid not null references conversations(id) on delete cascade,
        admin_id uuid references admins(id) on delete set null,
        admin_email text,
        body text not null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create index if not exists conversation_notes_conversation_idx on conversation_notes(conversation_id, created_at desc);

      create table if not exists message_deliveries (
        id uuid primary key,
        message_id uuid not null references chat_messages(id) on delete cascade,
        channel text not null check (channel in ('email','telegram','sms')),
        provider text not null,
        provider_message_id text,
        status text not null default 'pending' check (status in ('pending','sent','delivered','failed','bounced')),
        attempt integer not null default 1,
        provider_response jsonb,
        error text,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create index if not exists message_deliveries_message_idx on message_deliveries(message_id, created_at desc);

      create table if not exists message_attachments (
        id uuid primary key,
        message_id uuid not null references chat_messages(id) on delete cascade,
        media_id uuid references media(id) on delete set null,
        storage_key text,
        filename text not null,
        mime_type text not null,
        size_bytes integer not null,
        created_at timestamptz not null default now()
      );
      create index if not exists message_attachments_message_idx on message_attachments(message_id);

      create table if not exists telegram_connections (
        id uuid primary key,
        conversation_id uuid references conversations(id) on delete set null,
        visitor_email text,
        token_hash text not null unique,
        chat_id text unique,
        status text not null default 'pending' check (status in ('pending','connected','expired')),
        expires_at timestamptz not null,
        created_at timestamptz not null default now(),
        connected_at timestamptz,
        used_at timestamptz
      );
      create index if not exists telegram_connections_conversation_idx on telegram_connections(conversation_id);

      create table if not exists message_outbox (
        id uuid primary key,
        message_id uuid not null references chat_messages(id) on delete cascade,
        channel text not null check (channel in ('email','telegram','sms')),
        provider text not null,
        payload jsonb not null default '{}'::jsonb,
        status text not null default 'pending' check (status in ('pending','processing','sent','failed','dead')),
        attempts integer not null default 0,
        next_attempt_at timestamptz not null default now(),
        idempotency_key text not null unique,
        provider_message_id text,
        last_error text,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
      );
      create index if not exists message_outbox_due_idx on message_outbox(status, next_attempt_at);
      create index if not exists message_outbox_message_idx on message_outbox(message_id);

      create table if not exists provider_webhook_events (
        id text primary key,
        provider text not null,
        event_type text not null,
        payload jsonb not null default '{}'::jsonb,
        created_at timestamptz not null default now()
      );

      create table if not exists integration_status (
        provider text primary key,
        last_check_at timestamptz,
        last_success_at timestamptz,
        last_error text,
        metadata jsonb not null default '{}'::jsonb,
        updated_at timestamptz not null default now()
      );

      insert into conversations (
        id, subject, status, channel, visitor_name, visitor_email, visitor_ip,
        unread, legacy_message_id, last_message_at, created_at, updated_at
      )
      select
        md5('conversation:' || m.id::text)::uuid,
        m.subject,
        case when m.status = 'archived' then 'archived' else 'open' end,
        'web',
        m.name,
        m.email,
        m.ip,
        m.status = 'unread',
        m.id,
        m.created_at,
        m.created_at,
        m.updated_at
      from messages m
      where not exists (
        select 1 from conversations c where c.legacy_message_id = m.id
      );

      insert into chat_messages (
        id, conversation_id, direction, sender_type, sender_name, body, channel,
        delivery_status, idempotency_key, created_at, updated_at
      )
      select
        md5('chat-message:' || m.id::text)::uuid,
        md5('conversation:' || m.id::text)::uuid,
        'inbound',
        'visitor',
        m.name,
        m.body,
        'web',
        'sent',
        'legacy:' || m.id::text,
        m.created_at,
        m.updated_at
      from messages m
      where not exists (
        select 1 from chat_messages cm where cm.idempotency_key = 'legacy:' || m.id::text
      );

      insert into conversation_participants (
        id, conversation_id, participant_type, participant_id, last_read_at
      )
      select
        md5('participant:' || m.id::text)::uuid,
        md5('conversation:' || m.id::text)::uuid,
        'visitor',
        lower(m.email),
        case when m.status = 'read' then m.updated_at else null end
      from messages m
      where not exists (
        select 1 from conversation_participants p
        where p.conversation_id = md5('conversation:' || m.id::text)::uuid
          and p.participant_type = 'visitor'
          and p.participant_id = lower(m.email)
      );
    `,
  },
  {
    id: '0003_outbox_claim',
    sql: `
      alter table message_outbox add column if not exists processing_started_at timestamptz;
      create index if not exists message_outbox_claim_idx
        on message_outbox(status, next_attempt_at, processing_started_at);

      update projects
      set cover_url = replace(replace(replace(replace(
            coalesce(cover_url, ''),
            '/images/project-ph-1.jpeg', '/images/project-ph-1.avif'),
            '/images/project-ph-2.jpeg', '/images/project-ph-2.avif'),
            '/images/project-ph-3.jpeg', '/images/project-ph-3.avif'),
            '/images/project-ph-4.jpeg', '/images/project-ph-4.avif'),
          gallery = replace(replace(replace(replace(
            gallery::text,
            '/images/project-ph-1.jpeg', '/images/project-ph-1.avif'),
            '/images/project-ph-2.jpeg', '/images/project-ph-2.avif'),
            '/images/project-ph-3.jpeg', '/images/project-ph-3.avif'),
            '/images/project-ph-4.jpeg', '/images/project-ph-4.avif')::jsonb
      where cover_url like '/images/project-ph-%.jpeg'
         or gallery::text like '%/images/project-ph-%.jpeg%';
    `,
  },
];
