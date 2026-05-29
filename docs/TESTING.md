# Testing Guide

## Overview

This guide covers testing the Frisbii Payment Plugin locally and in various environments. Testing ensures the plugin integrates correctly with Medusa and processes payments as expected.

## Prerequisites

- Medusa backend running locally
- Plugin installed in your backend
- Reepay sandbox account for testing
- Postman or cURL for API testing
- Node.js v20+

## Unit Testing

The plugin does not currently include a unit test suite. The `integration-tests/` directory at the project root is reserved for future integration tests.

For manual API testing during development, use the API testing and end-to-end sections below.

## Integration Testing

Test plugin integration with Medusa backend.

### Local Testing with npm link

```bash
# Step 1: Link the plugin locally
cd medusa-plugin-frisbii-pay
npm link

# Step 2: Link plugin in your backend
cd ../medusa-backend
npm link @rdsofthouse/medusa-plugin-frisbii-pay

# Step 3: Update backend medusa-config.js
# (plugin is now using local source)

# Step 4: Rebuild backend
npm run build

# Step 5: Start backend
npm run dev

# Test the integration
curl https://example.com/admin/frisbii/config
```

### API Testing with Postman

#### 1. Authentication

Get admin token:
```bash
POST https://example.com/admin/auth/user/emailpass
Content-Type: application/json

{
  "email": "admin@example.com",
  "password": "password"
}
```

Copy the `access_token` from response.

#### 2. Test Configuration Endpoint

```bash
POST https://example.com/admin/frisbii/config
Authorization: Bearer <access_token>
Content-Type: application/json

{
  "api_key_test": "priv_test_xxx",
  "api_key_live": "priv_xxx",
  "api_mode": "test",
  "enabled": true
}
```

Expected response (200 OK):
```json
{
  "config": {
    "api_key_test": "priv_test_xxx",
    "api_key_live": "priv_xxx",
    "api_mode": "test",
    "enabled": true,
    "title": "Frisbii Pay",
    "display_type": "redirect",
    "locale": "en_GB",
    "auto_capture": false,
    "send_order_lines": true
  }
}
```

#### 3. Test Connection Verification

```bash
POST https://example.com/admin/frisbii/verify-connection
Authorization: Bearer <access_token>
Content-Type: application/json

{"api_key": "priv_test_xxx"}
```

Expected response (200 OK):
```json
{"success": true, "message": "Connection successful"}
```

Failed response:
```json
{"success": false, "message": "Unauthorized"}
```

Omit the body to use whichever key is configured in the DB for the current `api_mode`.

#### 4. Test Store Config (Public)

```bash
GET https://example.com/store/frisbii/config
```

Expected response when enabled (200 OK):
```json
{
  "config": {
    "enabled": true,
    "title": "Frisbii Pay",
    "display_type": "redirect",
    "locale": "en_GB"
  }
}
```

Returns `{"config": null}` when the plugin is disabled.

## End-to-End Payment Testing

Complete payment flow testing.

### Test Scenario 1: Simple Payment

1. **Create Cart**
   ```bash
   POST /store/carts
   Content-Type: application/json
   
   {
     "region_id": "region_123",
     "items": [
       {
         "variant_id": "variant_456",
         "quantity": 1
       }
     ]
   }
   ```

2. **Add Shipping**
   ```bash
   POST /store/carts/{cart_id}/shipping-methods
   Content-Type: application/json
   
   {
     "option_id": "option_789"
   }
   ```

3. **Create Payment Session**
   ```bash
   POST /store/carts/{cart_id}/payment-sessions
   Content-Type: application/json
   
   {
     "provider_id": "frisbii-payment"
   }
   ```

4. **Redirect to Reepay**
   - Get redirect URL from response
   - Open URL in browser (Reepay checkout)
   - Complete payment in Reepay UI

5. **Complete Cart**
   ```bash
   POST /store/carts/{cart_id}/complete
   ```

6. **Verify Payment**
   ```bash
   GET /admin/frisbii/payment-status/{order_id}
   Authorization: Bearer <admin_token>
   ```

### Test Scenario 2: Failed Payment

1. Follow steps 1-3 from Scenario 1
2. In Reepay checkout, use test card: `4111 1111 1111 1111` (fails)
3. Payment should fail and return to checkout
4. Verify in database: `SELECT * FROM frisbii_payment_status WHERE order_id = ?`
5. Status should be "failed"

### Test Scenario 3: Webhook Processing

1. Set up webhook receiver:
   ```bash
   # Expose local server to internet (using ngrok)
   ngrok http 9000
   
   # Update Reepay webhook URL to:
   https://your-ngrok-url/webhooks/frisbii
   ```

2. Complete a payment (Scenario 1)
3. Reepay sends webhook to your local server
4. Check logs for webhook processing
5. Verify database status updated

## Database Testing

Verify data is correctly stored and retrieved.

```sql
-- Check configuration entries
SELECT key, value, value_type
FROM frisbii_config_entry
WHERE config_id = 'default';

-- Check payment sessions
SELECT id, session_handle, charge_handle,
       cart_id, order_id, auto_capture_pending
FROM frisbii_session
WHERE created_at > NOW() - INTERVAL '1 hour';

-- Check payment status
SELECT order_id, status, masked_card, card_type
FROM frisbii_payment_status
WHERE order_id = 'order_123';

-- Check customer mapping
SELECT customer_id, frisbii_handle
FROM frisbii_customer
WHERE customer_id = 'cust_456';

-- Sessions pending auto-capture
SELECT id, charge_handle, auto_capture_attempts
FROM frisbii_session
WHERE auto_capture_pending = true;
```

## Performance Testing

### Load Testing Gateway

Test API performance under load:

```bash
# Using Apache Bench
ab -n 1000 -c 10 https://example.com/admin/frisbii/config

# Using wrk
wrk -t4 -c100 -d30s https://example.com/admin/frisbii/config
```

### Expected Performance

| Endpoint | Request/s | Response Time |
|----------|-----------|---------------|
| GET /config | 100+ | <100ms |
| POST /config | 50+ | <200ms |
| POST /verify | 20+ | <500ms (API call) |
| POST /webhooks | 200+ | <50ms |

## Error Scenario Testing

### Scenario 1: Invalid Credentials

```bash
POST https://example.com/admin/frisbii/verify-connection
Authorization: Bearer <admin_token>
Content-Type: application/json

{
  "apiKey": "invalid_key",
  "apiSecret": "invalid_secret"
}
```

Expected response (400 Bad Request):
```json
{
  "statusCode": 400,
  "message": "Connection failed",
  "error": "Invalid API credentials"
}
```

### Scenario 2: Webhook Signature Verification

Simulate a webhook with a bad signature:

```bash
POST https://example.com/webhooks/frisbii
Content-Type: application/json

{
  "id": "evt_12345",
  "event_type": "invoice_authorized",
  "timestamp": "2026-05-22T10:00:00Z",
  "invoice": "cart-abc123",
  "signature": "invalidsignature"
}
```

Expected response (401):
```json
{"status": "error", "message": "Invalid signature"}
```

Note: Signature verification only applies when `webhook_secret` is configured. Without a secret, all incoming webhooks are accepted.

### Scenario 3: Network Timeout

The plugin uses native `fetch` with no configurable timeout. For integration testing, use a proxy (for example [nock](https://github.com/nock/nock) in a Node.js test) that delays or drops the connection to confirm the payment provider error propagates as expected.

## Sandbox vs Production Testing

### Sandbox (Testing)

**Use Reepay Sandbox/Test Mode:**

```bash
# .env for sandbox testing
FRISBII_API_KEY_TEST=priv_test_xxxxxxxxxxxxxxxx
FRISBII_API_KEY_LIVE=priv_xxxxxxxxxxxxxxxx
FRISBII_API_MODE=test
```

**Test Cards** (Reepay Sandbox):
- Valid card: `4111 1111 1111 1111` - Success
- Declined card: `5555 5555 5555 4444` - Failure
- 3D Secure: `4000 0027 2000 3010` - Requires auth

### Production (Live)

**Use Reepay Production Mode:**

```bash
# .env for production
FRISBII_API_KEY_TEST=priv_test_xxxxxxxxxxxxxxxx
FRISBII_API_KEY_LIVE=priv_xxxxxxxxxxxxxxxx
FRISBII_API_MODE=live
```

⚠️ **Warning**: Test thoroughly in sandbox before going live.

## Debugging

### Enable Debug Logging

Debug logging is enabled from the Admin UI, not from `medusa-config.ts`:

1. Go to **Admin → Settings → Frisbii Pay**
2. Scroll to the **Debug Mode** section
3. Toggle **Enable Debug Logging** on
4. Click **Save Configuration**

The change takes effect within 30 seconds (provider config cache TTL).

### View Logs

All plugin logs are written to disk at `{cwd}/var/log/frisbii/` (override with `FRISBII_LOG_DIR`).

**Via the Admin UI (recommended):**
1. Go to **Settings → Frisbii Pay Log**
2. Select a log file to view paginated, colour-coded entries

**Via the filesystem:**
```bash
# Real-time capture log
tail -f var/log/frisbii/frisbii-capture-$(date +%Y-%m-%d).log

# Webhook log
tail -f var/log/frisbii/frisbii-webhook-$(date +%Y-%m-%d).log

# API log (only written when Debug Mode is on)
tail -f var/log/frisbii/frisbii-api-$(date +%Y-%m-%d).log
```

### Log Sources

| File | Content | Always written |
|------|---------|----------------|
| `frisbii-api-*` | Full Reepay HTTP req/resp | Only when Debug Mode is on |
| `frisbii-webhook-*` | Incoming webhook events | Yes |
| `frisbii-checkout-*` | Session creation | Yes |
| `frisbii-capture-*` | Capture, refund, cancel | Yes |
| `frisbii-cancel-*` | Auto-cancel job | Yes |
| `frisbii-order-status-*` | Subscriber events | Yes |

### Common Log Messages

```
[INFO] [frisbii-checkout] Reepay session created: cart-xxx
[INFO] [frisbii-webhook] Webhook received: invoice_authorized
[INFO] [frisbii-capture] Auto-capture job: found 1 eligible
[INFO] [frisbii-capture] Auto-capture succeeded for cart-xxx
[ERROR] [frisbii-capture] Auto-capture failed after 3 attempts
```

### Debugging Tools

1. **Admin Log Viewer**: Settings → Frisbii Pay Log (recommended first step)
2. **Browser DevTools**: Inspect network calls to checkout
3. **Postman**: Test API endpoints with detailed request/response
4. **Database Tool**: Query `frisbii_*` tables directly (use `psql $DATABASE_URL`)

## Continuous Integration

### GitHub Actions Example

```yaml
name: Tests

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:13
        env:
          POSTGRES_PASSWORD: password
    steps:
      - uses: actions/checkout@v2
      - uses: actions/setup-node@v2
        with:
          node-version: 20
      - run: npm install
      - run: npm run test
      - run: npm run build
```

## Testing Checklist

Before publishing, verify:

- [ ] Unit tests pass: `npm run test`
- [ ] Build successful: `npm run build`
- [ ] No TypeScript errors: `npx tsc --noEmit`
- [ ] Admin endpoints work
- [ ] Store endpoints work
- [ ] Webhooks process correctly
- [ ] Payment flow completes end-to-end
- [ ] Database tables created with migrations
- [ ] Error handling works (invalid credentials, timeouts, etc.)
- [ ] Sandbox testing successful
- [ ] Frontend integration works
- [ ] Performance acceptable (<500ms per request)
- [ ] Documentation accurate

## Next Steps

- [Architecture Guide](./ARCHITECTURE.md) - Understand how plugin works
- [API Reference](./API_REFERENCE.md) - Complete endpoint documentation
- [Troubleshooting Guide](./TROUBLESHOOTING.md) - Fix common issues
