# Telegram Integration Audit

Audit date: 2026-11-28  
Scope: Telegram bot integration with admin Chats CRM, webhook processing, outbound replies, contact/conversation linking, and Integrations status reporting.

## 0. Audit constraints

- Actual source was inspected directly; previous reports were used only as context.
- No Telegram API call was made.
- No real email, Telegram, or SMS message was sent.
- No production environment or production database was accessed.
- No token, secret, or credential value was printed or logged.
- No production deployment was performed.
- No application code was changed during this audit. The only file created is this report.

Local environment check: only `.env.example` exists; no local `.env` file with real values.

## 1. Audit results summary

| # | Check | Verdict |
| --- | --- | --- |
| 1 | Bot token server tomonidan to‘g‘ri o‘qilayaptimi? | Kod to‘g‘ri o‘qiydi, lekin token haqiqiyligi hech qayerda tekshirilmaydi. `Configured` degani faqat env var borligini anglatadi. |
| 2 | Telegram webhook URL endpoint mavjudmi? | Ha, `POST /api/webhooks/telegram` mavjud va mount qilingan. Lekin kodda `setWebhook` yo‘q; Telegram tomonda webhook ro‘yxatdan o‘tganligi tasdiqlanmaydi. |
| 3 | HTTPS va secret token tekshiruvi to‘g‘ri ishlaydimi? | Secret header tekshiruvi timing-safe va to‘g‘ri. Lekin hozirgi holatda `TELEGRAM_WEBHOOK_SECRET` yo‘q, shuning uchun endpoint barcha update larni `503` bilan rad etadi. |
| 4 | Webhook xabarlarni CRM `conversations` / `chat_messages` ga yozadimi? | Faqat avval bog‘langan conversation uchun `chat_messages` ga yozadi. Noma’lum chat uchun yangi conversation yaratmaydi; xabar jim tashlab yuboriladi. |
| 5 | Admin javobi Telegram orqali mijozga yetkaziladimi? | Kod yo‘li mavjud: reply → outbox → Telegram adapter → `sendMessage`. Lekin live tasdiqlash yo‘q va Telegram idempotency headerini qo‘llab-quvvatlamaydi. |
| 6 | Telegram user bilan CRM contact/conversation bog‘lanish mexanizmi ishlaydimi? | Conversation darajasida ishlaydi: hashed one-time token, 15 daqiqa, `chat_id` saqlanadi. Contact darajasida to‘g‘ridan-to‘g‘ri bog‘lanish yo‘q. |
| 7 | Connect link va bot `/start` jarayoni to‘g‘ri ishlaydimi? | Deep-link Token bilan ishlaydi. Oddiy `/start` ga hech qanday javob yoki yo‘naltirish yo‘q. |
| 8 | Webhook statusi haqiqiy Telegram API holatidan olinadimi? | Yo‘q. `webhookConfigured` faqat `TELEGRAM_WEBHOOK_SECRET` mavjudligiga asoslanadi; `getWebhookInfo` chaqirilmaydi. |

Overall: **Telegram integration code exists and is structurally close to working, but it is not operational in the reported environment.** The reported `Webhook: not configured` state is a release-blocking configuration gap, and the UI does not reflect real Telegram webhook state.

## 2. Detailed audit

### 2.1 Bot token reading

Evidence:

- `server/env.ts:174-180` reads:
  - `TELEGRAM_BOT_TOKEN`
  - `TELEGRAM_BOT_USERNAME`
  - `TELEGRAM_WEBHOOK_SECRET`
  - `TELEGRAM_API_BASE_URL` with default `https://api.telegram.org`
- `server/services/messaging.ts:112-133` builds the Telegram adapter using `botToken`.
- `server/services/messaging.ts:171-188` treats Telegram as configured when bot token **and** bot username are present.
- `server/env.ts:208-227` production validation does not require Telegram variables, which is correct because Telegram is optional.

Findings:

- Reading/trimming is correct.
- Bot username is normalized by removing a leading `@`, which is correct for `https://t.me/<bot>?start=...`.
- No `getMe` call exists. A revoked, malformed, or wrong token still shows `Configured`.
- Token validity cannot be audited locally because no real env value is present and no external call is allowed in this audit.

### 2.2 Webhook endpoint

Evidence:

- `server/routes/webhooks.ts:117-168` defines `POST /telegram`.
- `server/app.ts:51` mounts it as `/api/webhooks`.
- `vercel.json:7` rewrites `/api/:path*` to the bundled API function.
- Search across the repository found no `setWebhook`, `getWebhookInfo`, or `deleteWebhook` calls.

Findings:

- The receiver endpoint exists and is reachable through the standard API rewrite.
- Telegram must be configured externally to POST updates to `https://<deployment-domain>/api/webhooks/telegram`.
- There is no code path that registers, verifies, or repairs that webhook URL.
- There is no documentation file for Telegram webhook registration in the repository.

### 2.3 HTTPS and secret token verification

Evidence:

- `server/routes/webhooks.ts:118-122`:
  - returns `503 webhook_not_configured` if secret is absent;
  - verifies `x-telegram-bot-api-secret-token` with `verifySharedSecret`.
- `server/lib/webhooks.ts:30-36` uses `timingSafeEqual` for shared-secret comparison.
- `tests/webhooks.test.ts:21-25` covers the helper only, not the HTTP endpoint.

Findings:

- The secret-token comparison itself is correct and timing-safe.
- Missing secret fails closed with `503`.
- Invalid or missing header fails with `401`.
- With the reported `Webhook: not configured`, every Telegram update is rejected with `503`; inbound CRM processing cannot work.
- Telegram requires secret tokens between 1 and 256 characters. The code does not validate that range.
- Vercel provides HTTPS for the deployed endpoint, but the code does not independently assert an HTTPS request.
- `TELEGRAM_API_BASE_URL` can be overridden to an `http://` value; that would put the bot token in a plaintext URL path on outbound calls.

### 2.4 Inbound webhook → CRM writes

Evidence:

- `server/routes/webhooks.ts:124-140` parses `message` / `edited_message`, text/caption, chat id, message id, and records provider events idempotently.
- `server/routes/webhooks.ts:161-167` calls `addTelegramInbound`.
- `server/services/conversations.service.ts:768-807` finds a conversation by `telegram_chat_id` where `telegram_status = 'connected'`, inserts `chat_messages`, and updates `unread`, `last_message_at`, `updated_at`.

Findings:

- Normal text messages from a connected chat are written to `chat_messages` correctly.
- Duplicate Telegram updates are protected by `provider_webhook_events` and `chat_messages.idempotency_key = telegram:<message_id>`.
- Unknown chats are not written anywhere; `addTelegramInbound` returns `false` and the webhook still responds `200 { ok:true, handled:false }`.
- No new `conversations` row is created from an inbound Telegram message.
- `edited_message` is parsed but effectively ignored because it shares the original `message_id` and dedupe key.
- Media without caption, service messages, callbacks, and location/contact messages are ignored.

### 2.5 Outbound admin reply → Telegram delivery

Evidence:

- `server/routes/conversations.ts:112-151` handles admin replies with rate limiting and idempotency.
- `server/services/conversations.service.ts:479-494` resolves Telegram destination from `conversations.telegram_chat_id` and requires `telegram_status = 'connected'`.
- `server/services/conversations.service.ts:549-610` writes `chat_messages`, `message_deliveries`, and `message_outbox`.
- `server/services/messaging.ts:112-133` posts to `${TELEGRAM_API_BASE_URL}/bot<token>/sendMessage`.
- `server/services/messaging.ts:274-365` processes the outbox with claims, retries, and dead-lettering.

Findings:

- The intended delivery path exists and is consistent with Email/SMS architecture.
- The outbox preserves CRM isolation: a failed/unconfigured Telegram channel writes an honest failed message instead of faking delivery.
- No live end-to-end test exists; no real message was sent during this audit.
- Telegram does not honor arbitrary `x-idempotency-key` headers. If Telegram accepts a message but the local DB update fails, a retry can duplicate delivery.
- Provider errors are stored in `delivery_error` / `last_error` through `safeError`. That helper only normalizes whitespace and truncates to 300 characters; it does not redact tokens or secrets.

### 2.6 Telegram user ↔ CRM contact/conversation linking

Evidence:

- `server/db/migrations.ts:289-301` defines `telegram_connections` with unique hashed token and unique chat id.
- `server/services/conversations.service.ts:693-711` creates a 32-byte base64url token, hashes it with SHA-256, stores it for 15 minutes, and returns a Telegram deep link.
- `server/services/conversations.service.ts:713-766` consumes the token, stores `chat_id`, sets `conversations.telegram_status = 'connected'`, and inserts a system message.
- `src/admin/pages/ChatInboxPage.tsx:707-724` exposes “Create Telegram link”.

Findings:

- Link creation and consumption logic is sound: token is hashed at rest, single-use (`used_at`), expiry-checked, and chat id uniqueness is enforced.
- Linking is conversation-level only. `telegram_connections.visitor_email` is stored but not used to update or match a CRM contact record.
- `createTelegramToken` inserts the DB row before checking `TELEGRAM_BOT_USERNAME`; if username is missing, it throws after leaving a pending token row.
- `conversations.telegram_status` is not set to `pending` when a link is created.
- Expired pending tokens are filtered out by query but never marked `expired` or cleaned up.
- Any DB error during connect is mapped generically to `409 telegram_chat_conflict`, which can hide real failures.

### 2.7 Connect link and `/start`

Evidence:

- `src/admin/admin-api.ts:208-210` calls the admin token endpoint.
- `server/routes/conversations.ts:178-197` protects token creation behind admin auth and records audit.
- `server/routes/webhooks.ts:145-159` matches `/start(?:@\S+)?\s+([A-Za-z0-9_-]{20,200})` and calls `connectTelegram`.
- Generated token length is ~43 base64url characters, which fits the regex.

Findings:

- Deep-link flow is implemented correctly: admin creates link → visitor opens Telegram → `/start <token>` → webhook connects chat.
- Plain `/start` without a token is treated as a normal inbound message. Since no conversation is linked, it is dropped with `handled:false`.
- There is no welcome message, no expired-token explanation, and no fallback instruction to the visitor.
- If `/start` token is invalid or expired, `connectTelegram` throws `400`; Telegram sees non-2xx and may retry the same update.

### 2.8 Integrations status accuracy

Evidence:

- `server/routes/conversations.ts:68-69` exposes `GET /api/admin/conversations/integrations`.
- `server/services/messaging.ts:171-188` computes `configured` from env presence.
- `server/services/messaging.ts:194-223` computes `webhookConfigured` only as `Boolean(env.messaging.telegram.webhookSecret)`.
- `src/admin/pages/SettingsPage.tsx:268-273` renders `Configured` and `Webhook: configured / not configured`.
- `src/admin/pages/SettingsPage.tsx:279-285` renders `lastError` and `lastSuccessAt` from the `integration_status` DB table.

Findings:

- `Telegram: Configured` means token + username env vars are present, not that Telegram accepts the token.
- `Webhook: not configured` means `TELEGRAM_WEBHOOK_SECRET` is absent from the runtime env, not that Telegram API reports no webhook.
- There is no `getWebhookInfo` call, no expected URL comparison, no webhook registration timestamp, and no API-derived `pending_update_count` or `last_error`.
- `integration_status.last_check_at` is updated only by send attempts, not by webhook health checks.

## 3. Classified findings

### Critical

- **C-1 — Telegram webhook secret is missing in the reported runtime.** The webhook route returns `503` for every update (`server/routes/webhooks.ts:118-122`). Inbound Telegram → CRM processing is impossible until `TELEGRAM_WEBHOOK_SECRET` is set in the runtime environment and the same value is registered as Telegram webhook `secret_token`.
- **C-2 — No webhook registration or verification path exists.** No `setWebhook`/`getWebhookInfo` code or operational documentation was found. The endpoint exists, but the project cannot confirm Telegram is actually POSTing to `https://<deployment-domain>/api/webhooks/telegram`.

### High

- **H-1 — Integrations status is not derived from Telegram API.** It is env-only (`server/services/messaging.ts:171-223`). The UI can show a misleading “Configured” state while the token is invalid or the webhook is absent.
- **H-2 — Token validity is never checked.** No `getMe` call exists. A revoked token still shows as configured.
- **H-3 — Unlinked Telegram messages are silently dropped.** `addTelegramInbound` returns `false` for unknown chats and no new CRM conversation is created (`server/services/conversations.service.ts:775-780`).
- **H-4 — No regression tests cover Telegram connect, webhook-to-CRM writes, or Telegram outbound adapter.** Existing tests only cover `verifySharedSecret` and an unavailable-channel reply.
- **H-5 — Sensitive error redaction is not implemented.** Bot token may appear in request URLs; `safeError` does not redact `bot<token>` or secret values before storing/logging errors (`server/services/messaging.ts:37-40`, `server/app.ts:88-94`).

### Medium

- **M-1 — Plain `/start` has no user-facing behavior.** Only deep-linked `/start <token>` is handled.
- **M-2 — `TELEGRAM_API_BASE_URL` is not HTTPS-enforced.** An HTTP override would expose the bot token in transit.
- **M-3 — Telegram ignores application idempotency headers.** Partial send/DB failure can produce duplicate deliveries.
- **M-4 — Connect-link lifecycle is incomplete.** Pending token row is written before username validation, conversation status is not set to `pending`, and expired rows are never cleaned/marked.
- **M-5 — Secret token constraints are not validated.** Telegram requires 1–256 characters for webhook secret tokens.
- **M-6 — Edited messages, media without caption, and non-text updates are ignored.**
- **M-7 — Documentation is inconsistent.** `.env.example:67` still mentions Vercel Cron, and older audit reports describe Telegram as absent. These are stale, not runtime bugs.

## 4. Safe fix plan

No fix was applied during the initial audit. The following plan preserves current architecture and avoids changing Email, SMS, or CRM behavior. Implementation status after continuation is recorded in section 7.

### Phase A — Configuration only, staging first

1. In a staging environment only, set `TELEGRAM_WEBHOOK_SECRET` from a secret manager. Do not paste it into `.env`, chat, logs, or repository files.
2. Register the webhook with Telegram using the documented Bot API method:

   ```text
   POST https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook
   url = https://<staging-domain>/api/webhooks/telegram
   secret_token = <TELEGRAM_WEBHOOK_SECRET>
   allowed_updates = ["message", "edited_message"]
   ```

3. Verify with `getWebhookInfo` that the returned `url` matches the expected staging URL and that `pending_update_count` is not growing. Do not print the token or secret.
4. Send no real user messages. Use only Telegram's webhook/diagnostic endpoints and a non-production bot/chat if a test is required.
5. Only after staging verification, repeat configuration for production in a separately approved change window.

### Phase B — Security hardening

1. Add a central redaction helper for Telegram bot tokens and webhook secrets.
2. Apply redaction before:
   - logging errors in `server/app.ts`;
   - storing `integration_status.last_error`;
   - storing `chat_messages.delivery_error`.
3. Add a test asserting that a mocked error containing `bot<TOKEN>` never appears in stored/logged output.
4. Reject non-HTTPS `TELEGRAM_API_BASE_URL` outside development.
5. Validate `TELEGRAM_WEBHOOK_SECRET` length (1–256 chars) when Telegram webhook feature is enabled.

### Phase C — Honest Telegram status in Integrations

1. Add a Telegram health service with two cached calls:
   - `getMe` for token validity;
   - `getWebhookInfo` for webhook registration state.
2. Extend `IntegrationStatus` with sanitized fields, for example:
   - `botValid`
   - `webhookUrl`
   - `webhookUrlMatchesExpected`
   - `pendingUpdateCount`
   - `lastWebhookError`
   - `lastCheckedAt`
3. Keep `webhookConfigured` as env-presence only, but render a separate `Webhook API status` badge derived from `getWebhookInfo`.
4. Never display the secret token. Telegram API does not return the secret token, so UI must not claim secret equality; show only `secret_configured` from env and webhook URL/API error state.
5. Cache results for 5–10 minutes to avoid rate limits; do not call Telegram on every admin page render.

### Phase D — CRM flow completeness

1. Add explicit handling for unlinked Telegram chats:
   - preferred: create a new `conversations` row with `channel='telegram'`, `telegram_status='connected'`, and an inbound `chat_messages` row, subject to consent/privacy review;
   - alternative: send a safe setup instruction through the bot directing the visitor to the website contact flow.
2. Set `conversations.telegram_status='pending'` when a connect link is created.
3. Add cleanup for expired `telegram_connections` rows.
4. Validate bot username before inserting the connect token row.
5. Replace the generic connect catch with explicit unique-violation handling so real DB errors are not hidden.

### Phase E — Tests and verification

Add tests for:

- webhook missing secret → `503`;
- webhook invalid secret header → `401`;
- webhook valid secret with mocked Telegram payload → CRM write;
- duplicate Telegram `update_id` / `message_id` → no duplicate CRM message;
- deep-link `/start <token>` → conversation connected;
- expired token → rejected without leaking token;
- unlinked chat behavior;
- outbound Telegram adapter with mocked fetch:
  - correct HTTPS URL;
  - correct `chat_id` and `text`;
  - no token in logs or stored errors;
- status health with mocked `getMe` / `getWebhookInfo`.

Run existing verification unchanged:

```bash
npm run lint
npm run typecheck
npm test -- --run
npm run build
```

## 5. Recommended order

1. Fix C-1 by configuring `TELEGRAM_WEBHOOK_SECRET` in staging.
2. Fix C-2 with a documented, explicit `setWebhook` + `getWebhookInfo` procedure.
3. Implement H-5 redaction before enabling real traffic.
4. Implement H-1/H-2 so Integrations shows real Telegram state.
5. Add H-3/H-4 behavior and tests.
6. Then handle Medium items.

## 6. Final audit verdict

**Telegram CRM integration is not ready for production use in the reported environment.**

The architecture is sound and the core code paths exist, but:

- the webhook secret is missing;
- Telegram webhook registration is unverified;
- Integrations status is env-only and can be misleading;
- inbound unlinked messages are silently dropped;
- sensitive error redaction and Telegram-specific tests are absent.

No code changes or external calls were made during the initial audit. See section 7 for the code-level remediation applied after continuation.

## 7. Implementation status after continuation

The following code-level fixes were applied without Telegram API calls, real messages, or a production deploy:

- Added shared `redactSecrets` handling and applied it to unhandled API error logging, integration status errors, chat delivery errors, and Telegram API/send errors.
- Added production validation for HTTPS `TELEGRAM_API_BASE_URL` and 1–256 character `TELEGRAM_WEBHOOK_SECRET`.
- Added cached Telegram health checks using mocked-safe `getMe` and `getWebhookInfo` wrappers; Integrations now exposes sanitized bot validity, bot username, webhook URL match, pending updates, and webhook/API errors.
- Added unlinked-chat handling that creates one deterministic Telegram conversation per `chat_id`, inserts the inbound CRM message, and deduplicates provider events.
- Hardened connect-link lifecycle: bot username is validated first, expired pending tokens are marked, conversations move to `pending`, chat conflicts are checked explicitly, and unique violations are handled without hiding other DB errors.
- Added `tests/telegram.test.ts` covering redaction, missing/invalid webhook secret, unlinked-chat CRM creation, webhook retry deduplication, `/start <token>` linking, mocked health status, and mocked outbound send errors.
- Updated `.env.example` to describe `CRON_SECRET` as the external scheduler bearer token.

Still requires an approved external configuration step:

1. Set `TELEGRAM_WEBHOOK_SECRET` in staging/production from a secret manager.
2. Call Telegram `setWebhook` with the correct HTTPS URL and the same secret.
3. Verify with `getWebhookInfo`; do not expose the token or secret.
4. Decide whether to implement the remaining medium items: plain `/start` user guidance, edited/media/non-text updates, and provider-side send idempotency.
