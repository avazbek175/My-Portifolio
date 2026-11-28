# Phase 6.1 Report — Final Vercel Hobby Configuration

## 1. Scope and decision

- Vercel account plan: **Hobby**.
- Explicit selection: **Option C — external scheduler with five-minute processing**.
- Pro and Enterprise are not proposed and are not the default solution.
- The project no longer depends on Vercel Cron.
- Strict rules observed: no production deployment, GitHub push, commit, production env change, production DB access, real messages, destructive change, or overwrite of existing work.

Source inspected directly:

- `PHASE_5_REPORT.md`
- `PHASE_6_REPORT.md`
- `vercel.json`
- `server/routes/conversations.ts`
- `server/services/messaging.ts`

`PHASE_5_REPORT.md` and `PHASE_6_REPORT.md` were preserved unchanged. `PHASE_6_REPORT.md` section 6 described alternatives; this report supersedes those alternatives with the explicit Hobby Option C decision.

## 2. Vercel Hobby configuration

Final `vercel.json`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "vite",
  "buildCommand": "npm run build",
  "outputDirectory": "dist",
  "rewrites": [
    { "source": "/api/:path*", "destination": "/api/index" },
    { "source": "/projects/:slug", "destination": "/projects/:slug.html" },
    { "source": "/((?!api/).*)", "destination": "/index.html" }
  ],
  "functions": {
    "api/index.js": {
      "maxDuration": 30
    }
  }
}
```

Preserved:

- `$schema`
- `framework: vite`
- `buildCommand: npm run build`
- `outputDirectory: dist`
- `/api/:path*` rewrite to the bundled Hono function
- `/projects/:slug` rewrite to prerendered page files
- SPA fallback rewrite for admin/public client routes
- `api/index.js` function config with `maxDuration: 30`

Static asset delivery is unchanged; Vercel's filesystem layer still serves `dist/assets`, `dist/images`, `dist/avatar.jpg`, `dist/favicon.svg`, `dist/robots.txt`, and `dist/sitemap.xml` before the SPA fallback.

## 3. Exact vercel.json change

Only the Vercel Cron block was removed:

```diff
@@ -12,11 +12,5 @@
     "api/index.js": {
       "maxDuration": 30
     }
-  },
-  "crons": [
-    {
-      "path": "/api/cron/outbox",
-      "schedule": "*/5 * * * *"
-    }
-  ]
+  }
 }
```

## 4. External scheduler architecture

```text
External scheduler
  -> HTTPS GET /api/cron/outbox every 5 minutes
  -> Authorization: Bearer <CRON_SECRET>
  -> bundled Hono API on Vercel Hobby
  -> processOutbox(20)
  -> atomic DB claim with lease
  -> email / Telegram / SMS adapters
```

Endpoint behavior is implemented in `server/routes/conversations.ts:220-234`:

- GET and POST are both accepted by the same bearer-protected handler.
- Missing `CRON_SECRET` returns `503`.
- Invalid or missing bearer returns `401`.
- Valid bearer returns `200` with processing counts.

Outbox behavior is implemented in `server/services/messaging.ts:255-365`:

- Rows are claimed one at a time with `FOR UPDATE SKIP LOCKED`.
- `processing_started_at` lease prevents concurrent double processing.
- Expired leases can be reclaimed.
- `idempotency_key`, retry backoff, and dead-lettering prevent duplicate successful deliveries.

The admin manual trigger at `POST /api/admin/conversations/outbox/process` is unchanged and remains behind admin authentication plus CSRF.

Full instructions are in `docs/EXTERNAL_SCHEDULER.md`.

## 5. Ubuntu cron instructions

The documented setup creates:

- `/etc/portfolio-cron.env` with mode `0600`, owner `root:root`.
- `/usr/local/bin/portfolio-outbox-cron`, a runner that:
  - Reads the secret from the env file.
  - Sends the header through `curl --config -` so the secret is not in the process list or URL.
  - Uses `flock` to skip overlapping invocations.
  - Retries network errors and `5xx` responses up to three attempts.
  - Logs only status and processing counts.
  - Alerts via syslog after repeated failures.

Essential commands:

```bash
sudo install -m 0600 /dev/null /etc/portfolio-cron.env
sudo sh -c 'umask 077; cat >> /etc/portfolio-cron.env <<EOF
CRON_SECRET=<paste-secret-here>
PORTFOLIO_OUTBOX_URL=https://<deployment-domain>/api/cron/outbox
EOF'
sudo chown root:root /etc/portfolio-cron.env
sudo chmod 0600 /etc/portfolio-cron.env
```

Cron entry:

```cron
*/5 * * * * /usr/local/bin/portfolio-outbox-cron
```

Verification:

```bash
journalctl -t portfolio-outbox-cron -n 50 --no-pager
```

## 6. Ubuntu systemd timer instructions

Service unit `/etc/systemd/system/portfolio-outbox.service`:

```ini
[Unit]
Description=Portfolio outbox processor
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
TimeoutStartSec=40s
ExecStart=/usr/local/bin/portfolio-outbox-cron
```

Timer unit `/etc/systemd/system/portfolio-outbox.timer`:

```ini
[Unit]
Description=Run portfolio outbox processor every five minutes

[Timer]
OnBootSec=5min
OnUnitActiveSec=5min
AccuracySec=30s
RandomizedDelaySec=15s
Persistent=true
Unit=portfolio-outbox.service

[Install]
WantedBy=timers.target
```

Enable and inspect:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now portfolio-outbox.timer
systemctl list-timers portfolio-outbox.timer --no-pager
sudo systemctl start portfolio-outbox.service
journalctl -u portfolio-outbox.service -n 50 --no-pager
```

Only one scheduler (cron or systemd timer) should be enabled. The runner's `flock` guard prevents overlap even if both are accidentally enabled.

## 7. Hosted scheduler instructions

Configure the hosted scheduler with:

| Setting | Value |
| --- | --- |
| Schedule | Every 5 minutes (`*/5 * * * *`) |
| Method | `GET` |
| URL | `https://<deployment-domain>/api/cron/outbox` |
| Header | `Authorization: Bearer <CRON_SECRET>` |
| Timeout | 25–30 seconds |
| Retry | 2–3 retries on network errors and `5xx` |
| Alert | After 3 consecutive failures |
| Overlap | Enable `skip if running` if supported |

Use the provider's secret store for `<CRON_SECRET>`. If the provider cannot set custom headers, do not use it. Do not place the secret in the URL, query string, job name, description, or logs.

## 8. Security requirements

- Secret is sent only as a bearer header over HTTPS.
- Secret is never in the URL.
- Ubuntu env file is `0600 root:root`; hosted providers must use secret storage.
- Runner logs only HTTP status and `processed`, `succeeded`, `failed` counts.
- Runner does not print response bodies or request headers.
- Runner uses `curl --config -` to avoid exposing the secret in the process list.
- Transient network errors and `5xx` responses are retried.
- Repeated failures are alerted through syslog by default and should be connected to the chosen monitoring system.
- Overlapping invocations are skipped with `flock` on Ubuntu or provider overlap controls on hosted schedulers.
- No real secret, real message, or production access was used during this phase.

## 9. Endpoint verification

Verified by tests, not by production calls:

- GET with correct bearer returns `200` — `tests/routing.test.ts`.
- GET with incorrect bearer returns `401` — `tests/routing.test.ts`.
- GET with missing bearer returns `401` — `tests/routing.test.ts`.
- Missing `CRON_SECRET` returns `503` — `tests/routing.test.ts`.
- Concurrent authorized requests all succeed without leaking the secret — `tests/routing.test.ts`.
- Repeated processing never sends the same outbox row twice — `tests/conversations.test.ts`.
- Expired leases are reclaimed and active leases are not stolen — `tests/conversations.test.ts`.
- Duplicate webhook events are recorded once — `tests/conversations.test.ts`.
- Admin manual processing remains authenticated and CSRF-protected — `tests/routing.test.ts`.

Regression tests added or updated:

- `tests/build-safety.test.ts`
  - `vercel.json` does not contain `crons`, `"crons"`, or `*/5 * * * *`.
  - API rewrites and function config are preserved exactly.
  - The protected endpoint still accepts GET.
- `tests/phase3-safety.test.ts`
  - Updated the old Vercel Cron expectation to assert Hobby-compatible external scheduling and the presence of `docs/EXTERNAL_SCHEDULER.md`.
  - No tests were removed.

## 10. Test results

Commands run:

```bash
npm run lint
npm run typecheck
npm test -- --run
npm run build
```

Results:

- `npm run lint` — passed.
- `npm run typecheck` — passed.
- `npm test -- --run` — passed: **20 files, 119 tests**.
- `npm run build` — passed.
- Prerender fallback build generated one page and a one-URL sitemap, as expected without build-time CMS DB access.
- `api/index.js` regenerated by the final build.

The first full run exposed one stale Phase 3 test that expected Vercel `crons`; it was updated to assert the new Hobby Option C configuration, then the full suite passed.

## 11. Remaining staging blockers

- Choose the concrete staging/production domain and scheduler host.
- Store `CRON_SECRET` in the deployment environment and the scheduler's secret store; do not put it in tracked files.
- Confirm the scheduler is actually configured to run every five minutes with GET and the bearer header.
- Configure and verify `DATABASE_URL`, SSL variables, `SITE_ORIGIN`, `APP_URL`, and blob storage.
- Take and restore-test a staging DB backup before first request triggers migrations.
- Ensure build-time DB access so prerender emits real project pages and sitemap entries.
- Verify scheduler logs show only status and counts in staging.
- Confirm no overlapping invocations occur and alerting works after simulated failures.
- Configure provider credentials only in sandbox/staging; do not send real messages during automated verification.
- Provision and rotate the admin account securely.
- Obtain explicit approval before any deployment; none was performed here.

## 12. Final verdict

**PHASE 6.1 LOCAL CONFIGURATION COMPLETE.**

The project is now configured for Vercel Hobby with an external five-minute scheduler and no Vercel Cron dependency. All local verification passed. The release remains blocked from production until the external scheduler, environment configuration, backup/restore, and staging smoke checklist are completed and approved.
