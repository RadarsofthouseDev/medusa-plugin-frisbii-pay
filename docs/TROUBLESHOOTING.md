# Troubleshooting Guide

## Common Issues and Solutions

This guide helps you solve common problems with the Frisbii Payment Plugin.

---

## Installation & Setup Issues

### "Module not found: @rdsofthouse/medusa-plugin-frisbii-pay"

**Problem**: Plugin can't be found after installation

**Solutions**:
1. Verify installation completed:
   ```bash
   npm list @rdsofthouse/medusa-plugin-frisbii-pay
   ```

2. Check package.json includes the plugin:
   ```bash
   grep "medusa-plugin-frisbii-pay" package.json
   ```

3. Reinstall if needed:
   ```bash
   npm uninstall @rdsofthouse/medusa-plugin-frisbii-pay
   npm install @rdsofthouse/medusa-plugin-frisbii-pay
   npm run build
   npm run dev
   ```

4. Clear cache:
   ```bash
   npm cache clean --force
   rm -rf node_modules
   npm install
   ```

### Plugin not loading on start

**Problem**: Backend starts but plugin isn't initialized

**Check**:
1. Logs show plugin loading:
   ```bash
   npm run dev 2>&1 | grep -i frisbii
   ```

2. Plugin registered in `medusa-config.ts` with both the data module and the payment provider:
   ```typescript
   // modules array — data module
   {
     resolve: FrisbiiDataModule,
     key: FRISBII_DATA_MODULE,
   },
   // payment module — provider
   {
     resolve: "@medusajs/medusa/payment",
     options: {
       providers: [
         {
           resolve: FrisbiiPaymentProvider,
           id: "frisbii-payment",
           options: {
             apiKeyTest: process.env.FRISBII_API_KEY_TEST,
             apiKeyLive: process.env.FRISBII_API_KEY_LIVE,
             apiMode: process.env.FRISBII_API_MODE || "test",
           },
         },
       ],
     },
   }
   ```

3. Environment variables are set:
   ```bash
   FRISBII_API_KEY_TEST=priv_test_xxx
   FRISBII_API_KEY_LIVE=priv_xxx
   FRISBII_API_MODE=test
   ```

### Database migration fails

**Problem**: Tables not created in database

**Check**:
1. Database connection is working:
   ```bash
   # Check database_url in medusa-config.js
   # Try connecting with: psql $DATABASE_URL \d
   ```

2. Run migrations explicitly:
   ```bash
   npx medusa db:migrate
   ```

### Admin settings page not appearing

**Problem**: "Frisbii Pay" menu item missing from Settings sidebar

**Root Cause**: The admin UI is bundled into the host app during build, not served live from the plugin.

**Solutions**:
1. Verify `package.json` exports include `./admin`:
   ```json
   "exports": {
     "./admin": {
       "import": "./.medusa/server/src/admin/index.mjs",
       "require": "./.medusa/server/src/admin/index.js",
       "default": "./.medusa/server/src/admin/index.js"
     }
   }
   ```

2. Rebuild the backend's admin client:
   ```bash
   cd /path/to/backend
   npx medusa build  # NOT just npm run dev!
   ```

3. Verify admin bundle includes the plugin:
   ```bash
   # Check if entry.jsx references the plugin
   grep -i "frisbii" .medusa/client/entry.jsx
   
   # Should show:
   # import plugin1 from "@rdsofthouse/medusa-plugin-frisbii-pay/admin"
   ```

4. Clear browser cache and reload admin UI

**Common mistake**: Running `npm run dev` does NOT rebuild the admin client — you must run `npx medusa build` after any admin UI changes.

### "Package subpath '...' is not defined by exports"

**Problem**: Error starting backend or building admin

**Example errors**:
```
Package subpath './.medusa/server/src/modules/frisbii-data' is not defined by "exports"
```

**Cause**: `package.json` `exports` field is missing required entries

**Solution**: Update plugin's `package.json`:
```json
"exports": {
  "./package.json": "./package.json",
  "./admin": {
    "import": "./.medusa/server/src/admin/index.mjs",
    "require": "./.medusa/server/src/admin/index.js",
    "default": "./.medusa/server/src/admin/index.js"
  },
  "./providers/*": "./.medusa/server/src/providers/*/index.js",
  "./modules/*": "./.medusa/server/src/modules/*/index.js",
  "./.medusa/server/src/modules/*": "./.medusa/server/src/modules/*/index.js",
  "./workflows": "./.medusa/server/src/workflows/index.js",
  ".": "./.medusa/server/index.js"
}
```

### Build error: "default is not exported by ..."

**Problem**: Admin build fails with Rollup error

**Example**:
```
"default" is not exported by "../../plugin/.medusa/server/src/admin/index.js"
```

**Cause**: The `./admin` export points to wrong file or uses wrong format

**Solution**: 
1. Use the conditional export format (not a plain string):
   ```json
   "./admin": {
     "import": "./.medusa/server/src/admin/index.mjs",
     "require": "./.medusa/server/src/admin/index.js",
     "default": "./.medusa/server/src/admin/index.js"
   }
   ```

2. Rebuild plugin: `npm run build`
3. Rebuild backend: `npx medusa build`

---

## Locale & Translation Issues

### Admin UI shows English even after selecting Danish locale

**Problem**: After selecting "Dansk" in Frisbii Settings and saving, the labels still appear in English.

**Cause**: The Admin bundle served by the host app still contains the old build of the plugin.

**Solutions**:
1. Rebuild the plugin first:
   ```bash
   cd /path/to/medusa-plugin-frisbii-pay
   npm run build
   ```

2. Rebuild the host app's admin bundle:
   ```bash
   cd /path/to/medusa-store
   npx medusa build
   ```

3. Restart the backend dev server (ask your system admin to do this).

4. Hard-refresh the browser (Ctrl+Shift+R / Cmd+Shift+R) to clear the cached admin bundle.

**Note**: `npm run dev` / `npx medusa develop` do **not** rebuild the admin bundle. A full `npx medusa build` is required after any plugin admin UI change.

---

### Admin UI shows wrong language immediately after changing locale

**Problem**: Language switches instantly when the Locale dropdown is changed but before clicking Save — or conversely, language does not update until a page reload.

**How it works**: The language re-renders only after the config is **saved** and the page component re-fetches it. Selecting a locale in the dropdown updates the React local state, which is passed directly to `useAdminTranslation`. This means the language preview updates immediately when you change the dropdown, and stays set after Save. If the language appears to revert after a hard reload, check that Save was successful (look for a toast notification).

---

### Balance labels appear in ALL CAPS (e.g. "RESTERENDE SALDO")

**Problem**: Balance breakdown labels in the Invoice widget are displayed in uppercase regardless of locale.

**Cause**: This was a bug in earlier versions where JS `.toUpperCase()` was applied to the translation string before rendering. It was fixed in the Unreleased changes.

**Solution**: Rebuild the plugin and the host app:
```bash
# 1. In plugin directory
npm run build

# 2. In host app
npx medusa build
```

---

### Status text in Invoice widget shows in English (e.g. "Authorized") despite Danish locale

**Problem**: The inline status text below the coloured badge is displayed in English.

**Cause**: Fixed in the Unreleased changes. Earlier versions rendered the raw `effectiveState` string directly instead of resolving the `t.statusAuthorized` / `t.statusSettled` translation key.

**Solution**: Rebuild the plugin and host app (see commands above).

---

## Configuration Issues

### "Invalid API Key" error

**Problem**: Connection test fails with invalid credentials

**Solutions**:
1. Verify key format:
   - Test key starts with: `priv_test_`
   - Live key starts with: `priv_`
   - No extra spaces

2. Copy key again:
   - Don't use browser autocomplete
   - Copy directly from Reepay dashboard
   - Paste into environment variable

3. Check Test/Production match:
   ```bash
   # If api_key_test starts with priv_test_:
   # API Mode must be set to "test"

   # If api_key_live starts with priv_:
   # API Mode must be set to "live"
   ```

4. Verify in Reepay:
   - Log into [Reepay Dashboard](https://dashboard.reepay.com)
   - Go to **Settings → API Keys**
   - Ensure key is enabled (not revoked)
   - Try regenerating if old

### "Webhook Secret verification failed"

**Problem**: Webhooks rejected with signature error

**Solutions**:
1. Copy webhook secret again:
   - Go to Reepay: **Settings → Webhooks**
   - Click your webhook
   - Copy **Secure Key** exactly
   - No spaces or special characters

2. Verify webhook URL:
   - Should be: `https://your-backend.com/webhooks/frisbii`
   - Must be HTTPS (not HTTP)
   - Must be accessible from internet

3. Regenerate if unsure:
   - Delete webhook
   - Create new webhook
   - Copy new secret key
   - Update backend configuration

4. Restart backend after updating:
   ```bash
   npm run dev
   ```

### "Missing environment variables"

**Problem**: Backend complains about `FRISBII_API_KEY_TEST` etc.

**Solutions**:
1. Create `.env` file in backend root:
   ```bash
   FRISBII_API_KEY_TEST=priv_test_xxx
   FRISBII_API_KEY_LIVE=priv_xxx
   FRISBII_API_MODE=test
   ```

2. Verify file is not ignored:
   ```bash
   # Check .gitignore doesn't exclude .env
   cat .gitignore | grep -i env
   ```

3. Restart backend:
   ```bash
   npm run dev
   ```

4. Test variables loaded:
   ```bash
   echo $FRISBII_API_KEY_TEST
   ```

---

## Payment Flow Issues

### "Payment session could not be created"

**Problem**: Customer gets error when initiating payment

**Check**:
1. Credentials are correct:
   ```bash
   # Test in admin: POST /admin/frisbii/verify-connection
   curl -X POST https://example.com/admin/frisbii/verify-connection \
     -H "Authorization: Bearer YOUR_TOKEN" \
     -d '{"apiKey":"your_key", "apiSecret":"your_secret"}'
   ```

2. Cart has required data:
   - `amount` > 0
   - `currency` is valid ISO code (USD, EUR, etc.)
   - `customer` is defined

3. Reepay API is accessible:
   ```bash
   curl https://api.reepay.com/v1/session
   ```

4. Check logs:
   ```bash
   npm run dev 2>&1 | grep -i "error\|frisbii"
   ```

### "Payment authorized but order not updating"

**Problem**: Reepay confirms payment but order stays in "pending"

**Possible Causes**:
1. Webhook not configured:
   - Check Reepay: **Settings → Webhooks**
   - Ensure `invoice_authorized` event is enabled
   - Verify webhook URL is correct

2. Webhook secret mismatch:
   - Update secret in backend config
   - Restart backend
   - Test webhook again

3. Webhook not reaching backend:
   - Test accessibility: `curl https://your-backend.com/webhooks/frisbii`
   - Check firewall rules
   - Verify no IP restrictions

4. Manual status update (emergency only):
   ```sql
   UPDATE frisbii_payment_status
   SET status = 'settled'
   WHERE order_id = 'your_order_id';
   ```

### "Duplicate payment attempts"

**Problem**: Customer charged twice

**Causes**:
1. Customer clicked "Pay" twice
2. Browser refreshed during payment
3. Network timeout confusion

**Prevention**:
1. Disable button after click:
   ```javascript
   // Frontend: Add disabled attribute to submit button
   button.disabled = true;
   ```

2. Add timeout protection:
   ```bash
   FRISBII_SESSION_TIMEOUT=1800  # 30 minutes
   ```

3. Implement duplicate detection:
   - Check for existing frisbii_session before creating
   - Use idempotency keys

**Recovery**:
1. Check payment in Reepay dashboard
2. Issue refund for duplicate
3. Contact customer with explanation
4. Example refund:
   ```bash
   curl -X POST /admin/frisbii/refund \
     -d '{"transactionId": "txn_123", "amount": 10000}'
   ```

### "Payment succeeded but refund failed"

**Problem**: Refund creation fails

**Solutions**:
1. Check if refund is allowed:
   - Original payment must be "captured" (not just authorized)
   - Within 90 days of payment
   - Not already refunded

2. Try partial refund:
   ```bash
   POST /admin/frisbii/refund
   {
     "transactionId": "txn_123",
     "amount": 5000  # Partial instead of full
   }
   ```

3. Check Reepay status:
   - Log into Reepay dashboard
   - Search for transaction ID
   - Verify status allows refund

4. Contact Reepay support:
   - If refund blocked for account reasons
   - Provide transaction ID
   - Ask for refund status

---

## API Endpoint Issues

### "401 Unauthorized" on Admin endpoints

**Problem**: API returns unauthorized error

**Solutions**:
1. Ensure token is passed:
   ```bash
   curl -H "Authorization: Bearer YOUR_TOKEN" \
     https://example.com/admin/frisbii/config
   ```

2. Token is still valid:
   - Tokens expire
   - Log in again to get new token
   - Check token expiry

3. User has admin privilege:
   - Not all users are admins
   - Only admin can access `/admin/` endpoints
   - Contact admin user if needed

### "404 Not Found" on endpoints

**Problem**: Endpoint doesn't exist

**Check**:
1. Endpoint path is correct:
   - `/admin/frisbii/config` (not `/admin/config`)
   - `/store/frisbii/config` (not `/store/config`)
   - Check spelling exactly

2. Plugin is loaded:
   - Routes registered after plugin loads
   - Restart backend if added recently
   - Check logs for loading messages

3. Backend URL is correct:
   - Admin: `https://example.com`
   - Store: `https://example.com`
   - Production: Your actual domain

### "400 Bad Request" on POST endpoints

**Problem**: Request body validation fails

**Solutions**:
1. Check request format:
   ```bash
   # ✅ Correct
   curl -X POST https://example.com/admin/frisbii/config \
     -H "Content-Type: application/json" \
     -d '{"apiKey":"value"}'
   
   # ❌ Wrong (missing -d)
   curl -X POST https://example.com/admin/frisbii/config
   ```

2. Verify required fields for `POST /admin/frisbii/config`:
   - All fields are **optional** (partial update supported)
   - Valid field names (snake_case): `api_key_test`, `api_key_live`, `api_mode`, `enabled`, `title`, `display_type`, `send_order_lines`, `auto_capture`, `send_order_email`, `auto_cancel_enabled`, `auto_cancel_timeout`, `debug_enabled`, `locale`, `webhook_secret`
   - Sending unknown field names causes a 400 error

3. Check JSON syntax:
   ```bash
   # Validate with: python3 -m json.tool
   echo '{"key":"value"}' | python3 -m json.tool
   ```

### "503 Service Unavailable"

**Problem**: Reepay API is unreachable

**Check**:
1. Internet connection from the server:
   ```bash
   curl https://api.reepay.com/v1/account
   ```

2. Reepay status page:
   - Visit https://status.reepay.com
   - Check if service is down

3. Firewall/proxy issues:
   - Check if outbound HTTPS to `api.reepay.com` is blocked
   - Contact IT for enterprise networks

---

## Database Issues

### "Unique constraint violation"

**Problem**: Duplicate entry error in database

**Causes**:
1. Config entries duplicated (rare after bootstrap):
   ```sql
   -- Check config entries
   SELECT config_id, key, value
   FROM frisbii_config_entry
   WHERE config_id = 'default'
   ORDER BY key;
   ```

**Fix**: Re-run migrations to restore idempotent defaults:
   ```bash
   npx medusa db:migrate
   ```

### "Foreign key constraint fails"

**Problem**: Cannot insert/update due to missing reference

**Causes**:
1. Order doesn't exist:
   ```sql
   SELECT * FROM orders WHERE id = 'order_123';
   ```

2. Customer doesn't exist:
   ```sql
   SELECT * FROM customers WHERE id = 'cust_456';
   ```

**Fix**:
```sql
-- Create missing order first
INSERT INTO orders (id, customer_id, ...) VALUES ('order_123', 'cust_456', ...);

-- Then insert payment status
INSERT INTO frisbii_payment_status (order_id, ...) VALUES ('order_123', ...);
```

### "Table doesn't exist"

**Problem**: Migration not run or incomplete

**Solutions**:
1. Check if tables exist (PostgreSQL):
   ```sql
   SELECT table_name FROM information_schema.tables
   WHERE table_name LIKE 'frisbii_%'
   ORDER BY table_name;
   ```

2. Run migrations:
   ```bash
   npx medusa db:migrate
   ```

3. Find migration files in the installed package:
   ```bash
   ls node_modules/@rdsofthouse/medusa-plugin-frisbii-pay\
     .medusa/server/src/modules/frisbii-data/migrations/
   ```

---

## Performance Issues

### "API requests timing out"

**Problem**: Requests take too long or timeout

**Solutions**:
1. Check backend performance:
   ```bash
   # Monitor CPU/Memory
   top -p $(pgrep -f "node.*medusa")
   ```

2. Increase timeout:
   ```bash
   # In medusa-config.js
   export default {
     projectConfig: {
       httpServer: {
         requestTimeout: 30000,  // 30 seconds
       }
     }
   };
   ```

3. Optimize database queries:
   ```bash
   # Enable query logging
   DATABASE_DEBUG=true npm run dev
   ```

4. Scale up resources:
   - Increase server RAM
   - Upgrade CPU
   - Use database connection pooling

### "High memory usage"

**Problem**: Backend consumes excessive memory

**Check**:
1. Memory leak:
   ```bash
   # Take heap snapshot
   node --expose-gc --inspect medusa
   # Use Chrome DevTools to analyze
   ```

2. Large data processing:
   - Limit batch sizes
   - Implement pagination
   - Stream responses

3. Cache settings:
   ```bash
   # Reduce Redis memory
   npm run dev -- --redis-memory-limit=256m
   ```

---

## Webhook Issues

### "Webhooks not received"

**Problem**: Events from Reepay not reaching backend

**Debugging**:
1. Check webhook configuration:
   - Reepay: **Settings → Webhooks**
   - Verify URL: `https://your-backend/webhooks/frisbii`
   - Ensure HTTPS (required by Reepay)

2. Test accessibility:
   ```bash
   curl -X POST https://your-backend/webhooks/frisbii \
     -H "X-Signature: test" \
     -d '{}'
   ```

3. Check firewall:
   - Port 443 (HTTPS) open inbound
   - No IP restrictions blocking Reepay
   - Test with: `telnet your-backend 443`

4. Check logs (frisbii-webhook file):
   ```bash
   # If Debug Mode is enabled, check the log dashboard:
   # Admin → Settings → Frisbii Pay Log → frisbii-webhook-YYYY-MM-DD.log
   #
   # Or read the file directly from disk:
   cat var/log/frisbii/frisbii-webhook-$(date +%Y-%m-%d).log
   ```

5. Manual retry (in Reepay):
   - Go to webhook logs
   - Click failed event
   - Click "Retry"

### "Invalid webhook signature"

**Problem**: Webhook rejected as 403 Forbidden

**Check**:
1. Signature secret matches:
   - Reepay dashboard: **Settings → Webhooks**
   - Backend config: `FRISBII_WEBHOOK_SECRET`
   - Must be exact match (no spaces)

2. Webhook URL unchanged:
   - If changed, Reepay uses old URL
   - Update URL in Reepay
   - Test with new endpoint

3. Time skew:
   - Server clock must be accurate
   - Check: `date` (should match NTP)
   - Sync if off by more than 5 minutes

4. Relearn secret:
   ```bash
   # Delete and recreate webhook in Reepay
   # Copy new secret
   # Update backend: FRISBII_WEBHOOK_SECRET=new_secret
   # Restart backend
   ```

### "Webhook events missing"

**Problem**: Some events processed, others missing

**Causes**:
1. Partial event subscriptions:
   - Reepay: **Settings → Webhooks**
   - Click webhook
   - Verify these are enabled:
     - ☑ payment_authorized
     - ☑ payment_captured
     - ☑ payment_failed

2. Event filtering:
   - Check backend code for event filtering
   - Ensure all event types handled

**Fix**:
1. Re-enable all event types
2. Reepay retries missing events automatically
3. Check logs 48 hours after fix

---

## Security Issues

### "API key exposed in logs"

**Problem**: Sensitive data logged accidentally

**Prevention**:
1. Don't log credentials:
   ```typescript
   // ❌ Wrong
   console.log("API Key:", apiKey);
   
   // ✅ Correct
   console.log("API Key:", apiKey.substring(0, 8) + "...");
   ```

2. Use environment variables:
   ```bash
   # NOT in code: apiKey = "rp_live_xxx"
   # USE env: apiKey = process.env.FRISBII_API_KEY
   ```

3. Clean logs if exposed:
   ```bash
   # Clear log files
   rm logs/*.log
   
   # Regenerate API key in Reepay
   # Update backend config
   ```

### "Webhook signature validated incorrectly"

**Problem**: Invalid signatures accepted

**Fix**:
1. Verify signature validation code:
   ```typescript
   // Use HMAC-SHA256
   const signature = crypto
     .createHmac("sha256", secret)
     .update(body)
     .digest("hex");
   
   if (signature !== providedSignature) {
     throw new Error("Invalid signature");
   }
   ```

2. Update backend if needed
3. Test with invalid signature (should fail)

### "Data not encrypted in transit"

**Problem**: Sensitive data transmitted over HTTP

**Check**:
1. All URLs use HTTPS:
   ```bash
   # API URL
   FRISBII_API_URL=https://api.reepay.com
   
   # Webhook URL
   https://your-backend.com/webhooks/frisbii
   ```

2. Certificate is valid:
   ```bash
   # Check cert
   openssl s_client -connect your-backend.com:443
   ```

3. Enforce HTTPS:
   ```javascript
   // In medusa-config.js
   export const projectConfig = {
     httpServer: {
       secure: true,
       keyPath: "/path/to/key.pem",
       certPath: "/path/to/cert.pem",
     }
   };
   ```

---

## Frequently Asked Questions

### Q: How long do webhooks take to arrive?

**A**: Usually within 1-5 seconds. Reepay retries for 48 hours if backend unreachable.

### Q: Can I test payments without going live?

**A**: Yes, use sandbox mode with test API keys (`rp_test_`) and test cards.

### Q: What's the refund timeline?

**A**: Refund processed immediately, funds appear in customer account in 2-5 business days.

### Q: Can I use multiple payment methods?

**A**: Yes, add multiple payment providers in Medusa. Only one can be "default".

### Q: How do I monitor fraud?

**A**: Reepay includes fraud detection. Check dashboard for flagged transactions.

### Q: What if server is down during payment?

**A**: Reepay holds session for 30 minutes. Customer can retry. Webhook retries for 48 hours.

### Q: Can I see all transactions somewhere?

**A**: Yes, in Reepay dashboard and Medusa order details.

---

## Auto-Capture Issues

### "Auto-capture is enabled but orders are not captured automatically"

**Possible causes and checks**:

1. **Config not saved** — Go to **Admin → Settings → Frisbii Pay → Payment Processing** and confirm **Auto Capture** is toggled ON and that **Save Configuration** was clicked (look for the success toast).

2. **Job has not run yet** — The scheduled job runs every 5 minutes. Wait up to 5 minutes after the order is placed and then check the order status.

3. **Job not registered** — Verify `src/jobs/frisbii-auto-capture.ts` is compiled and the job name `frisbii-auto-capture-retry` appears in the server startup logs. After rebuilding the plugin (`npm run build`) you must also rebuild the backend (`npx medusa build`) and restart the server.

4. **Capture permanently failed (3 attempts)** — Check the capture log:
   ```bash
   grep 'permanently failed\|manual capture required' \
     var/log/frisbii/frisbii-capture-$(date +%Y-%m-%d).log
   ```
   If found, the merchant must capture manually from Medusa admin or the Billwerk+/Reepay dashboard.

5. **`payment_session_id` not stored on session** — The `order.placed` subscriber maps `payment_session_id` onto the `frisbii_session` row. If the session was created before a migration adding this column, it will be NULL and `performAutoCapture` will fail. Re-run the migration:
   ```bash
   npx medusa db:migrate
   ```

---

### "Auto-capture: order shows 'Payment due' instead of 'Paid'"

**Diagnosis steps**:

1. Check the capture log for today:
   ```bash
   cat var/log/frisbii/frisbii-capture-$(date +%Y-%m-%d).log
   ```
   Look for:
   - `"Auto-capture: queued via order.placed"` — subscriber fired and set the pending flag
   - `"capturePayment: settled charge"` — capture succeeded
   - `"Auto-capture: successfully captured payment"` — full success
   - `"attempt N failed"` / `"permanently failed"` — indicates failure

2. Check the `frisbii_session` row for the order:
   ```sql
   SELECT id, charge_handle, payment_session_id,
          auto_capture_pending, auto_capture_attempts, auto_capture_last_attempt_at
   FROM   frisbii_session
   WHERE  order_id = 'order_01XYZ...';
   ```
   - `pending=true, attempts < 3` → job hasn't run or is still retrying — wait
   - `pending=false, attempts = 0` → capture succeeded
   - `pending=false, attempts = 3` → permanently failed — manual capture required

---

### "Auto-capture fires but order is captured twice / payment error"

**Cause**: In earlier versions, `initiatePayment()` sent `settle: true` to Reepay which caused Reepay to auto-settle the charge. When the capture job then called `capturePayment()` → Reepay settle API again, Reepay rejected it (charge already settled).

**Fix**: The current version removes `settle: true` from `initiatePayment()`. If you are on an older build, rebuild the plugin:
```bash
# In plugin directory
npm run build

# In medusa-store directory
npx medusa build
```
Then restart the backend and place a new test order.

---

### "Auto-capture job logs show 'capture-payment-workflow not found'"

**Cause**: `MedusaWorkflow.getWorkflow("capture-payment-workflow")` returns `undefined` because the workflow is not registered in the container.

**Fix**:
1. Ensure the backend's `medusa-config.js` includes the Frisbii plugin in the `plugins` array (not just the provider in `modules`).
2. Rebuild both plugin and backend.
3. Confirm the workflow ID. In Medusa v2 the built-in capture workflow is registered as `"capture-payment-workflow"`.

---

### "Auto-capture: payment captured in Reepay but Medusa order still shows 'Payment due'"

**Cause**: `capturePaymentWorkflow` completed but Medusa's internal payment module did not update the order payment status. This can happen if the payment module event (`payment.captured`) did not emit.

**Diagnosis**:
```bash
grep 'capturePayment\|payment.captured' \
  var/log/frisbii/frisbii-capture-$(date +%Y-%m-%d).log
```

**Manual fix**:
1. In Medusa admin, open the order and click **Capture** (if the button is visible).
2. Alternatively, run the capture workflow manually via the Admin API.

---

### "Auto-capture log shows 'Auto-capture: queued' but job never picks it up"

**Possible causes**:
1. `config.auto_capture` flipped to `false` after the order was placed — the job checks config on every run.
2. `auto_capture_last_attempt_at` is set and less than 5 minutes ago — the 5-minute backoff filter is excluding it. Wait for the next job cycle.
3. `auto_capture_attempts` reached 3 — `markAutoCaptureFailed` set `pending=false`, so the filter `auto_capture_pending = true` no longer matches. Check DB (see SQL above).

---

## Using Debug Mode to Diagnose Problems

Debug Mode writes detailed API request/response logs to disk. It is the best first step when troubleshooting payment failures or integration issues.

### Enabling Debug Mode

1. Go to **Admin → Settings → Frisbii Pay**
2. Scroll to the **Debug Mode** section
3. Toggle on **Enable Debug Logging**
4. Click **Save Configuration**
5. Wait up to 30 seconds, then reproduce the issue

### Viewing logs in the Admin UI

1. Go to **Admin → Settings → Frisbii Pay Log**
2. Select the relevant log file (e.g. `frisbii-api-YYYY-MM-DD.log` for API errors, `frisbii-webhook-YYYY-MM-DD.log` for webhook problems)
3. Use **Previous** / **Next** to page through entries

### Viewing logs directly on disk

```bash
# Log directory (default)
ls var/log/frisbii/

# Tail today's API log
tail -f var/log/frisbii/frisbii-api-$(date +%Y-%m-%d).log

# Search for errors
grep '\[ERROR\]' var/log/frisbii/frisbii-api-$(date +%Y-%m-%d).log

# Search for webhook events
grep '\[INFO\]' var/log/frisbii/frisbii-webhook-$(date +%Y-%m-%d).log
```

If you set a custom `FRISBII_LOG_DIR`, replace `var/log/frisbii/` with that path.

### Log sources and what they tell you

| Log file | Helps diagnose |
|----------|---------------|
| `frisbii-api-*.log` | Failed Reepay API calls, wrong credentials, HTTP errors, response codes |
| `frisbii-webhook-*.log` | Missed webhooks, signature failures, unrecognised event types |
| `frisbii-checkout-*.log` | Payment session creation failures |
| `frisbii-capture-*.log` | Capture, refund, or cancel operation failures |
| `frisbii-order-status-*.log` | Order status update errors after payment events |

### Disabling Debug Mode after investigation

1. Go to **Admin → Settings → Frisbii Pay → Debug Mode**
2. Toggle off **Enable Debug Logging**
3. Click **Save Configuration**

> Log files already written to disk are not deleted automatically when Debug Mode is turned off. Clean them up manually if needed.

### Q: What currencies are supported?

**A**: All major currencies (USD, EUR, GBP, JPY, etc.). Check Reepay docs for complete list.

### Q: How do I handle chargebacks?

**A**: Reepay handles automatically. You can dispute in dashboard with evidence.

---

## Getting Help

### Resources

- **API Reference**: [API_REFERENCE.md](./API_REFERENCE.md)
- **Architecture**: [ARCHITECTURE.md](./ARCHITECTURE.md)
- **Testing**: [TESTING.md](./TESTING.md)
- **Reepay Docs**: https://help.reepay.com
- **Medusa Docs**: https://medusajs.com/documentation

### Support

**For Plugin Issues**:
- GitHub Issues: https://github.com/RadarsofthouseDev/medusa-plugin-frisbii-pay/issues
- Create issue with:
  - Error message
  - Steps to reproduce
  - Environment info (versions, OS)
  - Logs (if applicable)

**For Reepay Issues**:
- Email: support@reepay.com
- Chat: In Reepay dashboard
- Phone: See dashboard for number

**For Medusa Issues**:
- Documentation: https://medusajs.com/documentation
- Community: https://discord.gg/medusajs

---

## Still Having Issues?

1. **Search** this guide for similar issues
2. **Check logs** for error messages
3. **Test in sandbox** first
4. **Contact support** with all details
5. **Review documentation** for clarification

Good luck! 🚀
