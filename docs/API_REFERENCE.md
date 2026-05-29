# API Reference

## Overview

The Frisbii Payment Plugin exposes Admin, Store, and Webhook APIs for managing and processing payments through the Reepay (Billwerk+) gateway. This reference covers all available endpoints, request/response formats, and data types.

## Base URLs

- **Admin API**: `https://example.com/admin`
- **Store API**: `https://example.com/store`
- **Webhooks**: `https://example.com/webhooks`

All Admin endpoints require authentication with an admin token in the `Authorization` header.

---

## Admin API Endpoints

### Configuration Management

#### GET /admin/frisbii/config

Retrieve the current Frisbii configuration as a flat object.

**Authentication**: Required (Admin Token)

**Response**:
```typescript
{
  config: {
    id: string;                           // always "default"
    api_key_test: string;
    api_key_live: string;
    api_mode: "test" | "live";
    enabled: boolean;
    title: string;
    display_type: "embedded" | "overlay" | "redirect";
    send_order_lines: boolean;
    auto_capture: boolean;
    cancel_on_payment_cancel: boolean;
    send_order_email: boolean;
    auto_cancel_enabled: boolean;
    auto_cancel_timeout: number;          // minutes
    debug_enabled: boolean;
    locale: string;                       // e.g. "en_GB"
    created_at: Date;
    updated_at: Date;
  }
}
```

**Example**:
```bash
curl -X GET https://example.com/admin/frisbii/config \
  -H "Authorization: Bearer eyJhbGc..."
```

**Response**:
```json
{
  "config": {
    "id": "default",
    "api_key_test": "test_xxx",
    "api_key_live": "",
    "api_mode": "test",
    "enabled": true,
    "title": "Frisbii Pay",
    "display_type": "overlay",
    "send_order_lines": true,
    "send_order_email": true,
    "auto_capture": false,
    "auto_cancel_enabled": true,
    "auto_cancel_timeout": 30,
    "locale": "en_GB"
  }
}
```

#### POST /admin/frisbii/config

Create or update Frisbii configuration. Only keys present in the body are written; omitted keys keep their current values.

**Authentication**: Required (Admin Token)

**Request Body** (all fields optional):
```typescript
{
  api_key_test?: string;
  api_key_live?: string;
  api_mode?: "test" | "live";
  enabled?: boolean;
  title?: string;
  display_type?: "embedded" | "overlay" | "redirect";
  send_order_lines?: boolean;
  auto_capture?: boolean;
  cancel_on_payment_cancel?: boolean;
  send_order_email?: boolean;
  auto_cancel_enabled?: boolean;
  auto_cancel_timeout?: number;          // minutes
  debug_enabled?: boolean;
  locale?: string;
}
```

**Response**: Same shape as GET, with updated values.

**Example**:
```bash
curl -X POST https://example.com/admin/frisbii/config \
  -H "Authorization: Bearer eyJhbGc..." \
  -H "Content-Type: application/json" \
  -d '{
    "api_key_test": "test_new_key",
    "api_mode": "test",
    "enabled": true,
    "auto_capture": true
  }'
```

---

### Connection Verification

#### POST /admin/frisbii/verify-connection

Test whether the configured (or supplied) API key can reach the Reepay API.

**Authentication**: Required (Admin Token)

**Request Body** (optional):
```typescript
{
  api_key?: string;   // if omitted, uses the key from the current config (api_mode determines test vs live)
}
```

**Response**:
```typescript
{
  success: boolean;
  message: string;
}
```

**Example**:
```bash
curl -X POST https://example.com/admin/frisbii/verify-connection \
  -H "Authorization: Bearer eyJhbGc..." \
  -H "Content-Type: application/json" \
  -d '{ "api_key": "test_xxx" }'
```

**Success Response**:
```json
{ "success": true, "message": "Connection successful" }
```

**Error Response**:
```json
{ "success": false, "message": "Invalid API key" }
```

---

### Webhook Registration

#### POST /admin/frisbii/webhook

Register a webhook URL with the Reepay account. If the URL is already registered it is not duplicated.

**Authentication**: Required (Admin Token)

**Request Body**:
```typescript
{
  webhook_url: string;   // e.g. "https://example.com/webhooks/frisbii"
}
```

**Response**:
```typescript
{
  success: boolean;
  message: string;
  urls?: string[];   // full list of registered webhook URLs after update
}
```

**Example**:
```bash
curl -X POST https://example.com/admin/frisbii/webhook \
  -H "Authorization: Bearer eyJhbGc..." \
  -H "Content-Type: application/json" \
  -d '{ "webhook_url": "https://example.com/webhooks/frisbii" }'
```

**Success Response**:
```json
{
  "success": true,
  "message": "Webhook URL registered",
  "urls": ["https://example.com/webhooks/frisbii"]
}
```

---

### Payment Status

#### GET /admin/frisbii/payment-status/:orderId

Get live payment status for an order. The route looks up the `charge_handle` from `frisbii_session`, then fetches live invoice data from the Reepay `/v1/invoice/{handle}` endpoint. Falls back to DB-stored values if the Reepay API is unavailable.

**Authentication**: Required (Admin Token)

**Parameters**:
- `orderId` (path): Medusa Order ID

**Response**:
```typescript
{
  payment_status: {
    id: string | null;
    order_id: string;
    charge_handle: string | null;          // Reepay charge/invoice handle
    status: "pending" | "authorized" | "settled"
           | "refunded" | "cancelled" | "failed";
    currency: string;                      // ISO code e.g. "EUR"
    authorized_amount: number;             // minor units (cents)
    settled_amount: number;                // minor units (cents)
    refunded_amount: number;               // minor units (cents)
    amount: number;                        // total order amount in minor units
    card_type: string | null;              // e.g. "visa", "mastercard"
    masked_card: string | null;            // e.g. "411111XXXXXX1111"
    payment_method_type: string | null;    // e.g. "card_token"
    surcharge_fee: number | null;
    error: string | null;
    error_state: string | null;
    transactions: Array<{
      id: string;
      type: "authorize" | "settle" | "refund" | "cancel";
      amount: number;                      // minor units
      currency: string;
      created: string;                     // ISO 8601
      settled: string | null;
      state: string;                       // "completed" | "failed" etc.
      payment_type: string | null;
      card_transaction: {
        card_type?: string;
        masked_card?: string;
      } | null;
    }> | null;
  } | null;
}
```

**Example**:
```bash
curl -X GET \
  https://example.com/admin/frisbii/payment-status/order_abc123 \
  -H "Authorization: Bearer eyJhbGc..."
```

**Response**:
```json
{
  "payment_status": {
    "order_id": "order_abc123",
    "charge_handle": "cart-1775623306319",
    "status": "settled",
    "currency": "EUR",
    "authorized_amount": 2000,
    "settled_amount": 2000,
    "refunded_amount": 0,
    "amount": 2000,
    "card_type": "visa",
    "masked_card": "411111XXXXXX1111",
    "payment_method_type": "card_token",
    "surcharge_fee": null,
    "error": null,
    "error_state": null,
    "transactions": [
      {
        "id": "to_xxx",
        "type": "authorize",
        "amount": 2000,
        "currency": "EUR",
        "created": "2026-04-08T11:39:18.000Z",
        "settled": null,
        "state": "completed",
        "payment_type": null,
        "card_transaction": {
          "card_type": "visa",
          "masked_card": "411111XXXXXX1111"
        }
      },
      {
        "id": "to_yyy",
        "type": "settle",
        "amount": 2000,
        "currency": "EUR",
        "created": "2026-04-08T11:39:20.000Z",
        "settled": "2026-04-08T11:39:20.000Z",
        "state": "completed",
        "payment_type": null,
        "card_transaction": null
      }
    ]
  }
}
```

> **Note**: All monetary amounts are in **minor units** (e.g. 2000 = €20.00). The admin widget divides by 100 for display, except for zero-decimal currencies such as JPY.

> **Reepay invoice link**: `https://admin.billwerk.plus/#/rp/payments/invoices/invoice/{charge_handle}`

---

### Payment Link

#### POST /admin/frisbii/payment-link

Reserved for future use. Always returns 501.

**Authentication**: Required (Admin Token)

**Response**:
```typescript
{
  status: 501;
  message: string;
}
```

---

### Debug Log Viewer

#### GET /admin/frisbii/logs

List all Frisbii log files present on disk.

**Authentication**: Required (Admin Token)

**Response**:
```typescript
{
  files: Array<{
    name: string;         // e.g. "frisbii-api-2025-01-15.log"
    source: string;       // e.g. "frisbii-api"
    date: string;         // e.g. "2025-01-15"
    size_bytes: number;
    size_label: string;   // human-readable e.g. "12.4 KB"
    created_at: string;   // ISO timestamp
    modified_at: string;  // ISO timestamp — list sorted by this, desc
  }>;
}
```

**Example**:
```bash
curl -X GET https://example.com/admin/frisbii/logs \
  -H "Authorization: Bearer eyJhbGc..."
```

---

#### GET /admin/frisbii/logs/:filename

Read the content of a specific log file with pagination.

**Authentication**: Required (Admin Token)

**Path parameter**:
- `filename` — must match pattern `frisbii-[a-z-]+-YYYY-MM-DD.log` exactly. Any other value returns 400.

**Query parameters**:
| Parameter | Type | Default | Max | Description |
|-----------|------|---------|-----|-------------|
| `page` | integer | `1` | — | 1-based page number |
| `limit` | integer | `100` | `500` | Lines per page |

**Response**:
```typescript
{
  filename: string;
  content: string[];    // log lines for the requested page
  lines: number;        // number of lines in this response
  total_lines: number;  // total lines in the file
  total_pages: number;
  page: number;
  limit: number;
}
```

**Example**:
```bash
curl -X GET \
  "https://example.com/admin/frisbii/logs/frisbii-api-2025-01-15.log?page=1&limit=100" \
  -H "Authorization: Bearer eyJhbGc..."
```

**Security notes**:
- Filename is validated against a strict regex whitelist before the file is opened.
- Resolved absolute path must be within the configured log directory (path-traversal prevention).
- Files are read server-side only; they are never served as static assets.

---

## Store API Endpoints

### Configuration

#### GET /store/frisbii/config

Get public Frisbii configuration for the storefront. Returns `null` when the plugin is disabled.

**Authentication**: Not required

**Response**:
```typescript
{
  config: {
    enabled: boolean;
    title: string;
    display_type: "embedded" | "overlay" | "redirect";
    allowed_payment_methods: string[];
    payment_icons: string[];
    locale: string;
    save_card_enabled: boolean;
    save_card_default_unchecked: boolean;
  } | null;
}
```

**Example**:
```bash
curl -X GET https://example.com/store/frisbii/config
```

**Response**:
```json
{
  "config": {
    "enabled": true,
    "title": "Frisbii Pay",
    "display_type": "overlay",
    "allowed_payment_methods": [],
    "payment_icons": [],
    "locale": "en_GB",
    "save_card_enabled": false,
    "save_card_default_unchecked": false
  }
}
```

---

### Order Lookup

#### GET /store/frisbii/order-by-cart

Poll whether a cart has been completed and find the resulting order. Used by the Reepay accept page to locate the order created via the `invoice_authorized` webhook.

**Authentication**: Not required

**Query parameters**:
- `cart_id` (required): Medusa cart ID

**Response**:
```typescript
{
  order_id: string | null;
  status?: string;             // Medusa order status
  country_code?: string | null; // shipping address country code (lowercase)
}
```

**Example**:
```bash
curl "https://example.com/store/frisbii/order-by-cart?cart_id=cart_abc123"
```

**Response (order found)**:
```json
{
  "order_id": "order_abc123",
  "status": "pending",
  "country_code": "dk"
}
```

**Response (not yet created)**:
```json
{ "order_id": null }
```

---

### Payment Verification

#### GET /store/frisbii/verify-accept

Verify the HMAC signature on a Reepay accept-page redirect. Protects the accept page against forged redirects.

**Authentication**: Not required

**Query parameters**:
- `cart_id` (required): Medusa cart ID
- `session_id` (required): Reepay session handle
- `sig` (required): HMAC-SHA256 hex signature of `{cart_id}:{session_id}` using `COOKIE_SECRET`

**Response**:
```typescript
{
  valid: boolean;
}
```

**Example**:
```bash
curl "https://example.com/store/frisbii/verify-accept?\
cart_id=cart_abc&session_id=sess_xyz&sig=abcdef1234..."
```

**Response**:
```json
{ "valid": true }
```
---

## Webhook Endpoint

### POST /webhooks/frisbii

Receive and process Reepay webhook events. The plugin listens for invoice lifecycle events and updates payment status and order state accordingly.

**Authentication**: HMAC-SHA256 signature (optional — only verified when `webhook_secret` is configured)

**Handled Events**:

| Event | Description | Medusa action |
|-------|-------------|---------------|
| `invoice_authorized` | Payment authorized | Updates payment status to `authorized` |
| `invoice_settled` | Payment captured/settled | Updates payment status to `settled` |
| `invoice_refund` | Refund issued | Updates payment status to `refunded` |
| `invoice_cancelled` | Invoice cancelled | Updates status to `cancelled`; also cancels Medusa order |

All other `event_type` values, and events with a `subscription` field, are acknowledged with `200 ok` and ignored.

**Request Body**:
```typescript
{
  id: string;                // unique event ID
  event_type: string;        // e.g. "invoice_authorized"
  timestamp: string;         // ISO 8601
  invoice?: string;          // charge/invoice handle (required for payment events)
  subscription?: string;     // present on subscription events (ignored)
  transaction?: string;      // transaction ID (informational)
  signature?: string;        // HMAC-SHA256 hex; required when webhook_secret is set
}
```

**Signature verification** (when `webhook_secret` is configured in the admin settings):
```
HMAC-SHA256(key=webhook_secret, message=timestamp + id)
```
A mismatch returns `401`.

**Request Body Example (`invoice_authorized`)**:
```json
{
  "id": "evt_12345",
  "event_type": "invoice_authorized",
  "timestamp": "2026-04-02T10:00:00.000Z",
  "invoice": "cart-1775623306319",
  "signature": "abc123..."
}
```

**Processing**:
1. Signature is verified (if `webhook_secret` is set in config).
2. The `invoice` handle is used to look up the matching `frisbii_session` record.
3. Full charge details are fetched from `https://api.reepay.com/v1/charge/{handle}`.
4. A `frisbii_payment_status` record is created or updated with status, card details, and transaction history.
5. On `invoice_cancelled`, the linked Medusa order is cancelled via the `cancel-order` workflow (if already placed).
6. Response: `{ "status": "ok" }` with HTTP 200.

---

## Data Types

### FrisbiiConfigDTO

Flat configuration object returned by GET /admin/frisbii/config and used by POST /admin/frisbii/config. Internally stored as key-value rows in `frisbii_config_entry`.

```typescript
interface FrisbiiConfigDTO {
  id: string;                            // always "default"
  api_key_test: string;                  // Reepay test API key
  api_key_live: string;                  // Reepay live API key
  api_mode: "test" | "live";
  enabled: boolean;
  title: string;                         // displayed in checkout
  display_type: "embedded" | "overlay" | "redirect";
  send_order_lines: boolean;             // include order lines in Reepay session
  auto_capture: boolean;                 // capture immediately on authorization
  cancel_on_payment_cancel: boolean;
  send_order_email: boolean;
  auto_cancel_enabled: boolean;
  auto_cancel_timeout: number;           // minutes before unpaid order is cancelled
  debug_enabled: boolean;               // write detailed API logs to disk
  locale: string;                        // e.g. "en_GB", "da_DK"
  created_at: Date;
  updated_at: Date;
}
```

**Config defaults**:

| Key | Default |
|-----|---------|
| `api_mode` | `"test"` |
| `enabled` | `false` |
| `title` | `"Frisbii Pay"` |
| `display_type` | `"overlay"` |
| `send_order_lines` | `true` |
| `auto_capture` | `false` |
| `cancel_on_payment_cancel` | `true` |
| `send_order_email` | `true` |
| `auto_cancel_enabled` | `false` |
| `auto_cancel_timeout` | `30` |
| `debug_enabled` | `false` |
| `locale` | `"en_GB"` |

---

### FrisbiiSessionDTO

Tracks a Reepay checkout session for a Medusa cart.

```typescript
interface FrisbiiSessionDTO {
  id: string;
  session_handle: string;            // Reepay checkout session handle
  charge_handle: string;             // Reepay charge/invoice handle
  cart_id: string;                   // Medusa cart ID
  order_id: string | null;           // Medusa order ID (set after order.placed)
  payment_session_id: string;        // Medusa payment session ID
  expires_at: Date | null;
  auto_cancel_attempts: number;
  created_at: Date;
  updated_at: Date;
}
```

---

### FrisbiiPaymentStatusDTO

Payment tracking record for a Medusa order.

```typescript
interface FrisbiiPaymentStatusDTO {
  id: string;
  order_id: string;
  status: "pending" | "authorized" | "settled"
         | "refunded" | "cancelled" | "failed";
  masked_card: string | null;            // e.g. "411111XXXXXX1111"
  card_type: string | null;              // e.g. "visa"
  fingerprint: string | null;
  payment_method_type: string | null;    // e.g. "card_token"
  surcharge_fee: number | null;          // minor units
  error: string | null;
  error_state: string | null;
  transactions: Array<{
    id: string;
    type: string;      // "authorize" | "settle" | "refund" | "cancel"
    amount: number;    // minor units
    currency: string;
    created: string;   // ISO 8601
  }> | null;
  created_at: Date;
  updated_at: Date;
}
```

---

### FrisbiiCustomerDTO

Maps a Medusa customer to their Reepay customer handle.

```typescript
interface FrisbiiCustomerDTO {
  id: string;
  customer_id: string;       // Medusa customer ID
  customer_email: string;
  frisbii_handle: string;    // Reepay customer handle
  created_at: Date;
  updated_at: Date;
}
```

---

## Error Responses

All endpoints return standard error responses:

```typescript
{
  status?: number;
  message: string;
  error?: string;
}
```

### Common HTTP Status Codes

| Code | Meaning | Example |
|------|---------|---------|
| `200` | Success | Payment processed |
| `400` | Bad Request | Missing required parameter |
| `401` | Unauthorized | Missing/invalid token or webhook signature |
| `403` | Forbidden | Insufficient permissions |
| `404` | Not Found | Order or resource not found |
| `500` | Server Error | Internal server error |
| `501` | Not Implemented | Endpoint reserved for future use |

---

## Authentication

All Admin endpoints require:
```
Authorization: Bearer <admin_token>
```

Where `<admin_token>` is obtained from Medusa's admin login endpoint:
```bash
POST /admin/auth/user/emailpass

{
  "email": "admin@example.com",
  "password": "password"
}
```

For detailed architecture and configuration, see [Architecture Guide](./ARCHITECTURE.md).
