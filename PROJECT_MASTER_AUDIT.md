# PROJECT MASTER AUDIT — avazbeksobirov.uz

**Repository:** `/home/avazbek/Documents/GitHub/My-Portifolio` (local checkout at audit time, branch `master`, HEAD `c8dc365`)
**Live site:** https://avazbeksobirov.uz (redirects to https://www.avazbeksobirov.uz)
**Audit date:** 2026-11-21
**Mode:** Read-only source inspection + non-destructive local execution + read-only live HTTP checks.
**No application code, database schema, DNS, domain, or production deployment was modified.**

## Verification legend

- **VERIFIED** — directly observed in source, generated files, lockfile, a command executed locally, or a read-only HTTP response from the live domain.
- **LIKELY** — strongly supported by code but dependent on runtime/platform behavior not directly observed.
- **UNKNOWN** — cannot be established from the repository or allowed checks; must be confirmed by the owner.

No real API keys, tokens, passwords, connection strings, or private credentials are reproduced in this document.

---

## Executive summary

This is a functioning, modern portfolio CMS rather than a static template: React 19 + Vite 7 + Tailwind v4 public SPA, a Hono API, Postgres/PGlite persistence, Vercel Blob media storage, Argon2id sessions with CSRF, and a real admin panel with projects, media, content collections, contact inbox, settings, and audit log. The production build, typecheck, lint, and all 24 existing tests pass locally; live `/api/health` and `/api/public/content` respond correctly. The foundation is good.

The main problems are not foundational — they are **trust, completeness, and production-hardening** gaps:

1. **HIGH — Broken admin profile save.** The client calls `PUT /api/auth/profile`; the server only exposes `PATCH`. Confirmed live locally: `PUT` → 404, `PATCH` → 200. (`src/admin/admin-api.ts:222`, `server/routes/auth.ts:143`)
2. **HIGH — Production Postgres TLS certificate verification is disabled** (`server/db/index.ts:46`), exposing DB traffic to man-in-the-middle risk.
3. **HIGH — "Private" Vercel Blob objects are served publicly and cacheably** through unauthenticated `/api/files/:key` with one-year public cache headers (`server/routes/files.ts:29-45`).
4. **HIGH — SEO is effectively absent for crawlers.** SPA-only shell; no canonical, sitemap, robots, structured data, absolute OG image; CMS SEO fields are stored but never applied. On the live domain, `/robots.txt` and `/sitemap.xml` both return the 200 HTML app shell.
5. **HIGH — The "centralized chat" does not exist.** The inbox is a one-way contact-submission list: no threads, replies, internal notes, channel metadata, delivery status, or realtime updates.
6. **HIGH — Dev utility route `/admin/contact-test` is live in production** and can insert fake contact messages (`src/admin/AdminShell.tsx:32`).
7. **HIGH — Content managers cannot edit existing collection items or reorder anything**, despite working backend endpoints; several stored fields are unreachable from the UI.
8. **HIGH — No frontend/component tests and no CI**; coverage exists only for backend service/routing basics.
9. **MEDIUM/HIGH — Public content credibility problems:** testimonials address "David", placeholder phone and social URLs, duplicate placeholder projects, mutually inconsistent statistics, and version-control data drift between fallback and seeded content.
10. **MEDIUM — No email, Telegram, or SMS integration whatsoever.** Only a `mailto:` link exists. No notification is sent when a visitor submits the contact form.

No Critical-severity issue was verified. The items above should be fixed before visual redesign work, because several affect security, data integrity, and whether the site can be found at all.

---

## 1. Project overview

**Product:** Personal portfolio for "Avazbek" / CYBERAVAZ, positioned as a frontend designer & developer, with an integrated CMS so the owner can edit content without touching source code.

**Actual capabilities (verified):**

- Single-page public site with animated reveal sections: Hero, Projects, About, Services, Resume, Testimonials, Contact, Footer.
- Content fetched from `GET /api/public/content` with a complete static fallback in `src/constants/index.tsx`.
- Contact form writes to a database-backed inbox with rate limits.
- Admin panel at `/admin/*` with login, dashboard, projects CRUD, media library, content collections, settings, audit log, and a contact inbox.
- Server-side image validation/optimisation with `sharp`, local filesystem storage in dev, Vercel Blob in production.
- DB-backed sessions, Argon2id password hashing, CSRF tokens, audit logging, security headers, CORS allowlist.

**Not actual capabilities (verified absent):** email/Telegram/SMS delivery, threaded chat, internal notes, delivery receipts, 2FA enrollment, roles/permissions, SSR/SSG, sitemap/robots, analytics, CAPTCHA, image CDN transformations, project detail pages.

---

## 2. Complete architecture

### 2.1 Runtime topology

| Layer | Implementation | Evidence |
|---|---|---|
| Browser SPA | React 19 + React Router 7, `BrowserRouter`; `/` → `PublicSite`, `/admin/*` → lazy `AdminShell` | `src/main.tsx:21-45` |
| Static hosting | Vite output `dist/`, served by Vercel; all non-`/api` paths rewritten to `index.html` | `vercel.json:3-9` |
| API | One Hono app mounted in every `/api/*` request via a single Vercel Node function (`api/index.js`), `maxDuration: 30` | `vercel.json:6-14`, `server/vercel-entry.ts:8-13`, `scripts/bundle-api.mjs:20-47` |
| Local dev | Vite on 5173 proxies `/api` → `tsx` API on 8787 | `vite.config.ts:14-21` |
| Database | `pg.Pool` when `DATABASE_URL` set (production); PGlite embedded/in-memory otherwise | `server/db/index.ts:39-48,88-137` |
| Storage | `local` adapter in dev; `@vercel/blob` in production, private by default with app proxy | `server/storage/index.ts:31-32`, `server/storage/vercel-blob.ts:12-73` |
| Bootstrap | Every cold start runs migrations + idempotent default seeding through global middleware | `server/app.ts:32-42`, `server/db/index.ts:149-189`, `server/services/seed.service.ts:20-139` |

### 2.2 Request lifecycle (API)

`createApp()` (`server/app.ts:27`) → `validateProductionEnv()` (`:28`) → security headers (`:32`) → CORS (`:33`) → `ensureDatabase(seedDefaults)` (`:35-40`) → `attachSession` (`:42`) → route groups (`:44-60`) → JSON 404 (`:62-67`) → normalized error handler (`:69-95`).

Admin isolation is a Hono sub-app with `admin.use('*', requireAdmin)` (`server/app.ts:52-60`). All API errors return `{ error: { code, message, details? } }`; unhandled errors are logged server-side and returned as generic 500.

### 2.3 Public data flow

`ContentProvider` fetches `/api/public/content` in an effect (`src/context/ContentContext.tsx:25-47`) → `buildSiteContent()` maps/normalizes (`src/lib/site-content.ts:116-213`) → `useSiteContent()` supplies content to all sections. If the fetch fails or data is empty, per-field fallbacks from `src/constants/index.tsx` are used. `loading`/`error` state exists but is never consumed by UI (`ContentContext.hooks.ts:13-19` is unused).

### 2.4 Admin data flow

`apiFetch()` (`src/lib/api.ts:24-94`) uses `credentials: 'include'`, injects `x-csrf-token` for unsafe methods from an in-memory module variable, and wraps errors in `ApiError`. Domain helpers live in `src/admin/admin-api.ts`. Pages use a local `useAsync` hook for fetch/loading/error state.

---

## 3. Full technology stack

| Area | Technology / version (lockfile-resolved where noted) | Notes |
|---|---|---|
| Frontend | React 19.2.4, react-dom, TypeScript 5.9.3, Vite 7.3.1, React Router 7.18.4 | ESM, strict TS in all three tsconfigs |
| Styling | Tailwind CSS 4.2.0 (`@tailwindcss/vite`), `tw-animate-css`, shadcn/ui config, `radix-ui`, CVA, `clsx`, `tailwind-merge` | CSS-first config in `src/index.css`; no PostCSS config |
| Forms | react-hook-form 7.x, `@hookform/resolvers`, zod 4.3.6 | Used on contact form and admin editors |
| Icons | `lucide-react` 0.575 | Named imports; static SVG tool icons in `public/images/tools/` |
| Backend | Hono 4.13.13, `@hono/node-server` 2.1.5 | Single bundled function |
| Data | `pg` 8.23.1, `@electric-sql/pglite` 0.5.10 | One forward-only migration `0001_init` |
| Storage | `@vercel/blob` 2.8.2, local filesystem adapter | Private-by-default blob mode |
| Images | `sharp` 0.35.5 | Decode, validate, re-encode, strip metadata |
| Auth | `@node-rs/argon2` 2.2.2 (Argon2id), DB sessions, CSRF | No 2FA implementation |
| Tests | Vitest 5.0.5, in-memory PGlite | 5 files, 24 tests, all passing |
| Tooling | ESLint 9 flat config, Prettier 3.8.1, tsx, concurrently | No CI workflow |
| Deployment | Vercel (Vite framework preset), Node 20 target for function bundle | `maxDuration: 30` |
| License | Apache-2.0 | `LICENSE:1,189`, source headers |

---

## 4. Folder and file structure

```text
api/index.js                   Generated Hono/Vercel bundle (~16.5k lines, tracked)
scripts/bundle-api.mjs         esbuild bundle script (esbuild is transitive)
server/
  app.ts                       Hono assembly, global middleware, error handler
  index.ts                     Local dev listener (API_PORT / PORT)
  vercel-entry.ts              Vercel default export (getRequestListener)
  env.ts                       Env parsing, defaults, production fail-closed checks
  types.ts                     AppEnv/context types (includes unused requestId)
  db/index.ts                  pg/PGlite adapter, pool, transactions, bootstrap
  db/migrations.ts             Single embedded SQL migration 0001_init
  data/defaults.ts             Seed content (settings/pages/nav/skills/experience/services/projects)
  middleware/auth.ts           Session cookie, attachSession, requireAdmin, CSRF
  middleware/security.ts       CORS allowlist + security headers
  lib/{crypto,errors,http,validation}.ts
  routes/{public,auth,projects,media,messages,content,dashboard,audit,files}.ts
  services/{auth,password,audit,collection,content,dashboard,media,messages,
            projects,public,rateLimit,seed}.service.ts
  storage/{index,local,vercel-blob}.ts
  scripts/{migrate,create-admin}.ts
src/
  main.tsx                     Router, providers, lazy admin shell
  index.css                    Tokens, Tailwind theme, public + admin CSS
  pages/PublicSite.tsx         Public section composition
  components/sections/*        Hero, Projects, About, Services, Resume, Testimonials, Contact, Footer
  components/{Sidebar,Reveal,SectionHeading}.tsx, components/ui/*
  context/{ContentContext*,AuthProvider,useAuth,auth-context*}
  lib/{api,cms-types,site-content,icons,utils}.ts(x)
  constants/index.tsx          Static fallback content (incl. hardcoded testimonials)
  admin/
    AdminShell.tsx             Admin route table, lazy pages
    AdminLayout.tsx, ProtectedAdmin.tsx   Shell layout and auth guard
    admin-api.ts               Domain API helpers
    components/*               Sidebar, Header, design system, modals, toast, media widgets
    pages/*                    Dashboard, Projects, ProjectEditor, Media, Messages,
                               Content, Audit, Settings, Login, ContactTest
public/                        avatar.jpg, project images (AVIF data with .jpeg names), tool SVGs, favicon
tests/                         5 Vitest suites + setup
vercel.json, vite.config.ts, vitest.config.ts, tsconfig*.json, eslint.config.js, .env.example
```

Notable hygiene facts: `api/index.js` is generated but tracked (staleness risk); `.env` is ignored, but non-`.local` variants such as `.env.production` are not (`.gitignore:28-30`); no real secrets were found in tracked files.

---

## 5. Database schema and relationships

### 5.1 Migration system

- One migration, `0001_init`, embedded as SQL strings to avoid serverless filesystem reads (`server/db/migrations.ts:1-16`).
- `_migrations(id text PK, applied_at timestamptz)` is managed in `server/db/index.ts:152-169`.
- Every DDL uses `IF NOT EXISTS`; migration insert is guarded by an in-memory applied-ID set. Forward-only, no checksums, no `down`, no advisory lock.
- Applied automatically on first request per process (and by `npm run db:migrate` / `npm run admin:create`).

### 5.2 Tables (all in `0001_init`)

| Table | Key columns (abridged types) | Constraints / indexes | Relationships |
|---|---|---|---|
| `admins` (`:17-26`) | `id uuid PK`, `email text UNIQUE`, `name text`, `password_hash text`, `totp_secret text NULL`, `totp_enabled bool DEFAULT false`, `created_at`, `updated_at` | unique email | 1:N `sessions`, 1:N `audit_logs` |
| `sessions` (`:28-39`) | `id text PK`, `admin_id uuid`, `csrf_token text`, `ip`, `user_agent`, `created_at`, `last_seen_at`, `expires_at`, `revoked_at` | idx `sessions_admin_idx` | FK `admin_id → admins.id ON DELETE CASCADE` |
| `login_attempts` (`:41-48`) | `id bigserial PK`, `identifier text`, `ip`, `success bool`, `created_at` | idx `(identifier, created_at)` | none; written but never read |
| `rate_limits` (`:50-56`) | `bucket text`, `key text`, `count int DEFAULT 0`, `reset_at` | PK `(bucket,key)` | none; cleanup helper never scheduled |
| `media` (`:58-69`) | `id uuid PK`, `storage_key text UNIQUE`, `url`, `filename`, `mime_type`, `size_bytes int`, `width/height int NULL`, `format`, `created_at` | unique key | referenced informally by projects/skills/services |
| `projects` (`:71-96`) | `id uuid PK`, `slug text UNIQUE`, `title`, `summary`, `description`, `cover_media_id uuid NULL`, `cover_url`, `gallery jsonb`, `category`, `tags jsonb`, `repo_url`, `live_url`, `featured bool`, `status text DEFAULT 'draft'`, `sort_order int`, `start_date/end_date`, `seo_title/description`, timestamps | CHECK `status in ('draft','published')`; idx status, sort_order | FK `cover_media_id → media.id ON DELETE SET NULL` |
| `skills` (`:98-109`) | `id uuid PK`, `name`, `category`, `icon`, `description`, `proficiency int`, `sort_order int`, `visible bool`, timestamps | — | no FK |
| `experiences` (`:111-123`) | `id uuid PK`, `company`, `position`, `description`, `period`, `link`, `kind text DEFAULT 'work'`, `sort_order`, `visible`, timestamps | CHECK `kind in ('work','education')` | no FK |
| `services` (`:125-135`) | `id uuid PK`, `title`, `description`, `icon`, `price`, `sort_order`, `visible`, timestamps | — | no FK |
| `nav_links` (`:137-147`) | `id uuid PK`, `label`, `href`, `location text DEFAULT 'header'`, `external bool`, `sort_order`, `visible`, timestamps | CHECK `location in ('header','footer','social')` | no FK |
| `pages` (`:149-156`) | `id text PK`, `title`, `content jsonb`, `seo_title`, `seo_description`, `updated_at` | seeded ids: home/about/contact | none |
| `settings` (`:158-162`) | `key text PK`, `value jsonb`, `updated_at` | app restricts writable keys to `site`, `seo`, `appearance` (`content.service.ts:67-71`) | `seeded` marker used by seeder |
| `messages` (`:164-175`) | `id uuid PK`, `name`, `email`, `subject`, `body`, `status text DEFAULT 'unread'`, `ip`, `created_at`, `updated_at` | CHECK `status in ('unread','read','archived')`; idx status | none — contact submissions, not chat |
| `audit_logs` (`:177-188`) | `id bigserial PK`, `admin_id uuid NULL`, `admin_email`, `entity_type`, `entity_id`, `action`, `metadata jsonb`, `ip`, `created_at` | idx `(created_at desc)` | FK `admin_id → admins.id ON DELETE SET NULL` |

No native enum types, no triggers, no many-to-many tables. `updated_at` correctness depends on explicit application updates (e.g. `auth.service.ts:251-254`, `messages.service.ts:118-120`).

### 5.3 Seeding

`seedDefaults()` (`server/services/seed.service.ts:20-139`) inserts settings, 3 pages, 11 nav links, 9 skills, 2 experiences, 4 services, and 4 projects (3 published) inside one transaction, then writes `settings.key='seeded'`. It uses `ON CONFLICT DO NOTHING` only for settings/pages; other inserts are plain. It never overwrites user edits. Editing `defaults.ts` after seeding has no effect. If the sentinel is removed, re-seeding duplicates nav/skills/experiences/services/projects (no natural unique keys).

**Verified live:** `/api/public/content` returns 3 seeded projects (e.g. "Full Stack Music App"), seeded experiences/services, and seeded social links including generic `linkedin.com/` / `twitter.com/` / `instagram.com/` URLs.

### 5.4 Chat-system fit of the current schema

Usable primitives: UUID PKs, `timestamptz`, `admins` identity, `media` attachments, audit log, session security.
Missing: conversations, participants, per-message sender, threads/replies, internal notes, channel, delivery/read receipts, attachments join table, unread counters, realtime events, participant-scoped authorization. See §11 for a concrete design.

---

## 6. Frontend analysis

### 6.1 Public architecture

- Composition: `src/pages/PublicSite.tsx:11-27`; `<Footer/>` is inside `<main>` (`:15,23`) — landmark semantics issue.
- All public sections are eagerly imported (`PublicSite.tsx:1-9`); admin is lazy (`src/main.tsx:17-19`), and all nine admin pages are lazy (`src/admin/AdminShell.tsx:8-16`).
- No error boundary anywhere; one render error blanks the site.
- `Reveal` uses one `IntersectionObserver` per instance (`src/components/Reveal.tsx:19-47`), not a shared observer.
- No heavy animation library; CSS transitions + `tw-animate-css`. Reduced motion is only partial (`Reveal.tsx:44`, admin CSS `index.css:272-280`); `animate-ping`, hover transforms, and smooth scrolling are not guarded.

### 6.2 Design system

- Tokens in `src/index.css:7-117` with light/dark palettes and green primary; `@custom-variant dark` at `:5`.
- `<body class="dark">` is hardcoded in `index.html:39`: **the shipped site is dark-only**, with no toggle, no `prefers-color-scheme`, and no persisted preference.
- Typography: Google Font "Syne" (`index.html:33-37`), applied globally (`index.css:291-292`). Strong scale: h1 `text-4xl→7xl`, section headings `text-3xl→5xl`.
- Layout: `max-w-6xl` container, `py-16 sm:py-20` rhythm, `rounded-2xl` cards, responsive `sm/md/lg` grids. Visually coherent and clearly custom-built rather than a stock template.
- Admin theme is scoped under `.admin-shell` (`index.css:120-280`) but ships in the public CSS bundle (~70.8 kB CSS, 11.6 kB gzip).
- Settings fields `accentColor`, `fontFamily`, `defaultTheme`, `footerNote` are stored/mapped (`site-content.ts:204-211`) but not applied by any renderer.

### 6.3 Interaction and accessibility

Strengths: semantic sections, single `h1`, labelled form controls with `aria-invalid`/`aria-describedby` (`components/ui/form.tsx:90-156`), focus-visible rings on primitives, `aria-hidden` on several decorative icons, `rel="noopener noreferrer"` on external links.

Gaps: the only navigation is a hamburger at every breakpoint with **no accessible name** (`Sidebar.tsx:51-55`); no skip link; no `aria-current`; two unlabelled `<nav>` landmarks; services CTA is a bare `→` link (`Services.tsx:66-71`); form status messages lack `role=status`/`aria-live` (`Contact.tsx:248-259`); scroll-spy selects the highest ratio only within the current observer callback (`Sidebar.tsx:26-47`); CMS `href` values are passed raw to `document.querySelector` without a try/catch (`:27-29`); `Reveal` content stays invisible if JS/IntersectionObserver fails; light-theme primary text contrast is likely below WCAG AA (~2.3:1 computed) if dark class is removed.

### 6.4 Client error handling

`ContentContext` tracks `loading`, `error`, and `reload()` but no component consumes them; API failure silently renders fallback data. There is no request timeout or retry. `apiFetch` has no global 401/403 interceptor, so an expired session leaves stale `admin` state until reload.

---

## 7. Backend and API analysis

### 7.1 Endpoint inventory

All `/api/admin/*` require a session; all unsafe admin/auth methods require `x-csrf-token` (`middleware/auth.ts:63-77`).

| Group | Endpoints |
|---|---|
| Public (no auth) | `GET /api/health`; `GET /api/public/content`; `GET /api/public/projects`; `GET /api/public/projects/:slug`; `POST /api/public/contact` (zod validated, rate limited: `routes/public.ts:19-24,45-79`); `GET /api/files/:key{.+}` (`routes/files.ts:29-46`) |
| Auth | `POST /login`; `GET /me`; `POST /logout`; `POST /password`; `PATCH /profile`; `GET /sessions`; `DELETE /sessions/:id` (`routes/auth.ts:31-193`) |
| Dashboard | `GET /api/admin/dashboard/stats` (`routes/dashboard.ts:9-11`) |
| Projects | `GET /`, `POST /reorder`, `GET /:id`, `POST /`, `PUT /:id`, `DELETE /:id`, `POST /:id/status`, `POST /:id/feature` (`routes/projects.ts:24-151`) |
| Media | `GET /`, `GET /:id`, `POST /` (multipart, 1-8 files, sharp validation, rate limited), `DELETE /:id` (`routes/media.ts:16-99`) |
| Messages | `GET /`, `GET /:id`, `PATCH /:id` (status enum), `DELETE /:id` (`routes/messages.ts:19-79`) |
| Content | `GET/PUT /pages[/:id]`; `GET/PUT /settings`; generic `GET/POST/PUT/DELETE /:collection[/:id]` and `POST /:collection/reorder` for nav/skills/experiences/services (`routes/content.ts:37-161`) |
| Audit | `GET /api/admin/audit?limit=1..200` (`routes/audit.ts:11-20`) |

Approximately 57 handlers total. No global rate limiting on reads, password change, profile update, or file serving.

### 7.2 Notable implementation details

- **Auth:** Argon2id (19 MiB, t=2, p=1, `services/password.ts:8-19`), dummy verification for unknown users (`auth.service.ts:83-89`), 256-bit random session IDs and CSRF tokens (`:123-124`), DB-backed sessions with idle/absolute expiry and revocation (`:154-177`), `httpOnly` + `SameSite=Lax` + `Secure`-in-prod cookie named `__Host-sid` in prod (`middleware/auth.ts:15-26`), timing-safe CSRF comparison (`:36-41`).
- **SQL injection:** none found. All values are parameterized; dynamic SQL identifiers come only from static collection config with whitelisted field/key lists (`services/collection.service.ts:13-45,61-70,84-121`).
- **XSS:** React escapes by default; no `dangerouslySetInnerHTML` in `src`. One stored vector: `nav.href` and `experience.link` accept arbitrary strings (including `javascript:`) and are rendered into `<a href>` (`content.service.ts:34,50-58`; `Sidebar.tsx:66,87`; `Footer.tsx:28,43`; `Hero.tsx:101`).
- **Headers:** strong API security headers including HSTS in production and CSP `default-src 'none'` (`middleware/security.ts:19-46`); these apply to the API function, not the static SPA document.
- **CORS:** exact allowlist of `APP_URL` plus local origins (`middleware/security.ts:10-17,48-55`). **Verified live:** preflight from `https://www.avazbeksobirov.uz` returns `access-control-allow-origin: https://www.avazbeksobirov.uz` with credentials — production `APP_URL` is configured for the www host.
- **Rate limiting:** DB-backed atomic upsert (`rateLimit.service.ts:18-34`) for login IP+account, contact IP+email, and upload IP. Documented env var names in `.env.example:44-49` do **not** match those read by `env.ts:50-55`, so all six documented settings are silently ignored.
- **Media pipeline:** decoded-format allowlist (jpeg/png/webp/avif), dimension and size caps, `sharp` re-encode stripping EXIF (`media.service.ts:73-132`), server-generated keys `media/YYYY/MM/<uuid>.<ext>` (`storage/index.ts:35-41`), local path-traversal guard (`storage/local.ts:14-24`). Body is buffered before size checks; no global body-size guard.
- **Audit:** writes for login/logout/password/profile/session revoke and all content mutations; gaps for throttled logins, failed mutations, session expiry, reads, and correlation IDs.

### 7.3 Verified local runtime smoke tests

Against a temporary local database (nothing touched in production):

- `GET /api/health` → `{"ok":true,...}`.
- `GET /api/public/content` → all seven top-level keys, three projects.
- `POST /api/public/contact` → HTTP 201 with message id.
- Unauthenticated `GET /api/admin/messages` → 401 `unauthorized`; unknown API path → 404 `not_found`.
- With a temporary admin: `PUT /api/auth/profile` → **404**, `PATCH /api/auth/profile` → **200** (confirms the client bug).

---

## 8. Public website audit

### 8.1 Section inventory and evaluation

| Section | File | Implementation / data | Assessment |
|---|---|---|---|
| Sidebar nav | `src/components/Sidebar.tsx:22-102` | Radix Sheet, scroll-spy, CMS nav/social links | Only hamburger nav on all breakpoints; no accessible trigger name; no `aria-current`; scroll-spy ratio bug; sheet has no scroll handling for short viewports |
| Hero | `sections/Hero.tsx:13-156` | CMS hero/stats/socials, hardcoded avatar and "Tashkent, UZ" | Strong hierarchy and typography; CTA labels, location, and avatar are hardcoded; generic "available for freelance" copy; ping animation ignores reduced motion |
| Projects | `sections/Projects.tsx:13-64` | CMS projects, 2-col cards, lazy images | Clean cards but only title/tags; `summary`/`description` ignored; `'#'` fallback link possible; duplicate `key` in static fallback |
| About | `sections/About.tsx:13-81` | CMS bio + tools, lazy SVG icons | Good balance; heading/description hardcoded; skills without icons (e.g. seeded TypeScript) silently disappear |
| Services | `sections/Services.tsx:11-77` | CMS services + CTA tile | Nice numbered cards; seeded `price` null → mapped to empty string producing blank footer line; fallback project counts (32/47/58/21/15) conflict with hero's "50+ Projects Done" |
| Resume | `sections/Resume.tsx:21-86` | CMS experiences split by `kind` | Good `<ol>` semantics; fallback education/work data contradicts seeded data (one set likely fictional/outdated) |
| Testimonials | `sections/Testimonials.tsx:13-66` | **Static import from `constants/index.tsx:263-285`** | Not CMS-backed; all three quotes address "David" on Avazbek's site; `randomuser.me` avatars; hardcoded 5 stars; generic names |
| Contact | `sections/Contact.tsx:39-268` | CMS contact details + validated RHF/zod form → `POST /api/public/contact` | Good layout, per-field errors, submitting state; placeholder phone `+998 90 000 00 00`; generic social URLs; no consent/privacy text; status not announced |
| Footer | `sections/Footer.tsx:8-66` | CMS nav/social + settings | Uses header links instead of CMS `nav.footer`; hardcoded tech credit ignores `settings.footerNote`; nested in `<main>` |

All seven nav anchor targets exist in the DOM. Verified live content confirms seeded (not custom) projects, services, and social URLs are currently public.

### 8.2 Visual direction assessment

The visual language is already close to the requested direction: dark premium palette, strong Syne typography, generous spacing, soft radial gradients, numbered cards, reveal animations, hover lifts. It is **not** a generic template in structure, but the credibility is undermined by placeholder content (testimonials/phone/socials), inconsistent data between fallback and CMS paths, and the absence of a desktop nav.

### 8.3 Responsive and mobile

Grids degrade sensibly (`lg:grid-cols-5` hero/contact → 1 column, `sm:grid-cols-2` cards, `lg:grid-cols-2` about/resume). Hero scroll-hint card is hidden below `sm`. Root `overflow-x-hidden` (`PublicSite.tsx:13`) can clip absolutely positioned decorations and interfere with future sticky behavior. No real mobile-specific bugs were verified beyond the hover-only admin actions and sheet overflow noted elsewhere.

---

## 9. Admin panel audit

### 9.1 Route map and shell

`/admin/login` is public; all other routes sit behind `ProtectedAdmin` (`src/admin/ProtectedAdmin.tsx:6-12`): dashboard (`/`), projects, projects/new, projects/:id, media, messages, content (`?tab=`), audit, settings, and `contact-test` (`src/admin/AdminShell.tsx:18-38`). Unknown admin paths redirect to dashboard.

Shared chrome: `AdminLayout` (debounced global search across projects/media/messages, unread badge, mobile sidebar overlay), `AdminSidebar`, `AdminHeader` (Cmd/Ctrl+K, profile menu), design primitives in `components/design.tsx` and `components/ui.tsx`, `Modal`, `ConfirmDialog`, toast context.

### 9.2 Module-by-module

| Module | Purpose / frontend | Backend + DB dependency | Current problems / gaps |
|---|---|---|---|
| Login | Branded two-column sign-in, `login()` from `AuthProvider` | `POST /api/auth/login`; `admins`, `sessions`, `rate_limits`, `audit_logs` | `noValidate` disables native validation; no 2FA step or password recovery |
| Dashboard | Stat cards, quick actions, recent projects/messages/media, skeletons | `GET /api/admin/dashboard/stats`; all main tables | Recent-message links go to module root, not the message; no charts/time series; no realtime |
| Projects | Search/filter/paginate, publish/unpublish, feature, delete, confirm | `/api/admin/projects` CRUD + status/feature; `projects`, `media`, `audit_logs` | Reorder endpoint exists but no UI; `sortOrder`, dates, `coverMediaId` not editable; per-page stat cards can mislead; no category filter |
| ProjectEditor | Full form incl. tags, gallery, SEO, MediaPicker | `GET/POST/PUT /api/admin/projects`; `projects`, `media` | Hidden DB fields above; gallery remove button is hover-only; no unsaved-changes guard; no live preview |
| Media | Grid/list library, search, sort, pagination, upload dialog, delete | `/api/admin/media`; `media` + storage adapters | No rename/metadata/alt text, no bulk delete, no folders; multi-file picker selection keeps only last file; hover-only actions; stats page-scoped |
| Messages | Inbox list, debounced search, status filter, read/unread, archive, delete, detail modal with `mailto:` reply | `/api/admin/messages` list/get/patch/delete; `messages` | Not a chat: no replies, notes, threads, channel, delivery status, unarchive, body search, realtime, bulk actions; search only name/email/subject; unread badge is fetched once and goes stale |
| Content | Tabs for pages/settings/skills/experiences/services/nav; raw JSON editors; add/delete rows | `/api/admin/content/*`; `pages`, `settings`, collection tables | **No edit UI for existing collection items** despite `PUT` endpoints/helpers; no reorder UI; many schema fields (`visible`, `proficiency`, `sortOrder`, `link`) unreachable; deletes have no confirmation and unhandled rejections; no page creation beyond seeded ids; raw JSON with no schema hints |
| Audit | Read-only log table, limit selector, refresh | `GET /api/admin/audit`; `audit_logs` | No filters, search, pagination, or metadata display; relative time only |
| Settings | Profile, password change, session list/revoke, sign out | `/api/auth/password`, `/api/auth/profile`, `/api/auth/sessions` | **Profile save is broken (`PUT` vs `PATCH`)** — verified 404; no 2FA UI; `expires_at` not displayed; session expiry not applied in list query |
| ContactTest | Sends dummy submissions to the public contact endpoint | `POST /api/public/contact` | **Dev utility registered in production**, writes real inbox rows; not linked in sidebar but routable |

Shared admin UX issues: two parallel primitive sets (dead `Card`/`EmptyState` in `ui.tsx`), hand-styled buttons/selects in places, modal without focus trap/focus restore, errors using `role=status` instead of `alert`, duplicate React keys in global search results (`AdminHeader.tsx:91`), no 401/403 interceptor.

### 9.3 "Manage the whole site from admin?" — honest answer

Manageable: projects (CRUD + publish/feature), media, page JSON + SEO (raw), site settings JSON (raw), skills/experiences/services/nav (**create + delete only**), account/password/sessions (profile broken).

Not manageable without source edits: testimonials (hardcoded), footer navigation (`nav.footer` returned by API but ignored by mapper), accent/font/theme/footerNote rendering, section headings/descriptions/CTA labels, section order, project `sortOrder`/dates, collection item edits/reorder, icon mappings, and overall page composition.

---

## 10. Authentication and permissions

- **Model:** single flat "admin" role. No roles table, no permission table, no `role` column; `requireAdmin` means "has any valid session" (`app.ts:52-60`, `middleware/auth.ts:63-77`). All admins have identical full access.
- **Session security:** good (Argon2id, CSPRNG IDs, DB-backed sessions, idle 24h default/absolute 30d, httpOnly + SameSite=Lax + Secure cookie, CSRF token bound to session and timing-safe compared).
- **Known weaknesses:** `DELETE /api/auth/sessions/:id` does not scope by `admin_id` (IDOR; 256-bit IDs mitigate exploitation); cookie `Max-Age` uses 30-day absolute TTL while idle TTL is 24h; no session/CSRF rotation after password change; `login:account` bucket allows deliberate denial of service against a known email; `login_attempts` rows are written but never used; no 2FA implementation despite `totp_secret`/`totp_enabled` columns and `totp_enabled` in the API type; no rate limit on password/profile endpoints.
- **Frontend guard:** client-side redirect only (`ProtectedAdmin`), backed by server `requireAdmin` — correct layering, but no role granularity and no global session-expiry handling.

---

## 11. Centralized chat system analysis

### 11.1 Current state vs requested functionality

| Requirement | Current state | Evidence |
|---|---|---|
| List conversations | Messages list (flat submissions), paginated | `MessagesPage.tsx:44-53,252-259` |
| Complete conversation history | Absent — one message per submission, no conversation id | `db/migrations.ts:164-175` |
| Send replies | Absent — only external `mailto:` link | `MessagesPage.tsx:326-331` |
| Search conversations | Partial — name/email/subject only, not body | `messages.service.ts:77-80` |
| Filter by status | Yes — all/unread/read/archived | `MessagesPage.tsx:129-142` |
| Mark read/unread | Yes | `:206-223,276-298` |
| Archive | One-way only; no unarchive | `:224-235,299-310` |
| Internal notes | Absent (no column/route/UI) | verified repo-wide |
| Visitor contact info | Name + email only; IP stored but not exposed in response | `messages.service.ts:11-20,33-42,44-57` |
| Timestamps | Relative in list, absolute in modal | `MessagesPage.tsx:191,269` |
| Delivery status | Absent; `status` is inbox workflow, not delivery | `migrations.ts:170` |
| Channel | Absent; implicitly web form only | verified repo-wide |
| Realtime | Absent | no WebSocket/SSE code |

**Verdict:** this is a contact-submission list, not a centralized inbox. Treat it as a separate domain; do not repurpose `messages` without a migration.

### 11.2 Recommended implementation (design only — not executed)

1. **New migrations** (never edit `0001_init`): `conversations(id, subject, status, channel, created_by, created_at, closed_at)`, `conversation_participants(conversation_id, visitor_id/admin_id, role, last_read_at, unique(...))`, `chat_messages(id, conversation_id, sender_type, sender_id, body, type, parent_message_id, client_nonce, created_at, edited_at, deleted_at)`, `message_deliveries(message_id, recipient_id, status, updated_at)`, `message_attachments(message_id, media_id)`, `conversation_notes(id, conversation_id, author_admin_id, body, created_at)`. Index `(conversation_id, created_at desc)`; extend `isMediaReferenced()` (`media.service.ts:226-239`) for attachments.
2. **Visitor identity:** create visitor sessions/tokens only with explicit consent; store email/telegram/phone as optional channel endpoints with verification status. Never assume a username is a messageable address.
3. **API:** admin conversation list/detail/search/filter/assign/archive; send reply; notes CRUD; per-recipient delivery updates; webhook receivers for provider callbacks; idempotency via `client_nonce`. Participant-scoped authorization on every read/write.
4. **Realtime:** SSE or WebSocket via a platform-compatible service (Vercel functions are stateless; a managed realtime provider or polling is safer than in-memory sockets). Polling every 10-15s is an acceptable first iteration.
5. **Admin UX:** three-pane inbox (list / thread / visitor context), channel badges, delivery icons, internal-note tab, keyboard navigation, bulk actions, unread counts refreshed after mutations.
6. **Risks:** schema/data migration of existing `messages` rows; provider webhook verification and secret rotation; consent/privacy obligations; Vercel function duration limits for outbound calls; increased DB connections; spam/abuse surface.

### 11.3 Channel feasibility (important constraints)

| Channel | Verified current integration | Technical reality / requirements |
|---|---|---|
| Email | **None.** No SMTP/Resend/SendGrid/nodemailer code; contact form only inserts to DB. Only a `mailto:` link in admin and contact section. | Requires a provider (Resend/SendGrid/SES/Gmail API), verified sender/domain (SPF/DKIM/DMARC), server-side API key, templates, bounce/complaint webhooks, rate limiting, and unsubscribe/privacy handling. Until then, `mailto:` is the only honest option. |
| Telegram | **None.** No bot token, SDK, or webhook anywhere. | A bot can message a user **only after that user initiates a chat with the bot** (or is added to a group where the bot is a member); knowing a `@username` is not enough. You need a bot token, a webhook receiver, persistent `chat_id` mapping tied to a verified visitor, and opt-in. For visitors who only supply a username, the correct behavior is to generate a deep link (`https://t.me/<bot>?start=<token>`) and wait for `/start`, then store the resulting `chat_id`. |
| Phone / SMS | **None.** No Twilio/other SMS SDK or env vars. | Requires an SMS provider account, sender number/alpha-ID rules per country (Uzbekistan included), opted-in phone numbers, delivery callbacks, and cost/abuse controls. Sender ID and content rules vary by jurisdiction; do not fake an SMS button. |
| Web push / in-app | Absent | Would require service worker, VAPID keys, and subscription storage; compatible with serverless. |

**Rule for the redesign:** show a channel badge and a "Connect" state only for channels that are actually configured; disabled channels should be explained, not faked.

---

## 12. Email integration status

**VERIFIED: not implemented.** Repo-wide searches for `smtp`, `resend`, `sendgrid`, `nodemailer` return no matches in source, config, tests, or generated bundle. `email` occurrences are only admin identity, contact field, and `mailto:` links. `POST /api/public/contact` (`routes/public.ts:45-79`) only calls `createMessage()` and records an audit entry — no notification.

Environment has no email-provider variables in `.env.example:1-54`. To implement: add provider SDK + key, verified sender domain, server-side sending queued after DB insert (never trust client "send email" flags), webhook handlers for bounces, and tests. Risk of NOT implementing: visitors expect a reply; the admin has no prompt notification beyond the dashboard badge, which is fetched once.

---

## 13. Telegram integration status

**VERIFIED: not implemented.** No `telegram`, bot token, bot API calls, or webhook routes exist. The seeded social links include generic social URLs, not a bot.

Required for real integration: BotFather token (server-only), webhook endpoint with secret validation, visitor opt-in flow (`/start` with deep-link token), persistent `chat_id` per visitor, and careful consent handling. **A Telegram username alone cannot be used to send a message.** Any UI claiming "reply via Telegram" without stored `chat_id` and prior bot initiation would be fake.

---

## 14. SMS integration status

**VERIFIED: not implemented.** No SMS provider SDK, env vars, or routes. The seeded phone number is a placeholder (`+998 90 000 00 00`, `data/defaults.ts:77`, `constants/index.tsx:68`) and must be replaced before publication.

Required for real integration: provider credentials, phone number verification/E.164 normalization, country-specific sender-ID and opt-in rules, delivery webhooks, and cost/rate controls. Until configured, the UI should present phone as a display-only contact detail (`tel:` link), not as an "SMS reply" action.

---

## 15. Security audit

### 15.1 Positive controls (verified)

SQL parameterization throughout; Argon2id with dummy verify for unknown users; 256-bit session/CSRF randomness; httpOnly/Secure/SameSite cookie; timing-safe CSRF check; server-bound CSRF token held only in JS memory on the client; no client token persistence; no HTML injection sinks; validated decoded-image uploads with metadata stripping; exact-origin CORS allowlist; comprehensive API security headers; generic 500 responses with server-side stack logging; fail-closed production env validation; no real secrets in tracked files.

### 15.2 Findings

See Appendix A for the full issue register with root causes, fixes, and risks. Summary:

- **HIGH:** production DB TLS verification disabled (`db/index.ts:46`); private blob proxy publicly readable/cacheable (`storage/vercel-blob.ts:39-43`, `routes/files.ts:29-45`); no request body-size limit before buffering (`routes/media.ts:47-66`); client-controlled `X-Forwarded-For` trusted for rate limits/audit IP (`lib/http.ts:8-17`).
- **MEDIUM:** session revoke IDOR (`routes/auth.ts:177-193` + `auth.service.ts:195-201`); stored `javascript:` URL vector via CMS `href` (`content.service.ts:34,50-58`); misnamed rate-limit env vars (`.env.example:44-49` vs `env.ts:50-55`); unbounded `login:account` lockout; account lockout table unused; seed/migration race plus permanently cached rejected promises (`db/index.ts:130-189`, `seed.service.ts:21-27`); TOTP columns with no implementation; incomplete media reference check; no CAPTCHA on public contact.
- **LOW:** cookie idle/absolute TTL mismatch; no session rotation after password change; audit gaps (throttling, failed writes, reads, no request id); dead `localFilePath()` without traversal guard; `.env.production`-style variants not gitignored; no CSP headers on the SPA document (API-only CSP).

### 15.3 Verified live security posture

`/api/health` on the live domain returns `Cache-Control: no-store`, strict `X-Content-Type-Options`, `X-Frame-Options`, `Permissions-Policy`, `Referrer-Policy`, HSTS, and the API CSP. Preflight from `https://www.avazbeksobirov.uz` is allowed with credentials. Apex `/api/*` requests receive a 308 redirect to www. No live security test was run against admin endpoints.

---

## 16. Performance audit

**Verified build output:** 1982 modules transformed; `index.js` 433.85 kB (137.57 kB gzip), `index.css` 70.81 kB (11.61 kB gzip); 16 admin lazy chunks; build time 4.83s.

Strengths: admin code-split; no heavy animation library; images small locally (~138 kB total in `public/`); project/tool/testimonial images use `loading="lazy"`; content memoized and fetch aborted on unmount; immutable cache headers on file responses; API `no-store`.

Concerns:

- All public sections ship in the initial chunk, including form libraries and Radix Sheet.
- No `manualChunks`, bundle budgets, compression plugin, or source maps (`vite.config.ts:7-22`).
- `Reveal` creates many observers instead of one; public hover/ping/smooth-scroll animations lack reduced-motion handling.
- Four `public/images/project-ph-*.jpeg` files are actually **AVIF data with `.jpeg` extensions** (verified with `file(1)`); browsers with AVIF support render them, but extension-derived MIME handling is wrong.
- Remote `randomuser.me` avatars add third-party requests; Google Fonts CSS is render-blocking (preconnect present, no preload).
- Per-instance `pg.Pool({max:5})` with no pooler (LIKELY connection amplification on Vercel).
- Cold starts re-run migration checks; a failed `readyPromise` is cached forever.
- 30s function timeout vs. up to 32 MB of `sharp` re-encoding in one upload (LIKELY risk under load, unmeasured).
- No measured Lighthouse/Core Web Vitals — no runtime profiling was performed.

---

## 17. SEO audit

**Verified present:** doctype, UTF-8, viewport, `lang="en"`, static title/description/author/keywords, favicon link, `og:type/title/description/image`, `twitter:card`, Google Fonts preconnect.

**Verified missing or wrong:**

| Issue | Evidence | Impact |
|---|---|---|
| No canonical link | `index.html` full file; no JS head mutation anywhere | Duplicate-content risk with SPA fallback |
| `/robots.txt` and `/sitemap.xml` return 200 HTML app shell | Live read-only HTTP check | Crawlers/social bots get no directives or URL list |
| `og:image` is relative `/avatar.jpg` | `index.html:25` | Many social crawlers cannot resolve it |
| No `og:url`, `og:site_name`, `og:locale`, Twitter title/description/image | `index.html:19-26` | Poor link previews |
| No JSON-LD Person/Portfolio structured data | repo-wide search | Missed rich-result opportunities |
| Duplicate `theme-color` | `index.html:7` and `:28-30` | Minor correctness |
| Favicon is the default Vite logo | `public/favicon.svg:1` | Off-brand |
| CMS `seo_title`/`seo_description`/`ogImage` never applied to `<head>` | DB columns + `site-content.ts:42,113,210`; no head mutation in `src` | Admin SEO fields have zero effect |
| SPA-only rendering, no SSR/SSG/prerender | `src/main.tsx:21-46`, no prerender script | Weak crawlability for non-JS bots |
| Live social links are generic homepages | live `/api/public/content` | Trust/branding |

---

## 18. Vercel deployment analysis

**Verified configuration:** `vercel.json` uses Vite preset, `npm run build`, `dist`, rewrites `/api/:path*` → `/api/index` and all other paths → `index.html`, function `api/index.js` with `maxDuration: 30`. Build chain regenerates the tracked API bundle via esbuild (`scripts/bundle-api.mjs:20-47`); natives stay external. `validateProductionEnv()` requires `DATABASE_URL`, Blob driver, and token, failing closed at module load.

**Verified live:** apex redirects (308/301) to www; root returns 200 SPA HTML with `server: Vercel` and HSTS; `/api/health` → `{"ok":true,"driver":"vercel-blob","env":"production"}`; `/api/public/content` → 200 with seeded data; API security headers + CORS present; `/admin/*` falls back to the SPA shell.

**Risks / unknowns:** no `headers` block for the SPA document (no doc-level CSP/cache policy); `APP_URL` must exactly match the origin (currently correct for www — a change to apex would break credentialed admin calls); no Vercel config for regions/memory; external pooler not configured; cold-start bootstrap race; generated bundle staleness if someone runs only `vite build`; Node runtime version on Vercel and plan support for 30s duration are UNKNOWN; DNS registrar, certificate, aliases, redirects, and deployed commit are UNKNOWN (not inspected per instructions).

---

## 19. Existing bugs and errors

| # | Bug | Severity | Evidence |
|---|---|---|---|
| 1 | Admin profile update uses `PUT` but server only has `PATCH` — save always fails | High | `admin-api.ts:222` vs `routes/auth.ts:143`; **runtime-confirmed** |
| 2 | `/admin/contact-test` dev utility is registered in production | High | `AdminShell.tsx:16,32`; `ContactTestPage.tsx:27-30` |
| 3 | Settings PUT response shape mismatch (`{id,key,value}` expected vs `{key,value}` returned) | Low | `admin-api.ts:155-159` vs `routes/content.ts:144` |
| 4 | Duplicate React keys in static project fallback and global admin search | Medium | `constants/index.tsx:117-142` + `Projects.tsx:26`; `AdminHeader.tsx:91` |
| 5 | Testimonials address "David" on Avazbek's site | High | `constants/index.tsx:268,275,282` |
| 6 | Skills with empty `icon` vanish from public About | Medium | `site-content.ts:166-168`, `defaults.ts:100` |
| 7 | Services footer renders an empty line when `price` is null | Medium | `site-content.ts:180`, `Services.tsx:46-50` |
| 8 | Fallback vs seeded content diverge for projects/services/education/experience/stats | Medium | `constants/index.tsx` vs `defaults.ts` |
| 9 | Unread badge never refreshes after message actions | Medium | `AdminLayout.tsx:21-31` |
| 10 | Collection delete buttons have no confirmation and no error handling | Medium | `ContentPage.tsx:82-103,373-377,...` |
| 11 | MediaPicker multi-upload keeps only the last selected image | Low | `MediaPicker.tsx:35-39` |
| 12 | No `aria-label` on hamburger and services CTA link | High/Medium | `Sidebar.tsx:52-54`, `Services.tsx:66-71` |
| 13 | Scroll-spy can select the wrong active link | Medium | `Sidebar.tsx:26-47` |
| 14 | `document.querySelector` on unvalidated CMS `href` can throw | Medium | `Sidebar.tsx:27-29` |
| 15 | Light-theme primary text contrast likely fails WCAG AA | Medium (latent) | `index.css:58` |
| 16 | Broken profile route, env-name mismatch, seed race, TLS/blob issues — see §15 | High/Medium | Appendix A |
| 17 | AVIF images named `.jpeg` | Medium | `public/images/project-ph-*.jpeg` (verified via `file`) |
| 18 | Template copyright residue `codewithsadee` | Low | `src/types/index.ts:2` |

No literal `TODO`/`FIXME` markers were found in `src/`, `server/`, or `README.md`; the unfinished work is expressed as placeholder content and missing features.

---

## 20. Missing functionality

**Public:** desktop navigation; theme toggle; project detail pages; project descriptions/summaries in cards; CMS-managed testimonials; proper search/filtering; privacy policy/terms; sitemap/robots; structured data; per-page head metadata; i18n (Uzbek/English); consent UI on contact form; error/retry UI for API failure.

**Admin:** edit/reorder collection items; project reorder UI and hidden project fields; unarchive; in-app replies; internal notes; channel/delivery metadata; conversation threads; audit filters/pagination/metadata; media metadata/alt text/bulk actions; unsaved-changes guards; 2FA; roles/permissions; forgot-password; realtime unread counts; bulk message actions; export.

**Integrations:** email, Telegram, SMS, CAPTCHA, analytics, webhooks, managed realtime.

**Engineering:** CI pipeline, coverage thresholds, frontend/component tests, E2E smoke tests, npm audit in CI, source maps for the function bundle, staging environment.

---

## 21. Technical debt

- Generated 16.5k-line `api/index.js` is tracked; esbuild is transitive, not declared (`package.json:43-63`, `scripts/bundle-api.mjs:20-47`).
- Single monolithic migration with CHECK text enums mirrored in six Zod schemas; no down migrations or checksums.
- Dead/unused code: `login_attempts` writer without reader; TOTP scaffolding; `lib/crypto.ts` helpers; `requestId`; `pruneRateLimits`; `settingsUpdateSchema`; `localFilePath()`; duplicated password schema; dead client helpers (`getPage`, `getCsrfToken`, `reorderCollection`, `contentApi.update`, `Card`, `EmptyState`).
- Two parallel admin primitive sets and inconsistent styling (hand-styled buttons/selects).
- `Sidebar.tsx` style diverges (double quotes, 4-space indent) from the rest.
- `BLOB_ACCESS` bypasses `env.ts`; `VITE_API_BASE_URL` is used but undocumented; `API_PROXY_TARGET`/`PORT` undocumented.
- Seed data and static fallback data are duplicated sources of truth.
- `settings` values are arbitrary JSON with no schema validation at the UI layer.

---

## 22. Recommended design improvements

1. Replace placeholder content first: testimonials (remove or replace with real, attributed quotes), phone, social URLs, project names/links, resume dates, and hero stats. This yields the largest credibility gain for the least code.
2. Add a persistent desktop nav (top bar or floating pill) while keeping the mobile sheet; add `aria-label` to the hamburger and `aria-current` to active links; add a skip link.
3. Make the design system real: apply CMS `accentColor`, `fontFamily`, `defaultTheme`, and `footerNote`; wire section headings/descriptions from `pages[].content`; split admin CSS from public CSS.
4. Introduce a proper theme toggle with `prefers-color-scheme`, persistence, and verified contrast (fix light-theme primary). Extend reduced-motion handling to ping, smooth scroll, and hover transforms.
5. Enrich project cards with `summary`, category, and date; add a project detail route (`/projects/:slug` — API already exists) with next/previous navigation and proper meta tags.
6. Upgrade the admin inbox to a three-pane layout only when real reply/channel functionality exists; until then label it "Contact submissions" honestly.
7. Empty states, skeletons, and error banners are already good; standardize raw JSON editors with field-level forms for common settings and add schema hints/validation.
8. Replace Vite favicon with a monogram; add an OG image with absolute URL and correct dimensions.

Risks: layout regressions on mobile; theme token changes can subtly break contrast; adding a project route requires SEO/canonical work and new tests; replacing seeded content changes what existing visitors see.

---

## 23. Recommended architecture improvements

1. **Fix correctness/security first** (Appendix A: H-01…H-04, H-09…H-12) before feature work.
2. Move migrations/seed out of the per-request hot path: run them in a deploy step or use an advisory lock + reset failed `readyPromise` with retry/backoff.
3. Add an external connection pooler or reduce per-instance pool size; add connection budget monitoring.
4. Introduce an outbound messaging layer with provider adapters (`EmailProvider`, `TelegramProvider`, `SmsProvider`) behind a queue/outbox table; never send from request handlers directly. Store delivery attempts and webhook events.
5. Add a dedicated chat domain as new migrations (§11.2) with participant-scoped authorization and a managed realtime transport or polling.
6. Add SSR/prerender for public metadata (or at minimum dynamic `<head>` updates from CMS data) plus generated `sitemap.xml`/`robots.txt`.
7. Split public/admin CSS; add `manualChunks`, bundle budgets, and source-map upload.
8. Add CI: `npm ci && npm run typecheck && npm run lint && npm test && npm run build && npm audit`; add frontend unit tests and a few Playwright smoke tests for login → message → profile flows.
9. Declare `esbuild` explicitly and verify the generated bundle is byte-identical in CI.

---

## 24. Testing results

### 24.1 Commands actually executed (this audit)

| Command | Result |
|---|---|
| `npm ci --no-audit --no-fund` | PASS — 645 packages installed from lockfile (no source changes) |
| `npm run typecheck` (`tsc -b`) | PASS — exit 0 |
| `npm run lint` (`eslint .`) | PASS — exit 0 |
| `npm test` (`vitest run`) | **PASS — 5 files, 24 tests, 64.12s** |
| `npm run build` | PASS — `tsc -b && vite build && build:api`; 1982 modules; build 4.83s; bundle regenerated byte-identical (SHA-256 unchanged) |
| Local API smoke (ephemeral in-memory DB) | health 200; public content 200 (7 keys, 3 projects); contact POST 201; unauth admin 401; unknown API 404 |
| Local auth smoke (temporary file DB outside repo) | login OK; `PUT /api/auth/profile` 404; `PATCH /api/auth/profile` 200 |
| Read-only live HTTP checks | apex→www redirect; www root 200 SPA; API health/production driver verified; API headers/CORS verified; `/robots.txt` and `/sitemap.xml` return 200 HTML shell |
| `git status --short` after all work | clean — no tracked files modified |

Note: `npm run lint` initially failed in a sub-agent environment that lacked local dependencies and fell back to system ESLint 6; after `npm ci` with the declared ESLint 9, it passes.

### 24.2 Existing tests

`tests/setup.ts:5-13` resets an in-memory PGlite DB and seeds defaults before each test — real DB integration tests, not shallow mocks.

| Suite | Covers |
|---|---|
| `tests/auth.test.ts:25-73` | Argon2 hash/verify, invalid credentials, login + CSRF + cookie, missing-CSRF 403, unauth 401 |
| `tests/projects.test.ts:31-69` | Unique slugs, draft visibility, publishedAt transitions, filters/pagination |
| `tests/media.test.ts:18-49` | Valid PNG accepted; non-image, oversized dimensions/bytes, disallowed format rejected |
| `tests/storage.test.ts:37-104` | Blob private/public URL behavior, error wrapping, private read (mocked `@vercel/blob`) |
| `tests/routing.test.ts:26-76` | Health, login routing, JSON 404, `/me` 401/200, no credential leakage in login response |

### 24.3 Missing tests

Contact/messages endpoints and rate limits; session expiry/revocation/password change/profile (the broken call went undetected); all React components and `apiFetch`; Vercel rewrite behavior; production env validation; migration/seed races; SEO output. No coverage provider, thresholds, or CI config exists. Frontend test environment is `node` with no jsdom/RTL installed.

---

## 25. Prioritized improvement roadmap

**P0 — before any redesign (security/data correctness)**

1. Fix admin profile method (`admin-api.ts:222` → `PATCH`) and add a regression test. **HIGH**
2. Enable verified Postgres TLS (`db/index.ts:46`); use provider CA / `sslmode=verify-full`. **HIGH**
3. Restrict `/api/files/:key` to known `media` keys + private authorization, and stop public immutable caching for private objects. **HIGH**
4. Remove/gate `/admin/contact-test`. **HIGH**
5. Cap request bodies before parsing; use trusted proxy headers for IP. **MEDIUM**
6. Scope session revocation by admin id; rotate session/CSRF after password change; align cookie TTL with idle TTL. **MEDIUM**
7. Fix rate-limit env names in `.env.example`; reset failed bootstrap promises and seed race. **MEDIUM**

**P1 — product credibility and findability**

8. Replace testimonials/phone/social links/placeholder projects with real data; reconcile fallback vs seed. **HIGH**
9. Add canonical, absolute OG/Twitter tags, `robots.txt`, `sitemap.xml`, JSON-LD, apply CMS SEO fields, favicon. **HIGH**
10. Wire CMS copy/settings into the renderer or remove misleading admin fields. **HIGH**
11. Add collection edit/reorder UI and expose hidden fields; add project reorder UI. **HIGH**
12. Add frontend tests + CI; cover contact and profile flows end to end. **HIGH**

**P2 — chat and channels**

13. Decide honest scope: rename current page to "Contact submissions" or build the chat domain per §11.2. **HIGH**
14. Choose and configure one outbound channel at a time (email first — lowest friction), with provider keys, webhooks, and outbox table. **MEDIUM**
15. Add Telegram only with verified opt-in/chat-id flow; add SMS only with provider and opt-in. **MEDIUM**

**P3 — design and performance polish**

16. Desktop nav + a11y fixes; theme toggle; reduced-motion; shared observer. **MEDIUM**
17. Project detail route + richer cards; split CSS; chunking/budgets; rename AVIF files. **MEDIUM**
18. Audit log filters/pagination; media metadata; unsaved-changes guards; modal focus trap. **LOW/MEDIUM**
19. Remove dead code/TOTP scaffolding or implement 2FA; declare esbuild; upload source maps. **LOW**

---

## Appendix A — Master issue register

Every issue below lists severity, exact module, root cause, recommended solution, and the risk of fixing it. "H" = High, "M" = Medium, "L" = Low. No Critical issue was verified.

| ID | Sev | File / module | Root cause | Recommended solution | Risk of fixing |
|---|---|---|---|---|---|
| H-01 | H | `server/db/index.ts:41-47` | `ssl: { rejectUnauthorized: false }` in production disables certificate validation | Use provider CA via `NODE_EXTRA_CA_CERTS`/`ca`, or `sslmode=verify-full` in DSN | Provider-specific CA misconfiguration can break DB connectivity; stage first |
| H-02 | H | `server/storage/vercel-blob.ts:39-43`; `server/routes/files.ts:29-45` | Private blob URLs are rewritten to a public, unauthenticated proxy with `public, max-age=31536000, immutable` | Restrict keys to DB `media` records, require auth/signed URLs for private content, set private cache headers | Existing cached URLs may stop working; public media URL changes require CMS data updates |
| H-03 | H | `src/admin/admin-api.ts:222` vs `server/routes/auth.ts:143` | Client uses `PUT`; server registers `PATCH` | Change client to `PATCH` (or add a `PUT` alias); add regression test Profile updates start working; cached clients need reload |
| H-04 | H | `src/admin/AdminShell.tsx:16,32`; `ContactTestPage.tsx:27-30` | Dev utility route shipped unconditionally | Remove route/component or gate with `import.meta.env.DEV` | Small: removes a debug convenience |
| H-05 | H | `src/admin/pages/ContentPage.tsx:316-684`; `admin-api.ts:182-205`; `routes/content.ts:75-90` | Update/reorder helpers and endpoints exist but no UI calls them | Add edit forms and reorder controls; expose `visible`, `sortOrder`, `proficiency`, `link` | UI complexity; accidental content changes without validation/undo |
| H-06 | H | `MessagesPage.tsx:263-332`; `services/messages.service.ts:11-20`; `db/migrations.ts:164-175` | Inbox modeled as single anonymous submissions; no conversation domain | Build chat domain per §11.2 or rename feature honestly | Large scope; migration of existing rows; privacy/consent design needed |
| H-07 | H | `index.html:1-43`; `vercel.json`; live `/robots.txt`, `/sitemap.xml` | SPA-only, no canonical/sitemap/robots/structured data; CMS SEO unused | Add generated static SEO artifacts + runtime head updates or prerender | Canonical/origin mistakes can deindex pages; generated sitemap must stay in sync |
| H-08 | H | `tests/**`; `vitest.config.ts:5`; no `.github/workflows` | No frontend/component tests, no contact/profile tests, no CI | Add jsdom/RTL tests, contact/profile API tests, CI pipeline | Test infra additions and possible discovery of more bugs |
| H-09 | M | `.env.example:44-49` vs `server/env.ts:50-55` | Six documented rate-limit names don't match consumed names | Rename example vars or code; validate numeric env values | Existing Vercel env values under old names become inert; must reconfigure |
| H-10 | M | `server/db/index.ts:130-189`; `seed.service.ts:21-27` | Bootstrap promise cached on rejection; concurrent cold starts race seed sentinel | Add retry/reset, advisory lock, `on conflict do nothing` for seeded inserts | Extra DB round trips; lock contention on cold starts |
| H-11 | M | `server/lib/http.ts:8-17` | First `X-Forwarded-For` value trusted for rate limiting and audit IP | Use platform-verified header (`x-real-ip`/trusted last hop), never client input | Platform-dependent; wrong header can break rate limits/audit fidelity |
| H-12 | M | `server/routes/media.ts:47-66`; `app.ts` middleware | Multipart/JSON fully buffered before size validation | Global content-length/body limit + streaming parser | Large legitimate uploads may need config changes; error semantics change |
| H-13 | M | `routes/auth.ts:177-193`; `auth.service.ts:195-201` | Session delete query has no `admin_id` predicate | Scope query by current admin id and add test | Admins can no longer revoke sessions belonging to others (desired) |
| H-14 | M | `content.service.ts:34,50-58`; `Sidebar.tsx:66,87`; `Footer.tsx:28,43` | `href`/`link` accept arbitrary schemes and render into anchor `href` | Validate relative paths or `http(s):` at schema level; sanitize existing rows | Existing admin-entered links using odd schemes will be rejected |
| H-15 | M | `routes/auth.ts:42-53`; `rateLimit.service.ts:38` | Per-email login bucket lets attacker lock a victim account; `login_attempts` unused | Progressive backoff tied to IP+account, CAPTCHA after threshold, audit 429s | More friction for legitimate users; provider/CAPTCHA cost |
| H-16 | H | `constants/index.tsx:263-285`; `site-content.ts:130,203` | Testimonials hardcoded and address wrong person; not CMS-backed | Replace with real quotes or remove section; add CMS collection if retained | Content owner must supply real testimonials; section may temporarily disappear |
| H-17 | H | `Sidebar.tsx:51-75`; `PublicSite.tsx:11-27` | Hamburger-only nav, unnamed trigger, no skip link/`aria-current` | Add desktop nav, labels, skip link, active state | Layout regression risk; requires responsive QA |
| H-18 | H | `ContentContext.tsx:18-54`; `hooks.ts:13-19` | Loading/error/reload state never rendered | Add status UI/retry banner and timeout | Fallback content would be visibly replaced on slow networks |
| H-19 | M | `constants/index.tsx:117-142`; `Projects.tsx:26` | Four identical fallback projects produce duplicate keys/placeholder content | Replace with distinct real fallbacks and stable id keys | Changes offline/API-down appearance |
| H-20 | M | `components/sections/*.tsx`; `site-content.ts:204-211` | CMS page copy/settings mapped but not consumed by headings/CTAs/theme/footer | Wire fields or remove from admin | Admin content that was ignored suddenly becomes visible; review needed |
| H-21 | M | `AdminLayout.tsx:21-31`; `MessagesPage.tsx` | Unread count fetched once; no polling/realtime | Refresh after mutations and poll/SSE | Slight extra API load |
| H-22 | M | `constants/index.tsx:68,94-115,144-178`; `defaults.ts:77,92-94` | Placeholder phone/socials/resume/stats published | Replace with verified data; reconcile two data sources | Requires owner-supplied facts |
| H-23 | M | `media.service.ts:226-239` | Reference check ignores `cover_media_id`, `experiences.link`, JSON settings/pages | Extend checks or add explicit join table | More delete operations will be blocked (correct but surprising) |
| H-24 | M | `Modal.tsx:24-84`; `MediaCard.tsx:107`; `ProjectEditorPage.tsx:287-299` | No focus trap/restore; hover-only actions | Add focus trap and `focus-within`/always-visible touch actions | Visual density changes |
| H-25 | L | `middleware/auth.ts:18-26` vs `env.ts:44-46` | Cookie maxAge = 30d absolute while idle TTL = 24h | Align maxAge with idle TTL and rely on refresh | Users with long idle sessions get logged out sooner (intended) |
| H-26 | L | `routes/auth.ts:107-141`; `auth.service.ts:129` | Password change keeps current session and CSRF token | Rotate current session or revoke all and re-login | User is signed out after password change |
| H-27 | M | `db/migrations.ts:22-23`; `cms-types.ts:107` | TOTP columns/types exist with no implementation or encryption | Implement encrypted TOTP with enrollment/verify or remove fields | Removing fields is a schema change; implementing needs new secrets/UI |
| H-28 | M | `api/index.js`; `scripts/bundle-api.mjs:20-47`; `package.json` | Generated bundle tracked; esbuild transitive; no sourcemaps | Declare esbuild, verify bundle in CI, upload sourcemaps | CI complexity; sourcemap exposure must be controlled |
| H-29 | M | `routes/public.ts:45-79`; whole repo | No email/Telegram/SMS provider or notification | Add outbox + provider adapters (§12-14) | Provider costs, webhook security, privacy obligations |
| H-30 | M | `Contact.tsx:165-264`; `routes/public.ts:45-60` | No CAPTCHA/honeypot/consent; IP rate limit spoofable | Honeypot + provider CAPTCHA + consent text | UX friction; accessibility of CAPTCHA must be handled |
| H-31 | M | `public/images/project-ph-*.jpeg` | AVIF data with `.jpeg` extension | Rename to `.avif` and update references, or re-encode as JPEG | Broken images if references missed; CDN cache invalidation |
| H-32 | L | `src/admin/components/ui.tsx:5-15,55-71`; `admin-api.ts:139-140,173-177`; `lib/api.ts:15`; `lib/crypto.ts` | Dead/duplicated helpers and primitives | Remove or consolidate after usage audit | Low; verify no dynamic imports |
| H-33 | L | `PublicSite.tsx:15,23`; `index.css:287-289`; `Reveal.tsx:44` | Footer in `<main>`; partial reduced-motion; many observers | Fix landmarks, global `prefers-reduced-motion`, shared observer | Visual QA needed |
| H-34 | M | `src/**` (no ErrorBoundary) | Render error blanks the whole app | Add route/error boundaries with recovery UI | Error boundaries can mask bugs if not logged |
| H-35 | M | `lib/api.ts:74-94`; `ProtectedAdmin.tsx` | No global 401/403 handling; stale auth state | Redirect to login on 401 and clear auth/CSRF | Must avoid redirect loops on public endpoints |
| H-36 | L | `AdminHeader.tsx:91`; `MessagesPage.tsx:184`; `AuditPage.tsx:71-78` | Duplicate keys, `aria-label` on non-interactive span, table headers without `scope` | Small a11y/key fixes | Minimal |
| H-37 | M | `AuditPage.tsx:17-105`; `audit.service.ts` | No filters/search/metadata/pagination; 429s/failures unlogged | Add filters, pagination, requestId, failure auditing | Larger log storage; PII review |
| H-38 | M | `ProjectEditorPage.tsx:154-156`; `ContentPage.tsx:185-312` | No unsaved-changes guard | Add dirty-state confirmation | Minor UX friction |
| H-39 | L | `.gitignore:28-30` | Non-`.local` `.env.*` files not ignored | Add `.env.*` with `!.env.example` exception | Ensure example stays tracked |
| H-40 | L | `index.html:7,28-30,25`; `favicon.svg` | Duplicate theme-color, relative OG image, Vite favicon | Fix metadata and branding | Low |

---

## Final handoff notes for the next engineer

Start with P0 items in §25. The code is internally consistent and well-typed, so changes are low-risk if you keep the existing layering (Hono routes → services → DB adapter; client `apiFetch` → `admin-api` helpers → pages). Preserve the good parts: parameterised SQL, CSRF/session design, image validation, audit logging, skeletons/empty states, and the clean component structure. Do not treat the static fallback content as a content source — it is an emergency offline snapshot; the seeded CMS data is authoritative. Verify every integration against real provider behavior before showing any "send" button in the UI.
