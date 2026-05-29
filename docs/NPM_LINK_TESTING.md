# NPM Link Testing Guide

## Quick Start: Test Plugin Locally Before Publishing

This guide shows you how to test the Frisbii Payment Plugin in your local Medusa backend **before** publishing to npm.

> **Platform note:** Commands are shown for both **macOS / Linux** (bash) and **Windows** (PowerShell). Use the section that matches your OS. The `npm link` mechanism and all plugin logic are identical on both platforms — only shell syntax differs.

## 🚀 Quick Reference: Making Changes

After initial npm link setup, **every time you edit plugin code**:

**macOS / Linux:**
```bash
# In plugin directory
cd ~/path/to/medusa-plugin-frisbii-pay
npm run build           # ⚠️ REQUIRED after every code change

# In backend directory
cd ~/path/to/backend
npm run dev             # ⚠️ REQUIRED to reload (Ctrl+C first to stop)
```

**Windows (PowerShell):**
```powershell
# In plugin directory
cd C:\projects\medusa-plugin-frisbii-pay
npm run build           # ⚠️ REQUIRED after every code change

# In backend directory
cd C:\projects\medusa-backend
npm run dev             # ⚠️ REQUIRED to reload (Ctrl+C first to stop)
```

**Note**: You do NOT need to run `npm link` again. The symlink persists.

## Why Use npm link?

- ✅ Test changes instantly without publishing
- ✅ Debug with real backend environment
- ✅ Verify everything works before beta release
- ✅ No need to publish multiple test versions

## Prerequisites

- Plugin code ready (macOS: `~/path/to/medusa-plugin-frisbii-pay`, Windows: `C:\projects\medusa-plugin-frisbii-pay`)
- Backend ready in a sibling directory (or wherever your backend is)
- Both projects built successfully
- Node.js v20+ installed

## Step-by-Step Instructions

### Step 1: Build the Plugin

First, ensure your plugin builds successfully:

**macOS / Linux:**
```bash
cd ~/path/to/medusa-plugin-frisbii-pay
npm run build
# ✓ Plugin build completed successfully (3-4s)
```

**Windows (PowerShell):**
```powershell
# Navigate to plugin directory
cd C:\projects\medusa-plugin-frisbii-pay

# Build the plugin
npm run build

# Expected output:
# ✓ Plugin build completed successfully (3-4s)
```

**Verify build output exists:**

**macOS / Linux:**
```bash
ls .medusa/server/src/ | head -5
# Should show: index.js  index.d.ts  ...
```

**Windows (PowerShell):**
```powershell
Get-ChildItem .medusa\server -Recurse -File | Select-Object -First 5

# Should show compiled files:
# .medusa/server/src/index.js
# .medusa/server/src/index.d.ts
# etc.
```

### Step 2: Create npm Link

Link the plugin globally on your system:

**macOS / Linux:**
```bash
# Still in plugin directory
npm link
# npm notice created a link from
# /usr/local/lib/node_modules/@rdsofthouse/medusa-plugin-frisbii-pay
# to ~/path/to/medusa-plugin-frisbii-pay
```

**Windows (PowerShell):**
```powershell
# Still in plugin directory
npm link

# Expected output:
# npm notice created a link from C:\Users\YOUR_USER\AppData\Roaming\npm\node_modules\@rdsofthouse\medusa-plugin-frisbii-pay
# to C:\projects\medusa-plugin-frisbii-pay
```

**What this does:**
- Creates a global symlink to your plugin
- Now `@rdsofthouse/medusa-plugin-frisbii-pay` points to your local code
- Changes you make are immediately reflected after a rebuild

### Step 3: Link Plugin in Backend

Navigate to your Medusa backend and link the plugin:

**macOS / Linux:**
```bash
cd ~/path/to/backend
npm link @rdsofthouse/medusa-plugin-frisbii-pay
# /path/to/backend/node_modules/@rdsofthouse/medusa-plugin-frisbii-pay
# -> /usr/local/lib/node_modules/@rdsofthouse/medusa-plugin-frisbii-pay
# -> ~/path/to/medusa-plugin-frisbii-pay
```

**Windows (PowerShell):**
```powershell
# Navigate to your backend
cd C:\projects\medusa-backend

# Link the plugin
npm link @rdsofthouse/medusa-plugin-frisbii-pay

# Expected output:
# C:\Users\YOUR_USER\path\to\backend\node_modules\@rdsofthouse\medusa-plugin-frisbii-pay ->
# C:\Users\YOUR_USER\AppData\Roaming\npm\node_modules\@rdsofthouse\medusa-plugin-frisbii-pay ->
# C:\projects\medusa-plugin-frisbii-pay
```

**Verify the link:**

**macOS / Linux:**
```bash
ls -la node_modules/@rdsofthouse/medusa-plugin-frisbii-pay
# Should show symlink: ... -> /path/to/medusa-plugin-frisbii-pay
```

**Windows (PowerShell):**
```powershell
# Check if symlink exists
Get-Item node_modules\@rdsofthouse\medusa-plugin-frisbii-pay | Select-Object Target

# Should show: Target = C:\projects\medusa-plugin-frisbii-pay
```

### Step 4: Update Backend Configuration

Update your `medusa-config.ts` to use the plugin. Medusa v2 uses TypeScript with ES module syntax — no `plugins[]` array, and modules are declared with colon syntax:

```typescript
// In medusa-config.ts

import { loadEnv, defineConfig } from '@medusajs/framework/utils'
import FrisbiiDataModule, { FRISBII_DATA_MODULE } from "@rdsofthouse/medusa-plugin-frisbii-pay/modules/frisbii-data"
import FrisbiiPaymentProvider from "@rdsofthouse/medusa-plugin-frisbii-pay/providers/frisbii"
loadEnv(process.env.NODE_ENV || 'development', process.cwd())

export default defineConfig({
  modules: [
    // Frisbii data module (config KV store, sessions, payment status, customers)
    {
      resolve: FrisbiiDataModule,
      key: FRISBII_DATA_MODULE,
    },
    // Payment module with Frisbii provider
    {
      resolve: "@medusajs/medusa/payment",
      options: {
        providers: [
          {
            resolve: FrisbiiPaymentProvider,
            id: "frisbii-payment",
            options: {
              // Env var fallbacks — only used before DB config is saved via admin UI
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

**Create/Update `.env` file** (same on all platforms):

```bash
# backend/.env

# Database
DATABASE_URL=postgres://user:password@localhost:5432/medusa

# Frisbii/Reepay API Keys
FRISBII_API_KEY_TEST=priv_test_xxxxxxxxxxxxxxxx
FRISBII_API_KEY_LIVE=priv_xxxxxxxxxxxxxxxx
FRISBII_API_MODE=test

# Other vars
NODE_ENV=development
```

### Step 5: Remove Old Modules (If Updating)

If you previously had local modules for Frisbii payment, remove them:

**macOS / Linux:**
```bash
# From the backend src/ directory
cd src
rm -rf modules/frisbii-data modules/frisbii-payment
rm -rf api/admin/frisbii api/store/frisbii api/webhooks/frisbii
rm -rf workflows/frisbii
rm -f subscribers/frisbii-*.ts
rm -f jobs/frisbii-*.ts
cd ..
```

**Windows (PowerShell):**
```powershell
# In backend directory
cd src

# Remove old local modules (if they exist)
Remove-Item -Recurse -Force modules\frisbii-data -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force modules\frisbii-payment -ErrorAction SilentlyContinue

# Remove old API routes (if they exist)
Remove-Item -Recurse -Force api\admin\frisbii -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force api\store\frisbii -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force api\webhooks\frisbii -ErrorAction SilentlyContinue

# Remove old workflows (if they exist)
Remove-Item -Recurse -Force workflows\frisbii -ErrorAction SilentlyContinue

# Remove old subscribers (if they exist)
Remove-Item -Force subscribers\frisbii-*.ts -ErrorAction SilentlyContinue

# Remove old jobs (if they exist)
Remove-Item -Force jobs\frisbii-*.ts -ErrorAction SilentlyContinue
```

### Step 6: Rebuild Backend

**Important**: This step compiles both the backend code AND the admin UI (which includes the Frisbii settings page).

**macOS / Linux:**
```bash
cd ~/path/to/backend
rm -rf .medusa          # Clean old build artifacts
npx medusa build
# ✓ Backend build completed successfully
# ✓ Frontend build completed successfully
```

**Windows (PowerShell):**
```powershell
# In backend directory
cd C:\projects\medusa-backend

# Clean old build artifacts
Remove-Item -Recurse -Force .medusa -ErrorAction SilentlyContinue

# Full rebuild (backend + admin client)
npx medusa build

# Expected output:
# ✓ Backend build completed successfully
# ✓ Frontend build completed successfully
```

**Why full build is required**:
- The admin settings page (`src/admin/routes/settings/frisbii/page.tsx`) is bundled into the host app's admin client
- `npx medusa build` discovers the plugin's `./admin` export and includes it in the bundle
- Without this, the "Frisbii Pay" menu item will not appear in the admin sidebar

### Step 7: Run Database Migrations

The plugin includes database migrations for required tables:

**macOS / Linux and Windows (same command):**
```bash
npx medusa db:migrate

# Expected output:
# Running migrations...
# MODULE: frisbiiData
#   ● Migrating Migration20260319000000
#   ✔ Migrated Migration20260319000000
#   ● Migrating Migration20260330075346
#   ✔ Migrated Migration20260330075346
# Completed successfully
```

**Verify tables were created:**

```sql
-- Connect to your database (psql works the same on both platforms)
psql $DATABASE_URL

-- List Frisbii tables
SELECT table_name FROM information_schema.tables
WHERE table_name LIKE 'frisbii_%'
ORDER BY table_name;

-- Should show:
-- frisbii_config_entry
-- frisbii_customer
-- frisbii_payment_status
-- frisbii_session
```

### Step 8: Start Backend in Development Mode

**macOS / Linux and Windows (same command):**
```bash
npm run dev

# Expected output:
# info: Server is ready on port: 9000
# info: Admin URL → http://localhost:9000/app
```

**Verify plugin loaded**:
- No errors mentioning "frisbii" in logs
- Admin UI accessible at `http://localhost:9000/app`
- Settings → Frisbii Pay menu item appears in sidebar

### Step 9: Test the Plugin

#### Test 1: Verify Admin Endpoint

**macOS / Linux:**
```bash
# Get admin token
RESPONSE=$(curl -s -X POST http://localhost:9000/auth/user/emailpass \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@medusa-test.com","password":"supersecret"}')
TOKEN=$(echo $RESPONSE | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")

# Test Frisbii config endpoint
curl -s http://localhost:9000/admin/frisbii/config \
  -H "Authorization: Bearer $TOKEN"
# Expected: Returns configuration object
```

**Windows (PowerShell):**
```powershell
# Get admin token first
$response = Invoke-RestMethod -Uri "http://localhost:9000/auth/user/emailpass" `
  -Method POST `
  -ContentType "application/json" `
  -Body '{"email":"admin@medusa-test.com","password":"supersecret"}'

$token = $response.token

# Test Frisbii config endpoint
Invoke-RestMethod -Uri "http://localhost:9000/admin/frisbii/config" `
  -Method GET `
  -Headers @{"Authorization"="Bearer $token"}

# Expected: Returns configuration or empty config if not saved yet
```

#### Test 2: Configure Frisbii

**macOS / Linux:**
```bash
curl -s -X POST http://localhost:9000/admin/frisbii/config \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "api_key_test": "priv_test_xxx",
    "api_key_live": "priv_xxx",
    "api_mode": "test",
    "enabled": true
  }'
```

**Windows (PowerShell):**
```powershell
# Save configuration
Invoke-RestMethod -Uri "http://localhost:9000/admin/frisbii/config" `
  -Method POST `
  -Headers @{
    "Authorization"="Bearer $token"
    "Content-Type"="application/json"
  } `
  -Body (@{
    api_key_test = "priv_test_xxx"
    api_key_live = "priv_xxx"
    api_mode = "test"
    enabled = $true
  } | ConvertTo-Json)
```

Expected response (both platforms):
```json
{
  "config": {
    "api_key_test": "priv_test_xxx",
    "api_mode": "test",
    "enabled": true,
    "title": "Frisbii Pay",
    "display_type": "redirect",
    "locale": "en_GB"
  }
}
```

#### Test 3: Verify Connection

**macOS / Linux:**
```bash
# Optional: pass api_key to test a specific key, or omit body to use saved config
curl -s -X POST http://localhost:9000/admin/frisbii/verify-connection \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"api_key": "priv_test_xxx"}'
# Success: {"success": true, "message": "Connection successful"}
# Failure: {"success": false, "message": "Unauthorized"}
```

**Windows (PowerShell):**
```powershell
# Test Reepay connection
# Optional: pass api_key to test a specific key, or omit to use saved config
Invoke-RestMethod -Uri "http://localhost:9000/admin/frisbii/verify-connection" `
  -Method POST `
  -Headers @{
    "Authorization"="Bearer $token"
    "Content-Type"="application/json"
  } `
  -Body (@{ api_key = "priv_test_xxx" } | ConvertTo-Json)

# Expected success: { "success": true, "message": "Connection successful" }
# Expected failure: { "success": false, "message": "Unauthorized" }
```

#### Test 4: Store Endpoint (Public)

**macOS / Linux:**
```bash
curl -s http://localhost:9000/store/frisbii/config
# Enabled:  {"config":{"enabled":true,"title":"Frisbii Pay","display_type":"redirect","locale":"en_GB"}}
# Disabled: {"config":null}
```

**Windows (PowerShell):**
```powershell
# No auth required for public config
Invoke-RestMethod -Uri "http://localhost:9000/store/frisbii/config" -Method GET

# Expected when enabled:
# { "config": { "enabled": true, "title": "Frisbii Pay", "display_type": "redirect", "locale": "en_GB" } }
# Expected when disabled:
# { "config": null }
```

#### Test 5: Complete Payment Flow (Optional)

1. Create a test cart in your storefront
2. Add products
3. Select "Frisbii Payment" as payment method
4. Complete payment with test card: `4111 1111 1111 1111`
5. Verify order is marked as paid

## Making Changes & Testing

### Workflow for Development

**Important**: After npm link, you DON'T need to run `npm link` again. The symlink persists across edits.

**Every time you edit plugin code:**

#### For Backend Changes (API routes, providers, workflows, etc.)

**macOS / Linux:**
```bash
# 1. Edit plugin code in src/, then rebuild
cd ~/path/to/medusa-plugin-frisbii-pay
npm run build

# 2. Restart backend
cd ~/path/to/backend
# Press Ctrl+C to stop, then:
npm run dev
```

**Windows (PowerShell):**
```powershell
# 1. Edit plugin code
cd C:\projects\medusa-plugin-frisbii-pay
# Make your changes in src/

# 2. ⚠️ REQUIRED: Rebuild plugin
npm run build

# Expected output:
# ✓ Plugin build completed successfully (3-4s)

# 3. ⚠️ REQUIRED: Restart backend
cd C:\projects\medusa-backend
# Press Ctrl+C to stop backend
npm run dev
```

#### For Admin UI Changes (settings page, widgets)

When you modify files under `src/admin/`, you need an **additional step** because the admin UI is bundled into the host backend:

**macOS / Linux:**
```bash
# 1. Edit src/admin/... files, then rebuild plugin
cd ~/path/to/medusa-plugin-frisbii-pay
npm run build

# 2. Rebuild backend's admin client
cd ~/path/to/backend
npx medusa build   # NOT just npm run dev!

# 3. Restart backend
npm run dev
```

**Windows (PowerShell):**
```powershell
# 1. Edit admin code
cd C:\projects\medusa-plugin-frisbii-pay
# Edit src/admin/routes/settings/frisbii/page.tsx or widgets

# 2. ⚠️ REQUIRED: Rebuild plugin
npm run build

# 3. ⚠️ REQUIRED: Rebuild backend's admin client
cd C:\projects\medusa-backend
npx medusa build  # NOT just npm run dev!

# Expected output:
# ✓ Backend build completed successfully
# ✓ Frontend build completed successfully

# 4. ⚠️ REQUIRED: Restart backend
npm run dev
```

**Why rebuild?**
- npm link creates a **symlink** (folder pointer), so backend always sees your local plugin
- But backend uses **compiled files** in `.medusa/server/`, not source `src/` files
- Therefore: **Edit → Build → Restart** every time

**What if I forget to rebuild?**
- Backend won't see your changes (still using old compiled code)
- No error messages - just outdated behavior

**Hot Reload (Optional):**

For faster development, you can use `nodemon` to auto-restart backend when plugin rebuilds.

**macOS / Linux:**
```bash
# In backend directory
npm install -D nodemon

# Update package.json dev script:
# "dev": "nodemon --watch ../medusa-plugin-frisbii-pay/.medusa --exec 'medusa dev'"

# Workflow:
# 1. Terminal A: cd ~/path/to/medusa-plugin-frisbii-pay && npm run build
# 2. Terminal B: npm run dev (auto-restarts when .medusa/ changes)
```

**Windows (PowerShell):**
```powershell
# In backend directory
npm install -D nodemon

# Update package.json:
# "dev": "nodemon --watch ../medusa-plugin-frisbii-pay/.medusa --exec 'medusa dev'"

# Now:
# 1. Edit plugin code
# 2. Run: npm run build (in plugin directory)
# 3. Backend auto-restarts (no manual restart needed) ✅
```

**Trade-off:**
- ✅ Faster: No need to manually stop/start backend
- ❌ Still need to rebuild plugin manually (TypeScript → JavaScript)
- ⚠️ Backend restarts automatically when `.medusa/` changes detected

## Troubleshooting

### Issue: "Module not found" after npm link

**Solution:**

**macOS / Linux:**
```bash
cd ~/path/to/backend
npm unlink @rdsofthouse/medusa-plugin-frisbii-pay

cd ~/path/to/medusa-plugin-frisbii-pay
npm unlink
npm link

cd ~/path/to/backend
npm link @rdsofthouse/medusa-plugin-frisbii-pay
```

**Windows (PowerShell):**
```powershell
# Unlink and re-link
cd C:\projects\medusa-backend
npm unlink @rdsofthouse/medusa-plugin-frisbii-pay

cd C:\projects\medusa-plugin-frisbii-pay
npm unlink
npm link

cd C:\projects\medusa-backend
npm link @rdsofthouse/medusa-plugin-frisbii-pay
```

### Issue: Changes not reflected

**Problem**: Modified plugin code but backend still shows old behavior

**Cause**: Forgot to rebuild plugin after editing

**Solution:**

**macOS / Linux:**
```bash
# 1. Rebuild plugin
cd ~/path/to/medusa-plugin-frisbii-pay
npm run build

# 2. If still not working, clear backend build and restart
cd ~/path/to/backend
rm -rf .medusa
npm run build
npm run dev
```

**Windows (PowerShell):**
```powershell
# 1. Rebuild plugin
cd C:\projects\medusa-plugin-frisbii-pay
npm run build

# 2. Clear backend build (optional, if still not working)
cd C:\projects\medusa-backend
Remove-Item -Recurse -Force .medusa

# 3. Rebuild and restart
npm run build
npm run dev
```

**Remember**: 
- ✅ Edit code → **Always rebuild plugin** → Restart backend
- ❌ npm link does NOT auto-compile TypeScript to JavaScript

### Issue: Database tables not created

**Solution (all platforms):**
```bash
# Run migrations again
npx medusa db:migrate

# If still failing, check migration files exist:
```

**macOS / Linux:**
```bash
ls node_modules/@rdsofthouse/medusa-plugin-frisbii-pay/.medusa/server/src/modules/frisbii-data/migrations/
```

**Windows (PowerShell):**
```powershell
Get-ChildItem node_modules\@rdsofthouse\medusa-plugin-frisbii-pay\.medusa\server\src\modules\frisbii-data\migrations
```

### Issue: Plugin loads but routes not working

**Check:**
1. Both `FrisbiiDataModule` and `FrisbiiPaymentProvider` registered in `medusa-config.ts`
2. Backend restarted after adding plugin
3. No route conflicts with other plugins
4. Check logs for errors:

   **macOS / Linux:**
   ```bash
   npm run dev 2>&1 | grep -i 'frisbii\|error'
   ```

   **Windows (PowerShell):**
   ```powershell
   npm run dev 2>&1 | Select-String "frisbii|error"
   ```

### Issue: Symlink not working on Windows

**Solution:**
Run PowerShell as Administrator:
```powershell
# Right-click PowerShell → "Run as Administrator"

# Then retry npm link
cd plugin-directory
npm link

cd backend-directory
npm link @rdsofthouse/medusa-plugin-frisbii-pay
```

> **macOS / Linux:** Symlink issues are rare. If you get a permissions error on `npm link`, prefix with `sudo npm link` (once), or configure npm to use a user-writable global prefix:
> ```bash
> mkdir -p ~/.npm-global
> npm config set prefix ~/.npm-global
> export PATH=~/.npm-global/bin:$PATH  # add to ~/.zshrc or ~/.bashrc
> ```

## Switching Between Local and npm Package Versions

You can freely switch between the local (npm link) version and a published npm package version at any time.

### Check Which Version Is Currently Active

**Windows (PowerShell):**
```powershell
# SymbolicLink = local (npm link)  |  empty = npm package
Get-Item node_modules\@rdsofthouse\medusa-plugin-frisbii-pay | Select-Object LinkType, Target
```

**macOS / Linux:**
```bash
ls -la node_modules/@rdsofthouse/medusa-plugin-frisbii-pay
# Arrow (→) in output = local symlink  |  Regular folder = npm package
```

### Switch: Local → npm Package

**macOS / Linux:**
```bash
cd ~/path/to/backend
npm unlink @rdsofthouse/medusa-plugin-frisbii-pay
npm install @rdsofthouse/medusa-plugin-frisbii-pay@0.1.0-beta.1
```

**Windows (PowerShell):**
```powershell
cd C:\projects\medusa-backend
npm unlink @rdsofthouse/medusa-plugin-frisbii-pay
npm install @rdsofthouse/medusa-plugin-frisbii-pay@0.1.0-beta.1
```

### Switch: npm Package → Local

**macOS / Linux:**
```bash
cd ~/path/to/backend
npm uninstall @rdsofthouse/medusa-plugin-frisbii-pay
npm link @rdsofthouse/medusa-plugin-frisbii-pay
```

**Windows (PowerShell):**
```powershell
cd C:\projects\medusa-backend
npm uninstall @rdsofthouse/medusa-plugin-frisbii-pay
npm link @rdsofthouse/medusa-plugin-frisbii-pay
```

> **After every switch:** Run `npx medusa build` then `npm run dev` in the backend — the admin UI bundle must be rebuilt to reflect the new version.

---

## Unlinking After Testing

When you're ready to publish and use the real npm package:

**macOS / Linux:**
```bash
cd ~/path/to/backend
npm unlink @rdsofthouse/medusa-plugin-frisbii-pay

# Install from npm (after publishing)
npm install @rdsofthouse/medusa-plugin-frisbii-pay@0.1.0-beta.1
```

**Windows (PowerShell):**
```powershell
# In backend directory
cd C:\projects\medusa-backend

# Unlink the local plugin
npm unlink @rdsofthouse/medusa-plugin-frisbii-pay

# Install from npm (after publishing)
npm install @rdsofthouse/medusa-plugin-frisbii-pay@0.1.0-beta.1

# Or if not published yet, keep using link
```

## Summary Checklist

Before moving to production:

- [ ] Plugin builds without errors: `npm run build`
- [ ] npm link created in plugin directory
- [ ] Plugin linked in backend
- [ ] Backend medusa-config.ts updated (both modules: FrisbiiDataModule + FrisbiiPaymentProvider)
- [ ] Environment variables set in .env
- [ ] Old local modules removed
- [ ] Backend rebuilt: `npm run build`
- [ ] Migrations run: `npx medusa db:migrate`
- [ ] Backend starts: `npm run dev`
- [ ] Plugin loads (check logs)
- [ ] Admin endpoints work (config, verify-connection)
- [ ] Store endpoints work (config)
- [ ] Test payment completes successfully
- [ ] Database tables populated correctly
- [ ] No errors in logs

## Command Reference

### One-Time Setup (Run Once)

| Step | Command | Directory | Purpose |
|------|---------|-----------|---------|
| Build plugin | `npm run build` | Plugin | Compile TypeScript |
| Create link | `npm link` | Plugin | Create global symlink |
| Link in backend | `npm link @rdsofthouse/medusa-plugin-frisbii-pay` | Backend | Use local plugin |
| Run migrations | `npx medusa db:migrate` | Backend | Create database tables |

### Daily Development (Every Code Change)

| Step | Command | Directory | Required? | Purpose |
|------|---------|-----------|-----------|---------|
| Edit code | - | Plugin | - | Make changes in `src/` |
| **Build plugin** | **`npm run build`** | **Plugin** | **✅ YES** | **Compile TypeScript** |
| **Restart backend** | **`npm run dev`** | **Backend** | **✅ YES** | **Load new code** |
| Test | API calls | - | - | Verify changes work |

### Cleanup (When Done Testing)

| Step | Command | Directory | Purpose |
|------|---------|-----------|---------|
| Unlink backend | `npm unlink @rdsofthouse/medusa-plugin-frisbii-pay` | Backend | Remove symlink |
| Install from npm | `npm install @rdsofthouse/medusa-plugin-frisbii-pay@version` | Backend | Use published package |

## Next Steps

After local testing succeeds:

1. **Publish Beta**: `npm publish --tag beta --access public`
2. **Test Beta in Backend**: `npm install @rdsofthouse/medusa-plugin-frisbii-pay@beta`
3. **Gather Feedback**: Test with real scenarios
4. **Publish Stable**: `npm publish --access public`

## Additional Resources

- [Testing Guide](./TESTING.md) - Complete testing documentation
- [Installation Guide](./INSTALLATION.md) - Production installation
- [Troubleshooting](./TROUBLESHOOTING.md) - Common issues
- [API Reference](./API_REFERENCE.md) - Endpoint documentation

---

**Good luck with local testing!** 🚀

If you encounter issues not covered here, check [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) or create an issue on GitHub.
