# Example: medusa-config.ts Configuration

This file shows the correct way to configure the Frisbii Payment Plugin in Medusa v2.

## Complete Configuration Example

```typescript
// medusa-config.ts
import { loadEnv, defineConfig } from '@medusajs/framework/utils'

// Load environment variables
loadEnv(process.env.NODE_ENV || 'development', process.cwd())

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET || "supersecret",
      cookieSecret: process.env.COOKIE_SECRET || "supersecret",
    },
  },

  /**
   * STEP 1: Register Plugin
   *
   * This registers the plugin itself, which includes:
   * - Data module (frisbii-data) for storing config, sessions, customers, payment status
   * - API routes (admin, store, webhooks)
   * - Admin UI (settings page, order payment widget)
   * - Workflows and event subscribers
   * - Scheduled jobs (auto-capture retry, auto-cancel)
   */
  plugins: [
    // ... your other plugins

    {
      resolve: "@rdsofthouse/medusa-plugin-frisbii-pay",
      options: {
        // No options needed here - all configuration is managed via the admin UI
        // or via provider options below
      },
    },
  ],

  /**
   * STEP 2: Register Payment Provider
   *
   * This registers the payment provider that handles actual payment processing.
   * The provider is separate from the plugin to follow Medusa v2 architecture.
   */
  modules: [
    // ... your other modules

    // Add notification for send order email path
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
    // Add Frisbii payment module
    {
      resolve: "@medusajs/medusa/payment",
      options: {
        providers: [
          {
            // Path to payment provider
            resolve: "@rdsofthouse/medusa-plugin-frisbii-pay/providers/frisbii",

            // Provider ID used in cart/order
            id: "frisbii-payment",

            // Provider-specific options
            // These are env var fallbacks used when no DB config exists yet.
            // Once you save settings via the admin UI, DB values take precedence.
            options: {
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

## Environment Variables (.env)

```bash
#######################
# Database & Redis
#######################
DATABASE_URL=postgres://user:password@localhost:5432/medusa
REDIS_URL=redis://localhost:6379

#######################
# JWT & Cookies
#######################
JWT_SECRET=something
COOKIE_SECRET=something

#######################
# CORS
#######################
STORE_CORS=https://example.com
ADMIN_CORS=http://localhost:9000
AUTH_CORS=http://localhost:7001

#######################
# Frisbii/Reepay Credentials
#######################

# Reepay API Keys
FRISBII_API_KEY_TEST=priv_test_xxxxxxxxxxxxxxxx
FRISBII_API_KEY_LIVE=priv_xxxxxxxxxxxxxxxx

# API Mode (test or live)
FRISBII_API_MODE=test

#######################
# Optional
#######################
NODE_ENV=development

# Custom log directory (default: <project-root>/var/log/frisbii)
# FRISBII_LOG_DIR=/var/log/frisbii
```

## Why Separate Plugin and Provider?

In Medusa v2, plugins and payment providers serve different purposes:

| Aspect | Plugin | Payment Provider |
|--------|--------|------------------|
| **Purpose** | Register data models, API routes, admin UI, workflows | Handle payment processing |
| **Registration** | `plugins` (top-level in `defineConfig`) | `modules[payment].providers` |
| **Configuration** | Usually minimal or empty | API keys, secrets, settings |
| **Examples** | Data storage, admin UI, webhooks | Stripe, PayPal, Reepay processing |

### What Gets Registered Where?

**Plugin registration** includes:
- Data module: `frisbii-data` (database tables)
- API routes: `/admin/frisbii/*`, `/store/frisbii/*`, `/webhooks/frisbii`
- Admin UI: Frisbii settings page and order payment status widget
- Workflows: Payment session creation, status updates
- Subscribers: Event handlers (order.placed, payment.captured)
- Jobs: Auto-capture retry (every 5 min), auto-cancel expired sessions

**Provider registration** includes:
- Payment methods: `initiatePayment`, `authorizePayment`, `capturePayment`, `refundPayment`, `cancelPayment`
- API client: Communication with Reepay
- Session management: Create/retrieve Reepay sessions
- Configuration: API credentials (with 30-second DB cache)

## Comparison with Other Payment Plugins

### Wrong (Old Pattern)

```typescript
// DON'T do this - old/incorrect pattern
plugins: [
  {
    resolve: "@rdsofthouse/medusa-plugin-frisbii-pay",
    options: {
      apiKeyTest: "...",  // Don't put payment config here
      apiKeyLive: "...",
      apiMode: "test",
    },
  },
],
```

### Correct (Medusa v2 Pattern)

```typescript
// DO this - follows Medusa v2 best practices
plugins: [
  {
    resolve: "@rdsofthouse/medusa-plugin-frisbii-pay",
    options: {},  // Empty or minimal config
  },
],

modules: [
  {
    resolve: "@medusajs/medusa/payment",
    options: {
      providers: [
        {
          resolve: "@rdsofthouse/medusa-plugin-frisbii-pay/providers/frisbii",
          id: "frisbii-payment",
          options: {
            apiKeyTest: "...",  // Payment config goes here
            apiKeyLive: "...",
            apiMode: "test",
          },
        },
      ],
    },
  },
],
```

### Similar to Official Plugins

This pattern is identical to official Medusa payment plugins:

**Stripe:**
```typescript
plugins: [{ resolve: "@medusajs/stripe", options: {} }],
modules: [{
  resolve: "@medusajs/medusa/payment",
  options: {
    providers: [{
      resolve: "@medusajs/stripe/providers/stripe",
      id: "stripe",
      options: { apiKey: "..." }
    }]
  }
}],
```

**Frisbii (this plugin):**
```typescript
plugins: [{ resolve: "@rdsofthouse/medusa-plugin-frisbii-pay", options: {} }],
modules: [{
  resolve: "@medusajs/medusa/payment",
  options: {
    providers: [{
      resolve: "@rdsofthouse/medusa-plugin-frisbii-pay/providers/frisbii",
      id: "frisbii-payment",
      options: {
        apiKeyTest: process.env.FRISBII_API_KEY_TEST,
        apiKeyLive: process.env.FRISBII_API_KEY_LIVE,
        apiMode: process.env.FRISBII_API_MODE || "test"
      }
    }]
  }
}],
```

## Verification

After updating your configuration:

1. **Rebuild**: `npm run build`
2. **Start backend**: `npm run dev`
3. **Check logs**: Look for plugin routes being registered
4. **Test API**: `curl http://localhost:9000/admin/frisbii/config -H "Authorization: Bearer <token>"`

## Need Help?

- [Installation Guide](./INSTALLATION.md) - Full setup instructions
- [Configuration Guide](./CONFIGURATION.md) - All configuration options
- [Configuration Settings Reference](./CONFIGURATION.md#configuration-settings-reference) - Every admin setting explained
- [Troubleshooting](./TROUBLESHOOTING.md) - Common issues
- [NPM Link Testing](./NPM_LINK_TESTING.md) - Local development

---

**Questions?** Open an issue on [GitHub](https://github.com/RadarsofthouseDev/medusa-plugin-frisbii-pay/issues)

