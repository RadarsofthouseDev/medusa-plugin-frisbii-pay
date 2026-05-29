# Send Order Email — Feature Flow & File Reference

> **Purpose**: This document maps the full end-to-end execution path of the
> `send_order_email` setting so that any developer can quickly understand,
> trace, and debug the feature without reading every source file.

---

## 1. What the Feature Does

| `send_order_email` | Behaviour |
|--------------------|-----------|
| `true` (default) | After an order is placed with Frisbii Pay, the `order.placed` subscriber calls `notificationService.createNotifications({ template: "order-placed", channel: "email" })`. The customer receives a transactional order confirmation email. |
| `false` | The email step is skipped entirely. A `frisbii-order-status` log entry is written. The order is created normally. |
| config unreadable | **Fail-open**: if the Frisbii config cannot be loaded from the database, the email is sent anyway — failing to send a transactional order confirmation harms the customer more than an unexpected send. |

The feature fires exclusively at one payment lifecycle point:

- **Order placed** (`order.placed` event) — after the Frisbii session is linked to the order

---

## 2. Related Files at a Glance

```
src/
├── modules/frisbii-data/
│   ├── config-helpers.ts                # send_order_email in CONFIG_KEY_DEFINITIONS
│   └── types/common.ts                  # FrisbiiConfigDTO.send_order_email field
│
├── api/admin/frisbii/
│   └── config/
│       ├── route.ts                     # GET + POST /admin/frisbii/config
│       └── validators.ts               # Zod: send_order_email: z.boolean().optional()
│
├── subscribers/
│   └── frisbii-order-placed.ts         # Core — reads config, conditionally sends email
│
└── admin/
    └── routes/settings/frisbii/
        └── page.tsx                    # Admin UI — "Send Order Email" toggle
```

---

## 3. Data Model

**File**: `src/modules/frisbii-data/config-helpers.ts`

```typescript
send_order_email: { value_type: "boolean", default: true }
```

**File**: `src/modules/frisbii-data/types/common.ts`

```typescript
send_order_email: boolean
```

- Stored in the `frisbii_config_entry` PostgreSQL key-value table.
- Row ID: `"default__send_order_email"`.
- Default value: `true`.
- Added in migration `Migration20260507000000`.

---

## 4. Admin UI — Saving the Setting

**File**: `src/admin/routes/settings/frisbii/page.tsx`

1. The page loads on mount via `GET /admin/frisbii/config`.
2. The **Payment Processing** section renders a `<Switch>` bound to `config.send_order_email`.
3. On **Save Configuration**, the page calls `POST /admin/frisbii/config` with the full config object (including `send_order_email`).

**API route files**:

| File | Responsibility |
|------|----------------|
| `src/api/admin/frisbii/config/route.ts` | `GET` — reads all `frisbii_config_entry` rows, returns `FrisbiiConfigDTO` |
| `src/api/admin/frisbii/config/validators.ts` | Zod schema — `send_order_email: z.boolean().optional()` |
| `src/api/admin/frisbii/config/route.ts` | `POST` — calls `configPatchToEntries(body)` and upserts rows |

---

## 5. Execution Flow

### Trigger to Email Decision

```
Customer completes checkout with Frisbii Pay
         │
         ▼
Medusa fires: order.placed event
         │
         ▼
frisbii-order-placed.ts subscriber
         │
         ├── query.graph: load order → payment_collections → payments
         ├── Find Frisbii session by charge_handle
         ├── Update session.order_id
         ├── Create / migrate frisbii_payment_status
         │
         ▼
Read config from frisbii_config_entry
         │
         ├── Success → config object available
         └── DB error → config = null  (fail-open path)
         │
         ▼
config === null  OR  config.send_order_email !== false?
         │
         ├── YES → send email path
         │     │
         │     ▼
         │   Resolve "notification" from container
         │     │
         │     ├── Module not configured → logger.warn, skip silently
         │     │
         │     ▼
         │   query.graph: load full order details
         │   (id, display_id, email, currency_code, total,
         │    items, shipping_address, billing_address, etc.)
         │     │
         │     ▼
         │   order.email present?
         │     ├── NO  → logger.warn, skip
         │     │
         │     ▼
         │   notificationService.createNotifications({
         │     to:       order.email,
         │     channel:  "email",
         │     template: "order-placed",
         │     data:     { order_id, display_id, email, currency_code,
         │                 total, items, shipping_address }
         │   })
         │     │
         │     ▼
         │   frisbiiLog("frisbii-order-status", "INFO",
         │              "Order confirmation email sent for order …")
         │
         └── NO (config.send_order_email === false)
               │
               ▼
             frisbiiLog("frisbii-order-status", "INFO",
                        "Order email skipped (send_order_email = false) …")
```

---

## 6. Notification Module Integration

**Key design points**:

- The notification module is resolved via `container.resolve("notification")`. This call is wrapped in `try/catch` — if the module is not registered in `medusa-config.ts`, `notificationService` is set to `null` and the email step is silently skipped (with a `warn` log).
- The **entire email block** is wrapped in its own `try/catch`. A delivery failure does **not** propagate to the order placement flow — the order is always created.
- Template name: **`"order-placed"`** — intentionally distinct from Medusa's built-in `"order-created-template"` to avoid silent duplicate emails if `configurableNotifications` is also active.
- Channel: `"email"`.

**Notification module requirement** (`medusa-config.ts`):

```ts
{
  resolve: "@medusajs/medusa/notification",
  options: {
    providers: [
      {
        resolve: "@medusajs/medusa/notification-local",  // or notification-sendgrid, etc.
        id: "local",
        options: { channels: ["email"] },
      },
    ],
  },
}
```

See [docs/SETUP_GUIDE.md Phase 9](../docs/SETUP_GUIDE.md) for full notification setup instructions.

---

## 7. Fail-Open Behaviour

The config lookup is wrapped in `try/catch`. If it fails for any reason, `config` is set to `null`.

| Scenario | `config` value | Email sent? |
|---|---|---|
| Config loaded successfully, `send_order_email = true` | valid object | ✅ Yes |
| Config loaded successfully, `send_order_email = false` | valid object | ❌ No (explicit suppress) |
| `listFrisbiiConfigEntries()` throws (DB error) | `null` | ✅ Yes (fail-open) |
| `entriesToFrisbiiConfig()` throws | `null` | ✅ Yes (fail-open) |

**Condition**: `if (config === null || config.send_order_email !== false)`

Rationale: failing to send a transactional order confirmation harms the customer (they don't know their order went through) more than sending it unexpectedly when the setting says not to.

---

## 8. Log Trail

### `send_order_email = true`, notification module present

```
INFO  [frisbii-order-status]  Order confirmation email sent for order ord_01...
      {"order_id":"ord_01..."}
```

### `send_order_email = false` (explicitly disabled)

```
INFO  [frisbii-order-status]  Order email skipped (send_order_email = false) for order ord_01...
      {"order_id":"ord_01..."}
```

### Notification module not configured

```
WARN  (Medusa logger)  Frisbii: Notification Module not configured — order email not sent for ord_01...
```

### Order has no email address

```
WARN  (Medusa logger)  Frisbii: order ord_01... has no email address — skipping notification
```

---

## 9. Relationship to `configurableNotifications`

Medusa's built-in `configurableNotifications` subscriber fires on `order.created` (not `order.placed`) and uses template `"order-created-template"` — a **different** template name. This means:

- **Frisbii-only stores**: configure the notification provider with only the `"order-placed"` template. `configurableNotifications` fires but the provider has no handler for `"order-created-template"` → fails silently. One email sent.
- **Mixed payment provider stores**: a hard-crash occurs if you try to override the built-in subscriber by its `subscriberId`. See [docs/SETUP_GUIDE.md Step 9.3](../docs/SETUP_GUIDE.md) and [ADR-0001](../docs/adr/0001-frisbii-owns-order-email.md) for the known limitation and workaround.

---

## 10. Files Involved

| File | Role |
|------|------|
| [src/subscribers/frisbii-order-placed.ts](../../src/subscribers/frisbii-order-placed.ts) | Core — reads config, resolves notification service, sends email |
| [src/modules/frisbii-data/config-helpers.ts](../../src/modules/frisbii-data/config-helpers.ts) | Config registry — `send_order_email` definition, `entriesToFrisbiiConfig()` |
| [src/modules/frisbii-data/types/common.ts](../../src/modules/frisbii-data/types/common.ts) | `FrisbiiConfigDTO.send_order_email: boolean` |
| [src/api/admin/frisbii/config/validators.ts](../../src/api/admin/frisbii/config/validators.ts) | Zod: `send_order_email: z.boolean().optional()` |
| [src/admin/routes/settings/frisbii/page.tsx](../../src/admin/routes/settings/frisbii/page.tsx) | Admin UI toggle in Payment Processing section |
| [src/utils/logger.ts](../../src/utils/logger.ts) | `frisbiiLog("frisbii-order-status", …)` |
| [docs/SETUP_GUIDE.md](../docs/SETUP_GUIDE.md) | Phase 9 — notification provider setup and mixed-provider limitation |
| [docs/adr/0001-frisbii-owns-order-email.md](../docs/adr/0001-frisbii-owns-order-email.md) | Decision record — Frisbii owns order email for Frisbii-paid orders |
| [plans/SEND_ORDER_EMAIL_PLAN.md](../../plans/SEND_ORDER_EMAIL_PLAN.md) | Full design plan with locked decisions |

---

## 11. Error Scenarios

### Notification module not registered in `medusa-config.ts`

**Cause**: Store operator did not add a notification provider.

**Handling**: `container.resolve("notification")` throws → caught → `notificationService = null` → `logger.warn(…)` → email skipped silently. Order placement proceeds normally.

### Notification provider delivery failure

**Cause**: SendGrid API error, invalid template ID, network error.

**Handling**: `notificationService.createNotifications()` throws → caught by outer `try/catch` → `logger.warn(…)` → email skipped. Order placement proceeds normally.

### Config read failure (fail-open)

**Cause**: Database unavailable or `frisbii_config_entry` table missing.

**Handling**: `listFrisbiiConfigEntries()` throws → caught → `config = null` → fail-open → email is sent (see Section 7).

### Order has no email address

**Cause**: Guest checkout without email, or data integrity issue.

**Handling**: `orderDetail.email` is falsy → `logger.warn(…)` → email skipped. Order placement proceeds normally.

---

## 12. Interaction with Auto-Capture

Both `send_order_email` and `auto_capture` logic live inside the same `frisbii-order-placed.ts` subscriber and share the same config lookup.

Execution order within the subscriber (after session linking):

1. Config lookup (shared by both features)
2. **Auto-capture block**: set `auto_capture_pending = true` if `config.auto_capture === true`
3. **Email block**: send via notification service if `config === null || config.send_order_email !== false`

Each block is independently wrapped in `try/catch` — a failure in auto-capture does not block the email, and vice versa.
