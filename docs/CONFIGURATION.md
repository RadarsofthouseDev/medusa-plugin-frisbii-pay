# Configuration Guide

## Overview

The Frisbii Payment Plugin is configurable through two sources:

1. **`medusa-config.js`** — one-time bootstrap options (API keys as fallback, API mode).
2. **Admin UI** — all other settings, stored in the `frisbii_config_entry` database table and editable at runtime without restarting the server.

## Understanding Plugin vs Provider

In **Medusa v2**, payment integrations use a two-part registration:

1. **Plugin** (`plugins` array): Registers the data module, API routes, workflows, and scheduled jobs.
2. **Provider** (`modules` array): Registers the payment provider for actual payment processing.

This separation follows Medusa v2 best practices and is identical to official plugins like Stripe, PayPal, and Adyen.

> **For a complete medusa-config.js example**, see [MEDUSA_CONFIG_EXAMPLE.md](./MEDUSA_CONFIG_EXAMPLE.md)

## medusa-config.js Setup

```javascript
// In medusa-config.js

import { loadEnv, defineConfig } from '@medusajs/framework/utils'
loadEnv(process.env.NODE_ENV || 'development', process.cwd())

module.exports = defineConfig({
  // 1. Register plugin (data module, API routes, workflows, jobs)
  plugins: [
    {
      resolve: "@rdsofthouse/medusa-plugin-frisbii-pay",
      options: {},
    },
  ],

  // 2. Register payment provider in modules
  modules: [
    {
      resolve: "@medusajs/medusa/notification",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/notification-local",
            id: "local-notification",
            options: {
              channels: ["email"],
            },
          },
        ],
      },
    },
    {
      resolve: "@medusajs/medusa/payment",
      options: {
        providers: [
          {
            resolve: "@rdsofthouse/medusa-plugin-frisbii-pay/providers/frisbii",
            id: "frisbii-payment",
            options: {
              // Env var fallbacks — only used when no DB config has been saved yet
              apiKeyTest: process.env.FRISBII_API_KEY_TEST,
              apiKeyLive: process.env.FRISBII_API_KEY_LIVE,
              apiMode: process.env.FRISBII_API_MODE || "test",
            },
          },
        ],
      },
    },
  ],
})

```

### Provider options

| Option | Env var | Default | Purpose |
|--------|---------|---------|---------|
| `apiKeyTest` | `FRISBII_API_KEY_TEST` | — | Reepay private test key (fallback only) |
| `apiKeyLive` | `FRISBII_API_KEY_LIVE` | — | Reepay private live key (fallback only) |
| `apiMode` | `FRISBII_API_MODE` | `"test"` | Active key mode: `"test"` or `"live"` (fallback only) |

These options are **fallback only**. Once you save config via the Admin UI, the database values take precedence. The provider reloads config from the database every 30 seconds.

## Environment Variables

Create a `.env` file in your Medusa backend root:

```bash
# Reepay API Keys (fallback when no DB config is saved)
FRISBII_API_KEY_TEST=priv_test_xxxxxxxxxxxxxxxx
FRISBII_API_KEY_LIVE=priv_xxxxxxxxxxxxxxxx

# API Mode — "test" or "live" (fallback only)
FRISBII_API_MODE=test

# (Optional) Override the directory for log files
# Default: {project_root}/var/log/frisbii
# FRISBII_LOG_DIR=/var/log/frisbii
#
# ⚠️  Important for Medusa develop mode (`npx medusa develop`):
# The default log directory is INSIDE apps/backend/, which is watched by
# Medusa's file watcher. Every log write triggers a dev-server restart,
# breaking in-flight payment capture requests.
# Set FRISBII_LOG_DIR to a path OUTSIDE apps/backend/ to prevent this:
# FRISBII_LOG_DIR=C:/my_project/var/log/frisbii
```

---

## Configuration Settings Reference

All settings below are managed through **Admin → Settings → Frisbii Pay** and stored in the `frisbii_config_entry` table.

### API Credentials

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `api_key_test` | string | `""` | Reepay private test API key |
| `api_key_live` | string | `""` | Reepay private live API key |
| `api_mode` | enum | `"test"` | Active key mode: `test` or `live` |

### Checkout Display

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `enabled` | boolean | `false` | Enable the plugin in the storefront |
| `title` | string | `"Frisbii Pay"` | Name shown in the checkout payment step |
| `display_type` | enum | `"overlay"` | How the Reepay checkout window opens: `embedded`, `overlay`, or `redirect` |
| `locale` | string | `"en_GB"` | Language for both the Admin UI and the Reepay checkout window |

### Payment Processing

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `send_order_lines` | boolean | `true` | Send itemised order lines to Reepay (see below) |
| `auto_capture` | boolean | `false` | Automatically capture payment after an order is placed |
| `send_order_email` | boolean | `true` | Send an order confirmation email via Medusa's Notification Module |

### Auto-Cancel

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `auto_cancel_enabled` | boolean | `false` | Cancel orders that stay unpaid beyond the timeout |
| `auto_cancel_timeout` | number | `30` | Minutes to wait before cancelling |

### Debug

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `debug_enabled` | boolean | `false` | Write detailed API request/response logs to disk |

---

## Send Order Lines

**Admin path**: Settings → Frisbii Pay → Payment Processing → Send Order Lines

| Value | Behaviour |
|-------|-----------|
| `true` (default) | Builds an `order_lines` array from Medusa's cart/order tables and sends it to Reepay. The Reepay invoice shows each product, the shipping method, and any discount adjustments as individual line items. |
| `false` | Sends only the total `amount` (in minor units). The Reepay invoice shows a single total with no line-item breakdown. |

When enabled, line data is fetched from Medusa's database via `__pg_connection__`. If the query fails, the provider falls back to amount-only automatically so checkout is never blocked.

The setting applies to both `initiatePayment()` (session creation) and `capturePayment()` (settlement).

---

## Auto Capture

When `auto_capture = true`, the payment is automatically captured after an order is placed. Capture uses a deferred design to avoid deadlocks:

1. When `order.placed` fires, the subscriber sets `frisbii_session.auto_capture_pending = true` and returns immediately.
2. A scheduled job (`frisbii-auto-capture-retry`, cron `*/5 * * * *`) picks up all sessions with `auto_capture_pending = true` and calls `capturePaymentWorkflow` for each.
3. On success, `auto_capture_pending` is cleared. On failure, the session is re-queued with a 5-minute backoff, up to 3 total attempts.
4. After 3 failures, an `ERROR` entry is written to `frisbii-capture-YYYY-MM-DD.log` and the merchant must capture manually.

> `initiatePayment()` does **not** send `settle: true` to Reepay. All captures go through `capturePayment()` → Reepay settle API.

---

## Send Order Email

When `send_order_email = true` (default), the `order.placed` subscriber sends an order confirmation email through Medusa's Notification Module using the `order-placed` template. If the Notification Module is not configured, the email is silently skipped and a warning is written to the server log.

---

## Locale and Admin UI Language

The `locale` field controls two things:

1. **Frontend checkout language** — passed to the Reepay checkout session so the payment window appears in the chosen language.
2. **Admin UI language** — the Settings page and the Invoice widget switch to the saved locale without requiring a browser language change or page reload.

### Supported locales

| Value | Language | Admin UI | Checkout |
|-------|----------|----------|----------|
| `en_GB` | English | ✅ | ✅ |
| `da_DK` | Dansk (Danish) | ✅ | ✅ |
| `sv_SE` | Svenska (Swedish) | coming soon | coming soon |
| `nb_NO` | Norsk (Norwegian) | coming soon | coming soon |
| `de_DE` | Deutsch (German) | coming soon | coming soon |
| `fr_FR` | Français (French) | coming soon | coming soon |
| `es_ES` | Español (Spanish) | coming soon | coming soon |
| `nl_NL` | Nederlands (Dutch) | coming soon | coming soon |
| `pl_PL` | Polski (Polish) | coming soon | coming soon |

### How config-driven locale works

The `useAdminTranslation(overrideLocale?)` hook in `src/admin/locale/index.ts` accepts an optional locale string. When provided, it takes priority over `navigator.language`. Both the Settings page and the Invoice widget load the saved `locale` from `/admin/frisbii/config` on mount and pass it to the hook.

```tsx
const { t } = useAdminTranslation(config?.locale)  // "da_DK" → Danish UI
```

### Changing the Admin language

1. Go to **Admin → Settings → Frisbii Pay**
2. Under **Payment Display**, open the **Locale** dropdown
3. Select the desired language
4. Click **Save Configuration**

The page re-renders in the selected language immediately.

---

## Webhook Configuration

### Webhook URL

Register this URL in your Reepay Dashboard under **Account → Webhooks**:

```
https://your-backend.com/webhooks/frisbii
```

### Registering the webhook automatically

You can register the webhook URL directly from the Admin API without going to the Reepay Dashboard:

```bash
curl -X POST https://your-backend.com/admin/frisbii/webhook \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "webhook_url": "https://your-backend.com/webhooks/frisbii" }'
```

### Webhook signature verification

When `webhook_secret` is set, every incoming webhook is verified with HMAC-SHA256:

```
signature = HMAC-SHA256(webhook_secret, timestamp + event_id)
```

If the signature does not match, the webhook returns `401` and the event is not processed.

### Webhook events processed

| Reepay event | Maps to | Action |
|--------------|---------|--------|
| `invoice_authorized` | `authorized` | Creates or updates the Frisbii payment status record |
| `invoice_settled` | `settled` | Updates payment status; stores card info and transaction history |
| `invoice_refund` | `refunded` | Updates payment status |
| `invoice_cancelled` | `cancelled` | Updates payment status; cancels the linked Medusa order |

All other event types are acknowledged with `200 OK` and ignored.

---

## Auto-Cancel Unpaid Orders

**Admin path**: Settings → Frisbii Pay → Auto-Cancel Unpaid Orders

| Setting | Default | Description |
|---------|---------|-------------|
| Enable Auto-Cancel | `false` | Automatically cancel orders that remain unpaid after the timeout |
| Timeout (minutes) | `30` | How long to wait before cancelling |

When enabled, a scheduled job (`frisbii-auto-cancel-unpaid`, cron `*/5 * * * *`) runs every 5 minutes and cancels orders whose Frisbii session is older than the configured timeout. Each session gets up to 3 cancel attempts before being permanently skipped.

The job:
1. Checks the Reepay charge state before calling the cancel API. Settled charges are skipped.
2. Calls the Reepay `charge/{handle}/cancel` API if the charge is in `created` or `authorized` state.
3. Runs the Medusa `cancel-order` workflow.
4. Updates the `frisbii_payment_status` record to `cancelled`.

---

## Debug Mode

**Admin path**: Settings → Frisbii Pay → Debug Mode

| Setting | Default | Description |
|---------|---------|-------------|
| Enable Debug Logging | `false` | Write detailed API request/response logs to disk |

### Log files

| Source | File | Written when |
|--------|------|--------------|
| API requests & responses | `frisbii-api-YYYY-MM-DD.log` | Debug mode enabled only |
| Payment session creation | `frisbii-checkout-YYYY-MM-DD.log` | Always |
| Capture / refund / auto-capture | `frisbii-capture-YYYY-MM-DD.log` | Always |
| Webhook events | `frisbii-webhook-YYYY-MM-DD.log` | Always |
| Order status changes | `frisbii-order-status-YYYY-MM-DD.log` | Always |
| Auto-cancel events | `frisbii-cancel-YYYY-MM-DD.log` | Always |

### Log file location

Default: `{medusa_project_root}/var/log/frisbii/`  
Override: set the `FRISBII_LOG_DIR` environment variable.

### Security

Sensitive fields are automatically redacted before writing: `api_key`, `api_key_test`, `api_key_live`, `webhook_secret`, `card_number`, `cvv`, `cvc`, `authorization`.

Log files are never served directly; they are read server-side and returned through the authenticated Admin API only.

### Viewing logs in the Admin UI

1. Enable Debug Mode in **Settings → Frisbii Pay → Debug Mode**
2. Navigate to **Settings → Frisbii Pay Log** in the sidebar
3. The dashboard lists all log files with source, date, and file size
4. Click **View** on any row to open the paginated line viewer

> Changes to `debug_enabled` take effect within 30 seconds (provider config cache TTL).

---

## Admin API Reference

All admin routes require `Authorization: Bearer <admin_token>`.

### GET /admin/frisbii/config

Returns the current configuration as a flat object.

```bash
curl -X GET https://your-backend.com/admin/frisbii/config \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"
```

Response:
```json
{
  "config": {
    "api_key_test": "priv_test_xxx",
    "api_key_live": "",
    "api_mode": "test",
    "enabled": true,
    "title": "Frisbii Pay",
    "display_type": "overlay",
    "send_order_lines": true,
    "auto_capture": false,
    "send_order_email": true,
    "locale": "en_GB",
    "webhook_secret": null,
    "auto_cancel_enabled": false,
    "auto_cancel_timeout": 30,
    "debug_enabled": false
  }
}
```

### POST /admin/frisbii/config

Updates one or more config fields. All fields are optional. Uses snake_case keys.

```bash
curl -X POST https://your-backend.com/admin/frisbii/config \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "api_key_test": "priv_test_xxxxxxxxxxxxxxxx",
    "api_key_live": "priv_xxxxxxxxxxxxxxxx",
    "api_mode": "test",
    "enabled": true,
    "send_order_lines": true,
    "auto_capture": false,
    "locale": "da_DK",
    "webhook_secret": "your_webhook_secret",
    "debug_enabled": false
  }'
```

Returns the full updated config object.

### POST /admin/frisbii/verify-connection

Tests whether the configured API key (or a supplied key) can reach the Reepay API. If `api_key` is omitted in the body, the currently saved key for the active mode is used.

```bash
curl -X POST https://your-backend.com/admin/frisbii/verify-connection \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "api_key": "priv_test_xxxxxxxxxxxxxxxx" }'
```

Response:
```json
{ "success": true, "message": "Connection successful" }
```

### POST /admin/frisbii/webhook

Registers a webhook URL with Reepay automatically (no need to use the Reepay Dashboard).

```bash
curl -X POST https://your-backend.com/admin/frisbii/webhook \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "webhook_url": "https://your-backend.com/webhooks/frisbii" }'
```

Response:
```json
{ "success": true, "message": "Webhook URL registered", "urls": ["https://your-backend.com/webhooks/frisbii"] }
```

### GET /admin/frisbii/payment-status/:orderId

Returns live payment status for an order, fetched directly from Reepay's invoice API. Falls back to the stored `frisbii_payment_status` record if the live fetch fails.

```bash
curl -X GET https://your-backend.com/admin/frisbii/payment-status/order_01XXXXX \
  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"
```

Response:
```json
{
  "payment_status": {
    "order_id": "order_01XXXXX",
    "charge_handle": "cart_01XXXXX",
    "status": "settled",
    "currency": "DKK",
    "authorized_amount": 10000,
    "settled_amount": 10000,
    "refunded_amount": 0,
    "card_type": "visa",
    "masked_card": "411111XXXXXX1111",
    "payment_method_type": "card",
    "surcharge_fee": null,
    "transactions": []
  }
}
```

### GET /admin/frisbii/logs

Lists all Frisbii log files with source, date, and size.

### GET /admin/frisbii/logs/:filename

Returns paginated content of a specific log file.

---

## Store API Reference

These routes are called by the storefront without admin authentication.

### GET /store/frisbii/config

Returns the public plugin configuration needed by the storefront checkout. Returns `null` if the plugin is disabled.

```json
{
  "config": {
    "enabled": true,
    "title": "Frisbii Pay",
    "display_type": "overlay",
    "locale": "en_GB"
  }
}
```

### GET /store/frisbii/order-by-cart

Returns the Medusa order linked to a given cart ID.

### GET /store/frisbii/verify-accept

Verifies the HMAC signature on a checkout return URL to confirm the session is valid.

### GET /store/frisbii/saved-cards

Returns saved payment cards for the current customer. Currently returns an empty array (save-card feature not yet implemented).

---

## Currency Handling

The provider converts Medusa's amounts (which are always in minor units) correctly for zero-decimal currencies:

```typescript
// Zero-decimal currencies: amount is already in major units
// BIF, CLP, DJF, GNF, JPY, KMF, KRW, MGA, PYG, RWF, UGX, VND, VUV, XAF, XOF, XPF

// Examples:
// 100.00 DKK  → 10000 øre   (divide by 100)
// ¥10,000 JPY → 10000 yen   (no conversion)
```

---

## Database Configuration

The plugin uses Medusa's default database connection. No additional database setup is required.

```javascript
const projectConfig = {
  database_url: process.env.DATABASE_URL || "postgres://user:password@localhost/medusa",
  redis_url: process.env.REDIS_URL || "redis://localhost:6379",
};
```

---

## Example .env Files

### Development

```bash
# Database
DATABASE_URL=postgres://user:password@localhost:5432/medusa

# Redis
REDIS_URL=redis://localhost:6379

# Frisbii/Reepay (fallback — override these in Admin UI after first boot)
FRISBII_API_KEY_TEST=priv_test_xxxxxxxxxxxxxxxx
FRISBII_API_KEY_LIVE=priv_xxxxxxxxxxxxxxxx
FRISBII_API_MODE=test

# (Optional) Custom log directory
# FRISBII_LOG_DIR=/var/log/frisbii

# Admin
NODE_ENV=development
```

### Production

```bash
# Database
DATABASE_URL=postgres://prod_user:password@prod-db.example.com/medusa

# Redis
REDIS_URL=redis://prod-redis.example.com:6379

# Frisbii/Reepay
FRISBII_API_KEY_TEST=priv_test_xxxxxxxxxxxxxxxx
FRISBII_API_KEY_LIVE=priv_xxxxxxxxxxxxxxxx
FRISBII_API_MODE=live

# Admin
NODE_ENV=production
```

---

## Security Best Practices

1. Never commit `.env` to git — use `.env.example` with placeholder values.
2. Use different API keys for test and production environments.
3. Set `webhook_secret` and verify all incoming webhook signatures.
4. Use HTTPS for the webhook endpoint — Reepay sends signatures over HTTPS only.
5. Keep `debug_enabled = false` in production to avoid logging request/response bodies.

For questions about configuration, see [Troubleshooting Guide](./TROUBLESHOOTING.md).
