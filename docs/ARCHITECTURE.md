# Architecture Guide

## System Overview

The Frisbii Payment Plugin extends Medusa's payment processing system to integrate with Reepay payment service. It follows Medusa's modular architecture with clear separation of concerns.

```
┌─────────────────────────────────────────────────────┐
│          Medusa Backend (Payment System)            │
│  ┌────────────────────────────────────────────────┐ │
│  │   Payment Provider: frisbii-payment            │ │
│  │  - Payment authorization & capture            │ │
│  │  - Refund handling & reconciliation            │ │
│  │  - Payment method management                   │ │
│  └────────────────────────────────────────────────┘ │
│  ┌────────────────────────────────────────────────┐ │
│  │   Data Module: frisbii-data                    │ │
│  │  - Configuration storage                       │ │
│  │  - Session tracking                            │ │
│  │  - Transaction history                         │ │
│  └────────────────────────────────────────────────┘ │
│  ┌────────────────────────────────────────────────┐ │
│  │   Workflows & Events                           │ │
│  │  - Order lifecycle hooks                       │ │
│  │  - Payment status updates                      │ │
│  │  - Session management                          │ │
│  └────────────────────────────────────────────────┘ │
│  ┌────────────────────────────────────────────────┐ │
│  │   Admin & Store APIs                           │ │
│  │  - Configuration endpoints                     │ │
│  │  - Payment status tracking                     │ │
│  │  - Webhook receivers                           │ │
│  │  - Log file viewer API                         │ │
│  └────────────────────────────────────────────────┘ │
│  ┌────────────────────────────────────────────────┐ │
│  │   File-Based Logging (src/utils/logger.ts)     │ │
│  │  - API request/response logs (debug mode)      │ │
│  │  - Webhook / checkout / capture event logs     │ │
│  │  - Sensitive field redaction                   │ │
│  │  - Daily rotation, path-traversal protection   │ │
│  └────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────┘
        │                           │
        ▼                           ▼
  ┌──────────────┐          ┌──────────────┐
  │   Database   │          │  Reepay API  │
  │  (4 Tables)  │          │  (REST API)  │
  └──────────────┘          └──────────────┘
            │
            ▼
  ┌──────────────────────────────┐
  │  Log Files on Disk           │
  │  var/log/frisbii/*.log       │
  │  (or FRISBII_LOG_DIR)        │
  └──────────────────────────────┘
```

## Core Components

### 1. Payment Provider (`src/providers/frisbii/`)

**Purpose**: Implements the Medusa payment provider interface for Reepay.

**Key Files**:
- `service.ts` - AbstractPaymentProvider implementation
- `clients/frisbii-api-client.ts` - HTTP client for Reepay API
- `clients/frisbii-checkout-client.ts` - Checkout session management
- `index.ts` - Module provider registration

**Key Methods**:

```typescript
class FrisbiiPaymentService extends AbstractPaymentProvider {
  // Initialize payment session
  initiatePayment(input): Promise<PaymentSessionData>
  
  // Authorize payment (hold funds)
  authorizePayment(input): Promise<PaymentSessionData>
  
  // Capture payment (charge card)
  capturePayment(input): Promise<PaymentSessionData>
  
  // Refund payment
  refundPayment(input): Promise<PaymentSessionData>
  
  // Cancel/void payment
  cancelPayment(input): Promise<PaymentSessionData>
  
  // Get payment status
  getPaymentStatus(input): Promise<string>
  
  // Delete payment session
  deletePayment(input): Promise<void>
}
```

### Order Lines Utility (`src/utils/order-lines.ts`)

Builds the `order_lines` array that is forwarded to Reepay when **Send Order Lines** is enabled. It queries Medusa's cart and order tables directly via `__pg_connection__` (no cross-module service call is required).

| Exported helper | Used by | Purpose |
|----------------|---------|---------|
| `buildCartOrderLines(pgConn, cartId, currency)` | `initiatePayment()` | Builds lines from `cart_line_item` + `cart_shipping_method` |
| `buildOrderOrderLines(pgConn, orderId, currency)` | `capturePayment()` | Builds lines from `order_item` + `order_shipping_method` |
| `getCartIdFromPaymentSessionId(pgConn, sessionId)` | `initiatePayment()` | Resolves payment session → cart |
| `getOrderIdFromPaymentSessionId(pgConn, sessionId)` | `capturePayment()` | Resolves payment session → order |
| `calculateTotalFromOrderLines(lines)` | Internal validation | Sums line amounts for verification |

Each line follows the Reepay `order_lines` schema:
```typescript
interface ReepayOrderLine {
  ordertext: string      // Product title or shipping method name
  quantity: number       // Line quantity (1 for shipping)
  amount: number         // Unit price in minor units (inc. tax)
  vat: number            // VAT rate as decimal fraction (e.g. 0.25 = 25%)
  amount_incl_vat: boolean  // Always true
}
```

If the DB query fails or no matching cart/order is found, both builder functions return `null` and the provider falls back to sending only the total amount — checkout is never blocked.

**Payment Flow**:
```
Customer Initiates Payment
        ↓
[initiatePayment] → Create Reepay session
        ↓
[Store frisbii-data] → Save session to DB
        ↓
Customer completes on Reepay UI
        ↓
Reepay Webhook → Verify & process
        ↓
[authorizePayment] → Card authorized
        ↓
[capturePayment] → Funds received
        ↓
Order marked as paid
```

### 2. Data Module (`src/modules/frisbii-data/`)

**Purpose**: Custom Medusa module for storing Frisbii-specific data.

**Database Tables**:

#### frisbii_config_entry
Plugin configuration — key-value store (one row per setting).

| Field | Type | Purpose |
|-------|------|---------|
| id | TEXT (PK) | Deterministic: `"{config_id}__{key}"` |
| config_id | TEXT | Always `"default"` (supports future multi-config) |
| key | TEXT | Config key name (e.g. `api_mode`) |
| value | TEXT \| NULL | Serialized value |
| value_type | TEXT | `string` \| `boolean` \| `number` \| `json` \| `enum` |

All settings are read via `entriesToFrisbiiConfig()` which deserializes rows into a typed `FrisbiiConfigDTO`. See `config-helpers.ts` for the full key registry and defaults.

#### frisbii_session
Payment session tracking — one row per Reepay checkout session.

| Field | Type | Purpose |
|-------|------|---------|
| id | UUID (PK) | Unique identifier |
| session_handle | TEXT | Reepay checkout session handle |
| charge_handle | TEXT | Reepay charge/invoice handle |
| cart_id | TEXT | Medusa cart ID |
| order_id | TEXT (nullable) | Medusa order ID (set after `order.placed`) |
| payment_session_id | TEXT | Medusa payment session ID |
| expires_at | DateTime (nullable) | Session expiration |
| auto_capture_pending | Boolean | Whether deferred auto-capture is queued |
| auto_capture_attempts | Integer | Number of auto-capture attempts made |
| auto_capture_last_attempt_at | DateTime (nullable) | Timestamp of last capture attempt |
| auto_cancel_attempts | Integer | Number of auto-cancel attempts made |

Indexes: `session_handle`, `charge_handle`.

#### frisbii_customer
Customer-to-Reepay mapping (saved card support).

| Field | Type | Purpose |
|-------|------|---------|
| id | UUID (PK) | Unique identifier |
| customer_id | TEXT | Medusa customer ID |
| customer_email | TEXT | Customer email |
| frisbii_handle | TEXT | Reepay customer handle |

Index: `customer_id`.

#### frisbii_payment_status
Payment status snapshot (synced via webhooks, enriched live from Reepay API).

| Field | Type | Purpose |
|-------|------|---------|
| id | UUID (PK) | Unique identifier |
| order_id | String | Medusa order ID |
| status | Enum | pending/authorized/settled/refunded/cancelled/failed |
| masked_card | String? | Masked PAN e.g. `411111XXXXXX1111` |
| card_type | String? | e.g. `visa`, `mastercard` |
| fingerprint | String? | Reepay card fingerprint |
| payment_method_type | String? | e.g. `card_token` |
| surcharge_fee | Integer? | Surcharge in minor units |
| error | String? | Error message if failed |
| error_state | String? | Error state code |
| transactions | JSON? | Array of Reepay transaction objects |

> `authorized_amount`, `settled_amount`, `refunded_amount` and `currency` are **not stored in the DB** — they are fetched live from the Reepay `/v1/invoice/{handle}` endpoint each time the admin order page loads.

**Service Implementation**:

`FrisbiiDataModuleService` extends Medusa's generated `MedusaService` base class using all four models. All CRUD methods are auto-generated \u2014 there are no manually coded service methods. The generated method naming convention is:

```typescript
class FrisbiiDataModuleService extends MedusaService({
  FrisbiiConfigEntry,
  FrisbiiSession,
  FrisbiiCustomer,
  FrisbiiPaymentStatus,
}) {}

// Auto-generated methods (examples):
// createFrisbiiSessions(data)
// listFrisbiiSessions(filters?)
// updateFrisbiiSessions(data)
// deleteFrisbiiSessions(id)
// createFrisbiiConfigEntries(data)
// listFrisbiiConfigEntries(filters?)
// updateFrisbiiConfigEntries(data)
// createFrisbiiPaymentStatuses(data)
// listFrisbiiPaymentStatuses(filters?)
// updateFrisbiiPaymentStatuses(data)
// createFrisbiiCustomers(data)
// listFrisbiiCustomers(filters?)
```

Higher-level config helpers (`entriesToFrisbiiConfig`, `configPatchToEntries`, `buildDefaultEntries`) live in `config-helpers.ts` and are shared by API routes and the payment provider.

### 3. Workflows (`src/workflows/`)

**Purpose**: Orchestrate multi-step payment operations using Medusa's workflow engine.

**Main Workflow: Create Frisbii Session**

```typescript
// create-frisbii-session workflow (simplified — only persists the session)
createFrisbiiSessionWorkflow(input: {
  session_handle: string
  charge_handle: string
  cart_id: string
  payment_session_id: string
})
```

The workflow has a single step (`storeFrisbiiSessionStep`) that creates the `frisbii_session` row and compensates by deleting it if the workflow fails.

**Available Workflow Steps** (`src/workflows/steps/`):

1. **`createFrisbiiSessionStep`**
   - Input: `cartId`, `sessionHandle`, `chargeHandle`, `paymentSessionId`, `expiresAt?`
   - Action: Create a `frisbii_session` row via the data module
   - Compensation: Delete the session row

2. **`storeFrisbiiSessionStep`** (used by `createFrisbiiSessionWorkflow`)
   - Input: `session_handle`, `charge_handle`, `cart_id`, `payment_session_id`
   - Action: Create a `frisbii_session` row
   - Compensation: Delete the session row

3. **`createFrisbiiPaymentStatusStep`**
   - Input: `order_id`, `status`, card fields, `surcharge_fee?`
   - Action: Create a `frisbii_payment_status` record
   - Compensation: Delete the status record

4. **`updateFrisbiiPaymentStatusStep`**
   - Input: Filter + update fields for `frisbii_payment_status`
   - Action: Update an existing payment status record

### 4. Event Subscribers (`src/subscribers/`)

**Purpose**: React to Medusa events during order lifecycle.

**Subscribers**:

1. **frisbii-order-placed** (`frisbii-order-placed.ts`)
   - Event: `order.placed`
   - Actions:
     - Links the Frisbii session to the order (`charge_handle`, `payment_session_id`)
     - Creates `frisbii_payment_status` record
     - If `config.auto_capture = true`: sets `frisbii_session.auto_capture_pending = true` (attempts = 0, last_attempt_at = NULL) so the scheduled job picks it up
   - **Does NOT call `capturePaymentWorkflow` directly** — calling it here would cause a DB deadlock because `order.placed` fires inside Medusa's order-creation transaction which holds a lock on the `payment` row.

2. **frisbii-payment-authorized** (`frisbii-payment-authorized.ts`)
   - Note: `payment.authorized` is not a real Medusa v2 `PaymentEvents` event (only `payment.captured` and `payment.refunded` exist). This subscriber is registered for forward compatibility and currently only writes a log entry if it ever fires.

3. **frisbii-payment-captured** (`frisbii-payment-captured.ts`)
   - Event: `payment.captured`
   - Action: Update `frisbii_payment_status` record, log capture

### 5. Scheduled Jobs (`src/jobs/`)

**Job: frisbii-auto-capture-retry** (`frisbii-auto-capture.ts`)

- Cron: `*/5 * * * *` (every 5 minutes)
- Purpose: Executes deferred auto-capture for sessions that have `auto_capture_pending = true`
- Logic:
  1. Check `config.auto_capture = true` — skip entirely if disabled
  2. `listFrisbiiSessions({ auto_capture_pending: true })`
  3. Filter: `attempts < 3` AND (`last_attempt_at IS NULL` OR `last_attempt_at < now - 5 min`)
  4. For each qualifying session: call `performAutoCapture()` from `src/utils/auto-capture.ts`
  5. On success: `auto_capture_pending = false`
  6. On failure: `markAutoCapturePending()` (increments attempts) or `markAutoCaptureFailed()` (if attempts ≥ 3 → ERROR log, stop retrying)

**Auto-Capture Utilities** (`src/utils/auto-capture.ts`)

| Export | Purpose |
|--------|---------|
| `performAutoCapture(session, container, logger)` | Looks up Medusa payment via `listPayments({ payment_session_id })`, then runs `capture-payment-workflow` |
| `markAutoCapturePending(sessionId, currentAttempts, frisbiiData, logger)` | Sets `pending=true`, increments attempts, records timestamp |
| `markAutoCaptureFailed(session, frisbiiData, logger)` | Sets `pending=false`, writes ERROR log "manual capture required" |
| `class AutoCaptureError` | Extended `Error` with `isRaceCondition: boolean` and `originalError?: unknown` |
| `interface FrisbiiSessionRow` | Typed shape for session rows used by the job and utilities |

**Job: frisbii-auto-cancel-unpaid** (`frisbii-auto-cancel.ts`)

- Cron: `*/5 * * * *` (every 5 minutes)
- Purpose: Cancels unpaid orders that have exceeded the configurable `auto_cancel_timeout` (default 30 minutes)
- Requires `config.auto_cancel_enabled = true`
- Uses `auto_cancel_attempts` on the session row to track retries (max 3)
- Cancels the Reepay charge via REST API (only if state is `created` or `authorized`) and then calls Medusa's `cancel-order` workflow

### 6. Admin API (`src/api/admin/frisbii/`)

**Routes**:

| Route | Method | Purpose |
|-------|--------|---------|
| `/admin/frisbii/config` | GET | Retrieve full configuration DTO |
| `/admin/frisbii/config` | POST | Upsert configuration keys (validated body) |
| `/admin/frisbii/verify-connection` | POST | Test Reepay API credentials |
| `/admin/frisbii/payment-status/[orderId]` | GET | Get live payment details for an order |
| `/admin/frisbii/payment-link` | POST | **Not yet implemented** \u2014 returns 501 |
| `/admin/frisbii/webhook` | POST | Register a webhook URL in Reepay account settings |
| `/admin/frisbii/logs` | GET | List all log files with metadata |
| `/admin/frisbii/logs/[filename]` | GET | Read paginated log file content |

**Middleware** (`src/api/middlewares.ts`):
- `POST /admin/frisbii/config` has body validation via `AdminUpdateFrisbiiConfig` (Zod schema in `config/validators.ts`).

### 7. Store API (`src/api/store/frisbii/`)

**Routes**:

| Route | Method | Auth | Purpose |
|-------|--------|------|---------|
| `/store/frisbii/config` | GET | None | Public configuration (locale, display_type, allowed_payment_methods, etc.) |
| `/store/frisbii/saved-cards` | GET | Customer | Customer's saved cards from Reepay |
| `/store/frisbii/verify-accept` | POST | None | Verify payment completion after redirect |
| `/store/frisbii/order-by-cart` | GET | None | Poll for order ID from a completed cart (used by accept page) |

**`/store/frisbii/order-by-cart`** queries the `order_cart` join table directly via `__pg_connection__` to find the order created from a given cart. Returns `{ order_id, status, country_code }` or `{ order_id: null }` if the cart hasn't been completed yet. Used by the Reepay accept/return page to detect order completion.

### 8. Webhooks (`src/api/webhooks/frisbii/`)

**Purpose**: Receive and process Reepay webhook events.

**Webhook Flow**:

```
Reepay Event
    ↓
POST /webhooks/frisbii (JSON body with signature field)
    ↓
Verify HMAC-SHA256 signature (if webhook_secret configured)
  HMAC key: webhook_secret
  HMAC input: timestamp + id (from payload)
  Compare: payload.signature === computed hex digest
    ↓
Validate event type
    ↓
Process event handler
    ├─ invoice_authorized → Create/update frisbii_payment_status, fetch charge details
    ├─ invoice_settled   → Update status to "settled", store transactions
    ├─ invoice_refund    → Update status to "refunded"
    └─ invoice_cancelled → Update status to "cancelled"
    ↓
Update frisbii_payment_status (keyed by charge_handle until order.placed fires)
    ↓
Respond 200 OK
```

**Event Processing**:
- HMAC-SHA256 signature validation using `payload.signature` (body field, not header)
- Subscription events are ignored (only charge/invoice events are handled)
- After `invoice_authorized`, the handler optionally triggers auto-capture via `performAutoCapture()`
- Idempotent: processing the same event again overwrites the same row

### 9. Admin UI (`src/admin/`)

**Admin Widgets (`src/admin/widgets/`)**:

- **frisbii-order-payment.tsx**: React widget displayed in the **right sidebar of the order detail page**, after the Customer card.
  - Zone: `"order.details.side.after"`
  - On mount, fetches the saved Frisbii config locale from `GET /admin/frisbii/config` and passes it to `useAdminTranslation(overrideLocale)` so the widget labels match the configured language.
  - Fetches live payment data from `GET /admin/frisbii/payment-status/:orderId` on every page load.
  - Displays an **Invoice card** modelled after the Reepay WooCommerce plugin:
    - Invoice handle (Reepay charge handle)
    - State label with colour coding (Settled = green, Authorized = orange, Cancelled/Failed = red). The inline status text is resolved via the `t.status${PascalCase}` translation key.
    - Payment method with card logo image + masked PAN
    - Balance breakdown: Remaining Balance, Total Authorized, Total Settled, Total Refunded (labels passed as-is from the translation hook; styled as uppercase via CSS in the `BalanceLine` component)
    - Transaction history list
    - **See invoice** button linking to `https://admin.billwerk.plus/#/rp/payments/invoices/invoice/{handle}`
  - Returns `null` (renders nothing) when the order has no Frisbii payment data.

**Card Logo Assets (`src/admin/assets/`)**:

- `card-logos.ts` — auto-generated module exporting `CARD_LOGOS: Record<string, string>` with base64 PNG data URIs for 20 card brands (Visa, Mastercard, Maestro, Amex, Dankort, Klarna, MobilePay, Vipps, etc.).
- Images sourced from the Reepay WooCommerce gateway plugin assets.
- PNG source files are stored at `src/admin/assets/*.png` (not tracked in npm package output).

**Admin Settings Page (`src/admin/routes/settings/frisbii/page.tsx`)**:

React component that provides a full configuration UI in the Admin sidebar under **Settings → Frisbii Pay**.

- Powered by `defineRouteConfig({ label: "Frisbii Pay", icon: CreditCard })`
- Allows store admins to:
  - Configure Reepay API keys (test/live)
  - Set webhook secret
  - Enable/disable payment provider
  - Configure payment display options (embedded/overlay/redirect)
  - Set locale and checkout configuration
  - Toggle auto-capture, auto-create invoice, saved cards
  - Select allowed payment methods (card, MobilePay, Apple Pay, etc.)
  - Test API connection
- Saves configuration to `frisbii_config_entry` table via `/admin/frisbii/config` endpoint
- The saved `locale` field drives the display language: once `config.locale` is loaded the component re-renders in the selected language without requiring a browser language change.

**Internationalisation (`src/admin/locale/`)**:

- `index.ts` — exports `useAdminTranslation(overrideLocale?: string)`. When `overrideLocale` is provided (e.g. `"da_DK"` from config) it takes precedence over `navigator.language`. Falls back to English.
- `translations/en.ts` — source of truth for all keys. Exported type `TranslationKeys = { [K in keyof typeof en]: string }` (mapped type, not literal) so other locale files can provide any string value.
- `translations/da.ts` — Danish translations. Must implement all keys from `TranslationKeys`.

**Build & Discovery**:
- Admin UI code is compiled by `medusa plugin:build` into `.medusa/server/src/admin/index.js` (CommonJS) and `index.mjs` (ESM)
- The `"./admin"` export in `package.json` points to these compiled bundles
- Medusa's build process (`npx medusa build`) discovers the plugin's admin UI via the `./admin` export, bundles it into the host app's admin client, and serves it from `/app/settings/frisbii`

**Admin Log Viewer Pages (`src/admin/routes/settings/frisbii-logs/`)**:

- **`page.tsx`** — Log Dashboard, registered as `defineRouteConfig({ label: "Frisbii Pay Log", icon: DocumentText })`. Lists all log files returned by `GET /admin/frisbii/logs`. When `debug_enabled = false`, shows a message directing the user to enable Debug Mode instead of a file table.
- **`[filename]/page.tsx`** — Log Detail. Shows paginated log file content fetched from `GET /admin/frisbii/logs/:filename`. Lines are colour-coded by severity: ERROR (red), WARN (yellow), DEBUG (blue), INFO (unstyled).

### 10. File-Based Logging (`src/utils/logger.ts`)

**Purpose**: Provides a consistent, security-aware logging interface for all plugin components. Logs are written to disk for post-hoc diagnostics; they never block or affect the payment flow.

**Key exports**:

```typescript
// Whitelist of allowed log sources
export const LOG_SOURCES = [
  "frisbii-api",          // HTTP requests/responses to Reepay (gated by debug_enabled)
  "frisbii-webhook",      // Incoming webhook events
  "frisbii-checkout",     // Payment session creation
  "frisbii-capture",      // Capture / refund / cancel events
  "frisbii-cancel",       // Auto-cancel job events
  "frisbii-order-status", // Order status subscriber events
  "frisbii-card-save",    // Saved card operations
] as const

export type LogSource = (typeof LOG_SOURCES)[number]
export type LogLevel  = "INFO" | "ERROR" | "DEBUG" | "WARN"

// Write a general-purpose log entry to disk
export function frisbiiLog(
  source: LogSource,
  level: LogLevel,
  message: string,
  data?: unknown
): void

// Resolve absolute file path for a source (includes path-traversal check)
export function resolveLogFilePath(source: LogSource): string
```

**Log file location**: `{cwd}/var/log/frisbii/{source}-YYYY-MM-DD.log`  
For example: `var/log/frisbii/frisbii-capture-2026-05-22.log`  
Override the base directory with the `FRISBII_LOG_DIR` environment variable.

**Log entry format**:
```
[2026-05-22T10:30:00.000Z] [INFO] [frisbii-capture] Payment captured
{"chargeId":"cart-123","amount":10000,"currency":"DKK"}
---
```

**Security**:
- Sensitive fields are redacted before writing: `api_key`, `api_key_test`, `api_key_live`, `webhook_secret`, `card_number`, `cvv`, `cvc`, `authorization`.
- Filename must match `/^frisbii-[a-z-]+-\d{4}-\d{2}-\d{2}\.log$/` before the Admin API will read it.
- Path confinement: the resolved absolute path must start with the log directory path — prevents path traversal attacks.
- Logger uses try/catch internally and always fails silently so a logging error never propagates to the payment flow.

**Visibility by debug_enabled**:

| Source | Written when debug disabled | Written when debug enabled |
|--------|-----------------------------|---------------------------|
| `frisbii-api` | ❌ No | ✅ Yes |
| `frisbii-webhook` | ✅ Always | ✅ Always |
| `frisbii-checkout` | ✅ Always | ✅ Always |
| `frisbii-capture` | ✅ Always | ✅ Always |
| `frisbii-cancel` | ✅ Always | ✅ Always |
| `frisbii-order-status` | ✅ Always | ✅ Always |
| `frisbii-card-save` | ✅ Always | ✅ Always |

**Admin API routes for log access**:

| Route | Method | Auth | Purpose |
|-------|--------|------|---------|
| `/admin/frisbii/logs` | GET | Admin | List all log files with metadata |
| `/admin/frisbii/logs/:filename` | GET | Admin | Read paginated log file content |

Query params for log detail: `?page=1&limit=100` (max 500 lines per request).

---

## Data Flow Examples

### Example 1: Complete Payment Flow

```
1. Customer initiates checkout
   └─ POST /checkout/cart → Create cart

2. Customer selects Frisbii payment
   └─ POST /store/payment-sessions
     └─ initiatePayment() called
       └─ Create Reepay session via API
       └─ Store session in frisbii_session table
       └─ Return redirect URL

3. Customer completes payment on Reepay
   └─ Reepay processes card
   └─ Reepay fires webhook: invoice_authorized
     └─ Create/update frisbii_payment_status
     └─ Fetch charge details from Reepay API
     └─ If auto_capture enabled: trigger capturePaymentWorkflow

4. Capture funds (auto or manual)
   └─ capturePayment() called
   └─ Reepay captures transaction
   └─ Webhook: payment_captured
     └─ Update transaction record
     └─ Mark order as "captured"
     └─ Trigger fulfillment workflow

5. Order completion
   └─ Order marked as paid
   └─ Fulfillment begins
   └─ Admin can view payment details
```

### Example 2: Refund Flow

```
1. Admin initiates refund
   └─ App calls refundPayment()

2. Plugin creates refund in Reepay
   └─ API call to Reepay refund endpoint
   └─ Returns refund ID

3. Reepay processes refund
   └─ Webhook: invoice_refund
     └─ Update frisbii_payment_status (status = "refunded")
     └─ Store updated transaction list

4. Refund appears in customer account
   └─ Customer sees credit (2-5 business days)
   └─ Admin sees refund in order history
```

## Error Handling

**Graceful Degradation**:

- If Reepay is unreachable during `initiatePayment`, the error propagates to the Medusa payment system and is surfaced to the customer.
- If webhook signature verification fails, the handler returns `401` and logs a `WARN` entry — no payment state is changed.
- The file logger always swallows its own errors silently so a logging failure never blocks a payment operation.

**Retry Logic**:
- Auto-capture: up to 3 attempts, 5-minute backoff between attempts (job-based, not inline retry)
- Auto-cancel: up to 3 attempts (5-minute job polling)
- Webhook delivery: Reepay retries on non-2xx responses according to its own retry policy

## Module Registration

The plugin registers with Medusa using the module system:

```typescript
// src/providers/frisbii/index.ts
// Registers FrisbiiPaymentProviderService as a payment module provider
const FrisbiiPaymentProvider = ModuleProvider(Modules.PAYMENT, {
  services: [FrisbiiPaymentProviderService],  // identifier = "frisbii-payment"
})
export default FrisbiiPaymentProvider

// src/modules/frisbii-data/index.ts
export const FRISBII_DATA_MODULE = "frisbiiData"
export default Module(FRISBII_DATA_MODULE, {
  service: FrisbiiDataModuleService,
  loaders: [frisbiiDataLoader],  // seeds default config rows on first boot
})
```

In the host app's `medusa-config.ts`:
```typescript
import FrisbiiPaymentProvider from "@rdsofthouse/medusa-plugin-frisbii-pay/providers/frisbii"
import FrisbiiDataModule, { FRISBII_DATA_MODULE } from "@rdsofthouse/medusa-plugin-frisbii-pay/modules/frisbii-data"

// modules section:
{ resolve: FrisbiiDataModule, key: FRISBII_DATA_MODULE }
// payment providers section:
{ resolve: FrisbiiPaymentProvider }
```

## Security Considerations

1. **API Credentials**: Stored in .env, never exposed in frontend
2. **Webhook Verification**: HMAC-SHA256 signature validation
3. **Sensitive Data**: PII not stored (only customer IDs)
4. **HTTPS Only**: All API calls use HTTPS
5. **Token Validation**: Admin and customer tokens required
6. **Rate Limiting**: Respect Reepay rate limits (1000 req/min)

## Performance Optimization

1. **Caching**: Config cached for 30 seconds (`CONFIG_CACHE_TTL_MS = 30_000` in `FrisbiiPaymentProviderService`)
2. **Async Processing**: Webhooks processed synchronously within the request but non-critical operations (logging) are fire-and-forget
3. **Database Indexes**: `session_handle`, `charge_handle`, `order_id`, `customer_id` indexed
4. **Direct PG Queries**: Payment provider and auto-cancel job use `__pg_connection__` directly for cross-module reads to avoid service isolation overhead

## Scaling Considerations

- **Horizontal Scaling**: The payment provider is stateless between requests (config cache is in-process memory, so each instance maintains its own 30-second cache — acceptable given low config-change frequency).
- **Scheduled Jobs**: Medusa's job system runs jobs on every instance. The auto-capture and auto-cancel jobs are idempotent so duplicate runs are harmless.
- **Database Indexes**: Critical lookup columns (`session_handle`, `charge_handle`, `order_id`, `customer_id`) are indexed to keep query times constant as data grows.

For implementation details, see [API Reference](./API_REFERENCE.md) and [Testing Guide](./TESTING.md).
