# @rdsofthouse/medusa-plugin-frisbii-pay

Frisbii/Reepay payment provider for Medusa v2.

## 🚀 Features

- ✅ Payment session creation
- ✅ Authorization & capture
- ✅ Refunds
- ✅ Webhook handling
- ✅ Auto-cancel expired payments
- ✅ Admin configuration UI
- 🔜 Saved payment methods (coming soon)
- ✅ Order payment status widget
- ✅ Multi-language Admin UI (locale follows saved config, not browser language)
- ✅ Danish (`da_DK`) and English (`en_GB`) translations — more coming soon
- ✅ **Send Order Lines** — forward itemised product + shipping lines to Reepay invoice (configurable per-store)
- ✅ **Debug Mode** — file-based API request/response logging with daily rotation, Admin log viewer UI, and automatic redaction of secrets
- ✅ **Send Order Email** — send order confirmation email to the customer after checkout via the `order-placed` notification template, with a per-store admin toggle and fail-open safety

## 📦 Installation

```bash
npm install @rdsofthouse/medusa-plugin-frisbii-pay
```

## ⚙️ Configuration

Add the plugin to your `medusa-config.ts`. Medusa v2 uses TypeScript with ES module syntax:

```typescript
// medusa-config.ts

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

## 🔐 Environment Variables

Create a `.env` file:

```bash
# Reepay API Keys
FRISBII_API_KEY_TEST=priv_test_xxxxxxxxxxxxxxxx
FRISBII_API_KEY_LIVE=priv_xxxxxxxxxxxxxxxx

# API Mode (test or live)
FRISBII_API_MODE=test

# (Optional) Custom directory for debug log files
# Default: {project_root}/var/log/frisbii
# FRISBII_LOG_DIR=/var/log/frisbii
```

## Run Database Migrations

The plugin includes database migrations for required tables. Run migrations with:

```bash
npx medusa db:migrate
```

This creates the following tables:
- `frisbii_config_entry` - Plugin configuration (key-value store)
- `frisbii_session` - Payment session tracking
- `frisbii_customer` - Customer-to-Reepay handle mapping
- `frisbii_payment_status` - Payment transaction history

## Build Your Backend and Admin UI

**Important**: The admin settings page is bundled into your backend's admin client during the build process.

```bash
npx medusa build
```

This compiles:
- Backend source code
- Admin UI (including the Frisbii settings page)

You should see:
```
Backend build completed successfully
Frontend build completed successfully
```

## Start Your Backend

```bash
npm run dev
```

## Add Frisbii Pay to a Region

After the backend is running, enable Frisbii Pay for the regions where you want it available at checkout:

1. Log in to the Medusa Admin
2. Go to **Settings → Regions**
3. Click the region you want to configure (e.g., **Europe**)
4. Click **Edit Region**
5. Scroll to **Payment Providers**
6. Open the dropdown and select **Frisbii Payment (FRISBII-PAYMENT)**
7. Click **Save**

![Add Frisbii Pay to a region: open Edit Region, select Frisbii Payment in the Payment Providers dropdown, and click Save](./docs/images/add-payment-provider.png)

Repeat for each region where Frisbii Pay should be available.

> **Not seeing Frisbii Payment in the dropdown?** Make sure the provider is registered in `medusa-config.ts` under `modules → payment → providers` and the backend has been built and restarted. See [Configuration](./docs/CONFIGURATION.md).

## 📖 Documentation

- **[Setup Guide](./docs/FFISBII_PAYMENT_SETUP_GUIDE.md)** - Complete setup walkthrough (Test → Production)
- **[Configuration Example](./docs/MEDUSA_CONFIG_EXAMPLE.md)** ⭐ - Complete config guide
- [Plugin Installation (Developer)](./docs/INSTALLATION.md) - `npm install`, medusa-config.ts, migrations
- [Configuration Reference](./docs/CONFIGURATION.md) - All options
- [API Documentation](./docs/API_REFERENCE.md) - Endpoints & types
- [Testing Guide](./docs/TESTING.md) - Manual API testing and integration test scaffolding
- [NPM Link Testing](./docs/NPM_LINK_TESTING.md) - Local development
- [Troubleshooting](./docs/TROUBLESHOOTING.md) - Common issues

## 🗒️ Admin Settings Reference

All settings are managed in **Admin → Settings → Frisbii Pay**. They are stored in the `frisbii_config_entry` database table and cached for 30 seconds.

| Setting | Section | Default | Description |
|---------|---------|---------|-------------|
| API Key (Test) | API & Connection | — | Reepay test private key (`priv_test_…`) |
| API Key (Live) | API & Connection | — | Reepay live private key (`priv_…`) |
| API Mode | API & Connection | `test` | `test` or `live` |
| Enabled | Payment Display | `true` | Show Frisbii Pay at checkout |
| Title | Payment Display | `Frisbii Payment` | Label shown on checkout payment selector |
| Display Type | Payment Display | `redirect` | `redirect` (active) / `embedded` / `overlay` (not yet active) |
| Locale | Payment Display | `en_GB` | Language for Admin UI and Reepay checkout window |
| **Send Order Lines** | **Payment Processing** | **`true`** | **When `true`, sends itemised product + shipping lines to Reepay. When `false`, sends total amount only.** |
| Send Phone Number | Payment Processing | `false` | Include customer phone in Reepay customer record. Not available in the current release. |
| Auto Capture | Payment Processing | `false` | Automatically settle the payment after an order is placed. Uses a deferred-capture approach: the `order.placed` subscriber flags the session for capture, and a background job (`*/5 * * * *`) calls `capturePaymentWorkflow` outside any active DB transaction. Retries up to 3 times with a 5-minute backoff. See [flows/auto-capture-flow.md](./flows/auto-capture-flow.md). |
| Save Card Enabled | Saved Cards | `false` | Allow customers to save cards for future purchases. Not available in the current release. |
| Auto-Cancel Enabled | Auto-Cancel | `false` | When `true`, a background job (`*/5 * * * *`) finds sessions linked to unpaid orders that are older than the timeout. For each: cancels the Reepay charge (if in `created`/`authorized` state), then cancels the Medusa order via `cancelOrderWorkflow`. Settled charges are never cancelled. See [flows/Frisbii-Pay/auto-cancel-order-flow.md](./flows/Frisbii-Pay/auto-cancel-order-flow.md). |
| Auto-Cancel Timeout | Auto-Cancel | `30` | Minutes before an unpaid order is eligible for auto-cancellation. Only visible when Auto-Cancel Enabled is on. |
| **Debug Mode** | **Debug Mode** | **`false`** | **When `true`, writes full API request/response to log files in `var/log/frisbii/`. View logs in Admin → Settings → Frisbii Pay Log.** |
| **Send Order Email** | **Payment Processing** | **`true`** | **When `true`, sends order confirmation email to the customer via the `order-placed` notification template after checkout. Requires a notification module in `medusa-config.ts`. Toggle in Admin → Settings → Frisbii Pay → Payment Processing. See [Setup Guide](./docs/FFISBII_PAYMENT_SETUP_GUIDE.md).** |

## 🌐 Admin UI Language

The Admin Settings page and Invoice widget display in the language configured in **Frisbii Settings → Locale**. No need to change your browser language.

| Locale setting | Admin UI language |
|----------------|-------------------|
| `en_GB` | English |
| `da_DK` | Dansk (Danish) |

More languages coming soon. See [Configuration Guide](./docs/CONFIGURATION.md#locale-and-admin-ui-language) for details.

## �🏗️ Architecture

See [Architecture Guide](./docs/ARCHITECTURE.md) for detailed information about:
- System components
- Data models
- Payment flow
- Workflows & events

## 🛠️ Development

```bash
# Install dependencies
npm install

# Build
npm run build

# Watch mode
npm run watch
```

## 🧪 Testing

See [NPM Link Testing Guide](./docs/NPM_LINK_TESTING.md) for full local development setup. Quick start:

```bash
# 1. Build the plugin
npm run build

# 2. Create global symlink (run once)
npm link

# 3. In your Medusa backend
npm link @rdsofthouse/medusa-plugin-frisbii-pay
npx medusa db:migrate
npm run dev
```

## 📝 License

MIT

## 🤝 Support

- GitHub Issues: https://github.com/RadarsofthouseDev/medusa-plugin-frisbii-pay/issues
- Documentation: https://github.com/RadarsofthouseDev/medusa-plugin-frisbii-pay#readme

## 🙏 Credits

Built with [Medusa](https://medusajs.com) - The Open Source Shopify Alternative
