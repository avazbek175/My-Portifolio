# External Scheduler for Outbox Processing

This project runs on Vercel Hobby and uses **Option C: external scheduler with five-minute processing**.

Vercel Cron is intentionally not used. `vercel.json` must not contain a `crons` key. The external scheduler calls:

```text
GET https://<deployment-domain>/api/cron/outbox
Authorization: Bearer <CRON_SECRET>
```

The secret must be sent only in the `Authorization` header. Never put it in the URL, query string, fragment, scheduler name, or logs.

## Endpoint contract

- `200` with `{ "ok": true, "processed": N, "succeeded": N, "failed": N }` — success.
- `401` with `{ "ok": false, "error": "unauthorized" }` — missing or incorrect bearer token.
- `503` with `{ "ok": false, "error": "cron_not_configured" }` — `CRON_SECRET` is not configured on the deployment.
- The endpoint accepts both GET and POST, but the external scheduler must use GET.
- The admin manual trigger at `POST /api/admin/conversations/outbox/process` remains behind admin authentication and CSRF. Do not replace it with the public bearer endpoint.

Every scheduler configuration must:

- Run every five minutes.
- Use HTTPS.
- Send `Authorization: Bearer <CRON_SECRET>`.
- Log only HTTP status and processing counts.
- Retry transient network errors and `5xx` responses.
- Alert after repeated failures.
- Avoid overlapping invocations where the platform supports it.
- Never print the secret in logs.

## Shared Ubuntu script

Both Ubuntu options use the same runner script. These instructions are examples only; they do not create or configure a VPS automatically.

Install dependencies if needed:

```bash
sudo apt-get update
sudo apt-get install -y curl ca-certificates util-linux python3
```

Create the restricted environment file:

```bash
sudo install -m 0600 /dev/null /etc/portfolio-cron.env
sudo sh -c 'umask 077; cat >> /etc/portfolio-cron.env <<EOF
CRON_SECRET=<paste-secret-here>
PORTFOLIO_OUTBOX_URL=https://<deployment-domain>/api/cron/outbox
EOF'
sudo chown root:root /etc/portfolio-cron.env
sudo chmod 0600 /etc/portfolio-cron.env
sudo stat -c '%a %U:%G %n' /etc/portfolio-cron.env
```

Expected permissions: `600 root:root /etc/portfolio-cron.env`.

Create the runner:

```bash
sudo install -m 0755 /dev/null /usr/local/bin/portfolio-outbox-cron
sudo nano /usr/local/bin/portfolio-outbox-cron
```

Paste this script:

```bash
#!/usr/bin/env bash
set -Eeuo pipefail

ENV_FILE="${PORTFOLIO_CRON_ENV:-/etc/portfolio-cron.env}"

if [[ ! -r "$ENV_FILE" ]]; then
  logger -p daemon.err -t portfolio-outbox-cron "environment file is not readable"
  exit 1
fi

set -a
source "$ENV_FILE"
set +a

: "${CRON_SECRET:?CRON_SECRET is not set}"
: "${PORTFOLIO_OUTBOX_URL:?PORTFOLIO_OUTBOX_URL is not set}"

exec 9>/run/lock/portfolio-outbox-cron.lock
if ! flock -n 9; then
  logger -t portfolio-outbox-cron "skipped: previous invocation still running"
  exit 0
fi

response_file="$(mktemp)"
trap 'rm -f "$response_file"' EXIT

send_once() {
  local http_code curl_status
  : > "$response_file"
  set +e
  http_code="$(
    curl --silent --show-error --connect-timeout 10 --max-time 25 \
      --output "$response_file" --write-out '%{http_code}' \
      --config - "$PORTFOLIO_OUTBOX_URL" <<EOF
header = "Authorization: Bearer ${CRON_SECRET}"
EOF
  )"
  curl_status=$?
  set -e
  if [ "$curl_status" -ne 0 ]; then
    printf 'network_error'
    return
  fi
  printf '%s' "$http_code"
}

log_counts() {
  python3 - "$response_file" <<'PY'
import json
import sys

try:
    with open(sys.argv[1], encoding="utf-8") as handle:
        data = json.load(handle)
    print(
        "processed={} succeeded={} failed={}".format(
            data.get("processed", "?"),
            data.get("succeeded", "?"),
            data.get("failed", "?"),
        )
    )
except Exception:
    print("processed=? succeeded=? failed=?")
PY
}

for attempt in 1 2 3; do
  http_code="$(send_once)"
  if [[ "$http_code" =~ ^2[0-9][0-9]$ ]]; then
    logger -t portfolio-outbox-cron "status=$http_code $(log_counts)"
    exit 0
  fi
  if [[ "$http_code" == network_error || "$http_code" == 5* ]]; then
    if [ "$attempt" -lt 3 ]; then
      sleep $((attempt * 10))
      continue
    fi
  fi
  break
done

logger -p daemon.err -t portfolio-outbox-cron "status=$http_code $(log_counts)"
logger -p daemon.err -t portfolio-outbox-cron "ALERT: outbox scheduler failed after 3 attempts"
exit 1
```

Apply permissions and run once manually:

```bash
sudo chmod 0755 /usr/local/bin/portfolio-outbox-cron
sudo /usr/local/bin/portfolio-outbox-cron
```

The manual run should log `status=200 processed=... succeeded=... failed=...`. It must never log the bearer token.

## A. Ubuntu VPS cron

Install the cron daemon if needed:

```bash
sudo apt-get install -y cron
sudo systemctl enable --now cron
```

Create the root crontab entry:

```bash
sudo crontab -e
```

Add this single line:

```cron
*/5 * * * * /usr/local/bin/portfolio-outbox-cron
```

The script uses `flock`, so overlapping invocations are skipped instead of running concurrently.

View logs:

```bash
journalctl -t portfolio-outbox-cron -n 50 --no-pager
```

If syslog is unavailable on the host, redirect cron output to a protected log file instead:

```cron
*/5 * * * * /usr/local/bin/portfolio-outbox-cron >> /var/log/portfolio-outbox-cron.log 2>&1
```

Do not add `set -x` to the script and do not log the environment file.

## B. Ubuntu VPS systemd timer

Create the service:

```bash
sudo install -m 0644 /dev/null /etc/systemd/system/portfolio-outbox.service
sudo nano /etc/systemd/system/portfolio-outbox.service
```

Paste:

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

Create the timer:

```bash
sudo install -m 0644 /dev/null /etc/systemd/system/portfolio-outbox.timer
sudo nano /etc/systemd/system/portfolio-outbox.timer
```

Paste:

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

Enable and verify:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now portfolio-outbox.timer
systemctl list-timers portfolio-outbox.timer --no-pager
sudo systemctl start portfolio-outbox.service
journalctl -u portfolio-outbox.service -n 50 --no-pager
```

The runner script still uses `flock`, which protects against overlap even if the timer and cron are both enabled by mistake. Enable only one scheduler.

## C. External hosted HTTP scheduler

Use any hosted scheduler that supports custom headers and secret storage. Configure it with:

| Setting | Value |
| --- | --- |
| Schedule | Every 5 minutes (`*/5 * * * *`) |
| Method | `GET` |
| URL | `https://<deployment-domain>/api/cron/outbox` |
| Header name | `Authorization` |
| Header value | `Bearer <CRON_SECRET>` |
| Timeout | 25–30 seconds |
| Retry | 2–3 retries on network errors and `5xx` |
| Alert | After 3 consecutive failed runs |
| Overlap control | Enable `skip if running` if supported |

Security requirements:

- Store `<CRON_SECRET>` in the scheduler's secret store, not in a public job name, description, URL, or query string.
- Use an account with least privilege and rotate the secret if it is ever exposed.
- Confirm the scheduler uses HTTPS and validates TLS certificates.
- Log only status and counts; do not enable request-body or request-header logging.
- If the provider cannot set custom headers, do not use it for this endpoint.
- If the provider cannot avoid overlap, rely on the endpoint lease plus idempotency, and monitor for repeated `processed=0` results.

Manual validation from a trusted shell:

```bash
set -a
source /etc/portfolio-cron.env
set +a

curl --silent --show-error --connect-timeout 10 --max-time 25 \
  --output /dev/null --write-out 'HTTP %{http_code}\n' \
  --config - "$PORTFOLIO_OUTBOX_URL" <<EOF
header = "Authorization: Bearer ${CRON_SECRET}"
EOF
```

Expected output: `HTTP 200`.

To verify failure behavior without a real secret, use a dummy value in a local test environment only; never send a guessed secret to production.
