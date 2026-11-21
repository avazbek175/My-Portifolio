# Phase 4 Report

## 1. Scope and constraints
- Performed a strict production-readiness audit across database/migrations, security/auth, CRM/messaging, SEO/prerender, and real-browser rendering.
- Fixed only confirmed issues; preserved Phase 1, Phase 2, and Phase 3 work and added no runtime dependencies.
- Used a local isolated PGlite database, local uploads, and a local QA admin only. No production data, environment values, DNS, Vercel settings, deploy, push, or commit were changed.
- Delegated audit agents were unavailable (`getaddrinfo EAI_AGAIN opencode.ai`), so all audit work was completed manually.

## 2. Readiness model
- Reviewed `PROJECT_MASTER_AUDIT.md`, `PHASE_1_REPORT.md`, `PHASE_2_REPORT.md`, and `PHASE_3_REPORT.md` in full before continuing.
- Treated the truncated `Open ` part of the Phase 4 prompt as Open Graph/Twitter SEO coverage; canonical metadata and prerender output were checked too.
- Kept all changes reversible and additive; no destructive migrations were introduced.

## 3. Database and outbox correctness
- Confirmed that the previous outbox processor could process the same row concurrently because `status = 'queued'` was not an atomic claim.
- Added migration `0003_outbox_claim` with `processing_started_at` and `message_outbox_claim_idx`.
- Reworked `processOutbox` in `server/services/messaging.ts` to claim one due row at a time with `FOR UPDATE SKIP LOCKED`, a 300-second lease, and explicit claim clearing on success/failure.
- Added `OUTBOX_CLAIM_LEASE_SECONDS=300` to `server/env.ts` and `.env.example`.
- Added a regression test with multiple concurrent outbox workers; only one worker processes each due row.

## 4. CRM idempotency and data consistency
- Fixed contact and reply races in `server/services/conversations.service.ts`: unique-key violations now roll back the transaction and return the existing record instead of emitting a 500 or duplicate row.
- Fixed the reply failure branch so failure delivery records and chat-message updates stay inside the same transaction.
- Ensured reply provider payloads use `conversation.subject || conversationId`, so non-subject conversations do not receive an invalid subject.
- Fixed `updateConversation` to return the updated summary and to use matching SQL placeholders; stale or failed updates no longer return old data.
- Fixed Telegram connect and inbound races with single-use conditional updates and `ON CONFLICT DO NOTHING RETURNING id`.

## 5. Auth and CSRF
- Confirmed password changes revoked other sessions but left the current session with a stale CSRF token.
- Added `rotateSessionCsrf(sessionId)` in `server/services/auth.service.ts`.
- `POST /api/auth/password` now returns `{ ok: true, csrfToken }`; `SettingsPage` calls `refresh()` so the current admin session keeps working after a password change.
- Added regression coverage in `tests/auth.test.ts`.

## 6. Scheduler and deployment config
- Added `CRON_SECRET` to `server/env.ts` and `.env.example`.
- Added bearer-protected `POST /api/cron/outbox` in `server/routes/conversations.ts`; mounted at `/api/cron/outbox` in `server/app.ts`.
- Added `vercel.json` cron entry: `{ "path": "/api/cron/outbox", "schedule": "*/5 * * * *" }`.
- Kept the existing admin-triggered `/api/admin/conversations/outbox/process` endpoint for manual processing.
- No Vercel project settings or production environment variables were changed.

## 7. SEO, metadata, and assets
- Fixed duplicate `description` meta output in `scripts/prerender.ts`; final build contains exactly one `name="description"` in `dist/index.html`.
- Verified canonical URL, Open Graph/Twitter fields, JSON-LD, robots, sitemap, and project prerender source logic.
- Renamed mislabelled AVIF files from `.jpeg` to `.avif` and updated `server/data/defaults.ts`.
- Added migration logic to rewrite existing database rows from `.jpeg` to `.avif`, so deployed data remains valid without destructive changes.
- Confirmed generated `api/index.js` contains `0003_outbox_claim`, `.avif` defaults, and `/api/cron/outbox`.

## 8. Real-browser QA
- Chrome is available at `/usr/bin/google-chrome`; Playwright and Puppeteer are not installed.
- Started the local API on `http://127.0.0.1:8787` and Vite on `http://127.0.0.1:5173`; `/api/health` and `/` returned HTTP 200.
- Captured Chrome screenshots at 360x800, 390x844, 768x1024, 1024x768, 1440x900, and 1920x1080 under `/tmp/opencode/phase4-shots/`.
- Drove Chrome through the DevTools Protocol to check rendered DOM, responsive overflow, theme persistence, admin login, and admin routes.
- Public page title, H1, six sections, canonical URL, and 0 unlabeled buttons were confirmed.
- No horizontal overflow was detected at any tested viewport.
- Public theme toggle switched light → dark and persisted after reload.
- Admin login with the isolated QA account succeeded and redirected to `/admin`.
- `/admin`, `/admin/chats`, `/admin/contacts`, and `/admin/settings` rendered expected headings and no horizontal overflow.
- Console/network captures showed no runtime errors; the only errors were expected unauthenticated `/api/auth/me` 401 responses on public/login pages.
- An initial lazy-loaded tool SVG check looked like broken images, but direct HTTP checks returned 200 and CDP reported no image network failures; no fix was required.
- This model cannot visually inspect the PNG attachments, so pixel-level visual review, screen-reader auditing, and full keyboard walkthrough remain unverified.

## 9. Regression tests
- Added/extended `tests/conversations.test.ts` for contact races, reply races, update summary correctness, and concurrent outbox workers.
- Added/extended `tests/routing.test.ts` for cron secret protection.
- Added/extended `tests/auth.test.ts` for CSRF rotation after password change.
- Added `tests/phase3-safety.test.ts` for the outbox claim migration, legacy data preservation, and scheduler config.
- Corrected stale test expectations found during the first full run.

## 10. Final verification
- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm test -- --run` — passed: 20 files, 105 tests.
- `npm run build` — passed, including Vite client build, prerender, and API bundle.
- Build output: main client chunk 447.23 kB raw / 141.34 kB gzip; `dist/index.html` 1.77 kB; `api/index.js` regenerated at 666.8 kB.
- Prerender used fallback content because no migrated production database is configured locally; this is expected for the local build.
- Final `dist/index.html` contains one description meta tag.

## 11. Limitations and deploy checklist
- Real email, Telegram, and SMS providers were not tested; no credentials or webhook secrets were available, and nothing was simulated.
- Vercel Hobby support for the `*/5 * * * *` cron frequency was not verified; confirm plan compatibility before deployment.
- Before deployment, set `CRON_SECRET`, `OUTBOX_CLAIM_LEASE_SECONDS`, provider credentials, and webhook secrets in Vercel, register provider webhook URLs, and verify the cron route with the deployed secret.
- Browser QA used live Chrome DOM/CDP checks and screenshots, but no pixel-level visual inspection, screen-reader audit, or full keyboard walkthrough was possible in this environment.
- GitHub push remains blocked by missing credentials; no push, deploy, or new commit was performed.
- Final git status: current HEAD is `a402621 v1.9`; Phase 2/3/4 work remains in the local working tree and is uncommitted.
