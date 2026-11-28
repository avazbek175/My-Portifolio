# Telegram Admin Bot environment setup

`TELEGRAM_ADMIN_IDS` is server-only. Never expose it through a `VITE_` variable or any client bundle.

## Format

- Comma-separated Telegram numeric user IDs.
- Whitespace around commas is ignored.
- Each ID must contain only digits and be a positive integer.
- Duplicate IDs are ignored.
- An empty value grants admin rights to nobody.
- An invalid value fails server startup closed with `Invalid TELEGRAM_ADMIN_IDS`.
- Authentication uses `message.from.id` / `callback_query.from.id` only. Username is never accepted.

Example shape without real values:

```text
TELEGRAM_ADMIN_IDS=<numeric-admin-id-1>,<numeric-admin-id-2>
```

Retrieve numeric IDs from Telegram update data using a secure diagnostic flow. Do not use usernames, display names, or bot username strings as admin identifiers.

## Vercel Preview

1. Open the Vercel project → **Settings** → **Environment Variables**.
2. Add `TELEGRAM_ADMIN_IDS` with the Preview environment scope.
3. Use a Preview-specific bot and Preview-specific admin IDs when possible.
4. Ensure these related Preview variables are also set:
   - `APP_URL` = exact Preview HTTPS URL
   - `TELEGRAM_BOT_TOKEN`
   - `TELEGRAM_BOT_USERNAME`
   - `TELEGRAM_WEBHOOK_SECRET`
   - `TELEGRAM_API_BASE_URL=https://api.telegram.org`
5. Redeploy Preview after changing environment variables.
6. Register the Preview webhook with the Preview URL and secret, then verify with `getWebhookInfo`.
7. Smoke-test with a Preview admin chat and a non-admin chat. Confirm only the admin receives the menu.

## Vercel Production

1. Open the Vercel project → **Settings** → **Environment Variables**.
2. Add `TELEGRAM_ADMIN_IDS` with the Production environment scope.
3. Use Production bot credentials and the final approved admin ID list from a secret manager.
4. Ensure these related Production variables are also set:
   - `APP_URL` = exact production HTTPS URL
   - `TELEGRAM_BOT_TOKEN`
   - `TELEGRAM_BOT_USERNAME`
   - `TELEGRAM_WEBHOOK_SECRET`
   - `TELEGRAM_API_BASE_URL=https://api.telegram.org`
5. Redeploy Production after changing environment variables.
6. Register the Production webhook with the production URL and secret, then verify with `getWebhookInfo`.
7. Confirm admin and non-admin `/start` behavior before allowing real traffic.

## Rotation

- To remove an admin, remove that numeric ID from the scoped environment variable and redeploy.
- To disable the admin bot completely, set `TELEGRAM_ADMIN_IDS` to an empty value and redeploy.
- Do not paste values into chat, issues, logs, or repository files.
