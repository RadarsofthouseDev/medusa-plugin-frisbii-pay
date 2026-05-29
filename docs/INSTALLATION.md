# Installation Guide

## Overview

The **@rdsofthouse/medusa-plugin-frisbii-pay** plugin integrates Reepay payment processing with your Medusa e-commerce backend. This guide walks you through installation and initial setup.

## Prerequisites

- Medusa backend v2.13.0 or higher
- Node.js v18 or higher
- npm or yarn package manager
- A Reepay account with API credentials
- An existing Medusa store configured and running

## Installation Steps

### 1. Install the Package

```bash
npm install @rdsofthouse/medusa-plugin-frisbii-pay
```

Or using yarn:

```bash
yarn add @rdsofthouse/medusa-plugin-frisbii-pay
```

### 2. Register the Plugin in Your Medusa Config

Add the plugin and payment provider to your `medusa-config.ts`:

```typescript
import { loadEnv, defineConfig } from '@medusajs/framework/utils'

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

  // 1. Register plugin (data module, API routes, admin UI, workflows, jobs)
  plugins: [
    {
      resolve: "@rdsofthouse/medusa-plugin-frisbii-pay",
      options: {},
    },
  ],

  // 2. Register payment provider in modules
  modules: [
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

### 3. Set Environment Variables

Create or update your `.env` file with the following variables:

```bash
# Database & HTTP
DATABASE_URL=postgres://user:password@localhost:5432/medusa
STORE_CORS=http://localhost:8000
ADMIN_CORS=http://localhost:9000
AUTH_CORS=http://localhost:7001
JWT_SECRET=supersecret
COOKIE_SECRET=supersecret

# Reepay API Keys
FRISBII_API_KEY_TEST=priv_test_xxxxxxxxxxxxxxxx
FRISBII_API_KEY_LIVE=priv_xxxxxxxxxxxxxxxx

# API Mode (test or live)
FRISBII_API_MODE=test

# Optional: custom log directory (default: <project-root>/var/log/frisbii)
# FRISBII_LOG_DIR=/var/log/frisbii
```

### 4. Run Database Migrations

The plugin includes database migrations for required tables. Run migrations with:

```bash
npx medusa db:migrate
```

This creates the following tables:
- `frisbii_config_entry` - Plugin configuration (key-value store)
- `frisbii_session` - Payment session tracking
- `frisbii_customer` - Customer-to-Reepay handle mapping
- `frisbii_payment_status` - Payment transaction history

### 5. Build Your Backend and Admin UI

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

### 6. Start Your Backend

```bash
npm run dev
```

The backend will start and load the Frisbii payment plugin. You can verify it loaded by checking logs:

```
info: Server is ready on port: 9000
info: Admin URL → http://localhost:9000/app
```

### 7. Access Admin Settings

1. Open your browser to `http://localhost:9000/app`
2. Log in to the Medusa admin
3. Go to **Settings** (sidebar)
4. Click **Frisbii Pay**
5. Configure your Reepay API credentials

The settings page allows you to:
- Enter test/live API keys
- Set API mode (test/live)
- Configure webhook secret
- Test API connection
- Enable/disable the payment provider
- Set display type (embedded, overlay, redirect)
- Toggle auto-capture and auto-cancel behaviour
- Configure locale (English or Danish)

## Verification

To verify the plugin is installed and working:

1. **Check API endpoints** - The following endpoints should now be available:
   - Admin: `GET /admin/frisbii/config`
   - Admin: `POST /admin/frisbii/config`
   - Admin: `POST /admin/frisbii/verify-connection`
   - Store: `GET /store/frisbii/config`
   - Webhook: `POST /webhooks/frisbii`

2. **Test the API** using cURL or Postman:
   ```bash
   curl -X GET http://localhost:9000/admin/frisbii/config \
     -H "Authorization: Bearer YOUR_ADMIN_TOKEN"
   ```

   To update configuration:
   ```bash
   curl -X POST http://localhost:9000/admin/frisbii/config \
     -H "Authorization: Bearer YOUR_ADMIN_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{
       "api_key_test": "priv_test_xxxxxxxxxxxxxxxx",
       "api_mode": "test",
       "enabled": true
     }'
   ```

3. **Check database** - Verify tables were created:
   ```sql
   SELECT table_name FROM information_schema.tables 
   WHERE table_name LIKE 'frisbii_%';
   ```

## Troubleshooting Installation

### Plugin not loading
- Verify plugin name is exactly `@rdsofthouse/medusa-plugin-frisbii-pay`
- Check that `npm install` completed successfully
- Ensure `medusa-config.ts` has correct plugin registration (`plugins:` not `plugins =`)
- Check backend logs for errors

### Database migration errors
- Ensure database connection is properly configured
- Verify you have permission to create tables
- Check that no conflicting tables exist
- Try running migrations with: `npx medusa migrations run --verbose`

### Module not found errors
- Clear node_modules: `rm -rf node_modules && npm install`
- Rebuild: `npm run build`
- Check TypeScript compilation: `npx tsc --noEmit`

### API endpoints not available
- Verify backend is running: `curl http://localhost:9000/health`
- Check that plugin loaded: Look at startup logs
- Verify routes registered: See logs for API route messages

For more help, see [Troubleshooting Guide](./TROUBLESHOOTING.md).

## Next Steps

1. **Configure Payment Settings** - See [Configuration Guide](./CONFIGURATION.md)
2. **Integrate with Frontend** - Add payment forms to your storefront
3. **Set Up Webhooks** - Configure Reepay webhooks to send events to `POST /webhooks/frisbii`
4. **Test Payment Flow** - Follow [Testing Guide](./TESTING.md)

## Support

For issues or questions:
- Check [Troubleshooting Guide](./TROUBLESHOOTING.md)
- Review [Architecture Guide](./ARCHITECTURE.md) for how things work
- Submit issues on GitHub: [plugin repository](https://github.com/RadarsofthouseDev/medusa-plugin-frisbii-pay)

