# Auto-Cancel Unpaid Orders — Feature Flow & File Reference

> **Purpose**: This document maps every execution path of the Auto-Cancel feature so that any developer can quickly understand, trace, and debug order cancellation without reading every source file.

---

## 1. What the Feature Does

When a customer starts checkout through Frisbii Pay but never completes payment (abandons the widget, payment is declined, session expires), the Medusa order stays in a **pending payment** state indefinitely.

The Auto-Cancel feature solves this through two independent cancellation paths:

| Path | Trigger | Guard |
|------|---------|-------|
| **Scheduled job** | Cron `*/5 * * * *` — checks all sessions older than `auto_cancel_timeout` minutes | `auto_cancel_enabled = true` in config; Medusa order must be unpaid |
| **Reepay webhook** | `invoice_cancelled` event from Reepay | Order must not already be cancelled in Medusa |

Both paths perform the same actions for a cancellable order:
1. Cancel the Reepay charge via `POST /v1/charge/{handle}/cancel` (job path only, if charge is `created` or `authorized`)
2. Cancel the Medusa order via `cancelOrderWorkflow`
3. Update `frisbii_payment_status.status = "cancelled"`

| `auto_cancel_enabled` | Behaviour |
|-----------------------|-----------|
| `false` (default) | Scheduled job exits immediately; orders are never auto-cancelled by the job |
| `true` | Job cancels orders whose sessions are older than `auto_cancel_timeout` minutes and are still unpaid |

The Reepay webhook path (`invoice_cancelled`) always cancels the Medusa order regardless of the `auto_cancel_enabled` setting — it is Reepay confirming that a charge has been voided on their side.

---

## 2. Related Files at a Glance

```
src/
├── modules/frisbii-data/
│   ├── config-helpers.ts          # auto_cancel_enabled, auto_cancel_timeout in CONFIG_KEY_DEFINITIONS
│   └── types/common.ts            # FrisbiiConfigDTO.auto_cancel_enabled / auto_cancel_timeout fields
│
├── api/
│   ├── admin/frisbii/config/
│   │   ├── route.ts               # GET + POST /admin/frisbii/config
│   │   └── validators.ts          # Zod: auto_cancel_enabled: z.boolean(), auto_cancel_timeout: z.number()
│   └── webhooks/frisbii/
│       └── route.ts               # invoice_cancelled branch → cancelOrderWorkflow
│
├── jobs/
│   └── frisbii-auto-cancel.ts     # Core — scheduled job, cron */5 * * * *
│
└── admin/
    └── routes/settings/frisbii/
        └── page.tsx               # Admin UI — "Auto-Cancel Unpaid Orders" section
```

---

## 3. Data Model

**File**: `src/modules/frisbii-data/config-helpers.ts`

```typescript
auto_cancel_enabled: { value_type: "boolean", default: false }
auto_cancel_timeout: { value_type: "number",  default: 30 }
```

**File**: `src/modules/frisbii-data/types/common.ts`

```typescript
auto_cancel_enabled: boolean
auto_cancel_timeout: number   // minutes
```

Both stored in the `frisbii_config_entry` PostgreSQL key-value table with `config_id = "default"`.

---

## 4. Execution Flows

### Flow A — Scheduled Job (Medusa-initiated cancel)

> **Trigger**: Cron scheduler (`*/5 * * * *`) executes `frisbiiAutoCancel()` in `src/jobs/frisbii-auto-cancel.ts`

```mermaid
flowchart TD
    A[Cron: frisbii-auto-cancel-unpaid] --> B[Read frisbii config]
    B --> C{auto_cancel_enabled?}
    C -- false --> Z[Return — no action]
    C -- true --> D[Compute cutoffDate = now − timeout_minutes]
    D --> E[listFrisbiiSessions\nFilter: order_id NOT NULL\nAND created_at < cutoffDate]
    E --> F{Any sessions?}
    F -- none --> Z
    F -- yes --> G[Resolve cancelOrderWorkflow]
    G --> H{Workflow registered?}
    H -- no --> ERR[Log error — return]
    H -- yes --> I[For each expired session...]

    I --> J[retrieveOrder from Medusa]
    J --> K{Order found?}
    K -- no --> SKIP[Log warn — skip]
    K -- yes --> L{order.status =\ncancelled OR\npayment_status = paid?}
    L -- yes --> SKIP
    L -- no --> M[GET /v1/charge/handle\nCheck Reepay state]
    M --> N{chargeState?}
    N -- settled --> WARN[Log warn — skip\ndo NOT cancel]
    N -- created / authorized --> O[POST /v1/charge/handle/cancel]
    O --> P{API call ok?}
    P -- no --> SKIP2[Log warn — skip]
    P -- yes --> Q[cancelOrderWorkflow]
    N -- cancelled / null --> Q
    Q --> R[updateFrisbiiPaymentStatuses\nstatus = cancelled]
    R --> S[Log cancellation]
    S --> I
```

**Step-by-step:**

1. `frisbiiAutoCancel()` resolves `logger` and `frisbiiData` from the container.
2. Reads config via `listFrisbiiConfigEntries → entriesToFrisbiiConfig`. Returns if `auto_cancel_enabled = false`.
3. Computes `cutoffDate = Date.now() - (auto_cancel_timeout * 60_000)`.
4. Calls `listFrisbiiSessions({})` and filters in-memory: `order_id !== null AND created_at < cutoffDate`.
5. Looks up `cancelOrderWorkflow` via `MedusaWorkflow.getWorkflow("cancel-order")`. Aborts if not registered.
6. For each expired session:
   - `retrieveOrder(session.order_id)` — skips if order not found.
   - Skips if `order.status === "cancelled"` or `order.payment_status` is `"paid"` / `"captured"` / `"cancelled"`.
   - `GET /v1/charge/{charge_handle}` — reads charge state from Reepay.
   - If `settled` → logs a warning and skips (charge already paid — do not cancel the order).
   - If `created` or `authorized` → calls `POST /v1/charge/{handle}/cancel`. Skips if that API call fails.
   - If `cancelled` or unreachable → proceeds to Medusa cancel without calling the cancel API.
   - Calls `cancelOrderWorkflow({ order_id, no_notification: false })`.
   - Updates `frisbii_payment_status.status = "cancelled"`.
   - Logs result to both Medusa logger and `frisbii-cancel` log file.
7. Each session is wrapped in its own `try/catch` — one failure never blocks other sessions.

---

### Flow B — Webhook-Driven Cancel (`invoice_cancelled`)

> **Trigger**: Reepay fires an `invoice_cancelled` webhook (charge expired, voided from Reepay admin dashboard, or payment link abandoned)

```mermaid
sequenceDiagram
    participant Reepay as Reepay Platform
    participant WH as POST /webhooks/frisbii
    participant DB as frisbiiData module
    participant OrderSvc as IOrderModuleService
    participant CancelWF as cancelOrderWorkflow

    Reepay->>WH: POST { event_type: "invoice_cancelled", invoice, signature }
    WH->>WH: HMAC-SHA256 signature verification (existing)
    WH->>DB: listFrisbiiSessions({ charge_handle: invoice })
    DB-->>WH: session (or empty)
    alt No session found
        WH-->>Reepay: 200 OK (log warn)
    end
    WH->>DB: listFrisbiiPaymentStatuses({ order_id })
    WH->>DB: updateFrisbiiPaymentStatuses → status: "cancelled"
    alt session.order_id is null
        WH-->>Reepay: 200 OK (cart-stage abandonment, no order to cancel)
    else session.order_id exists
        WH->>OrderSvc: retrieveOrder(order_id, select: ["id","status"])
        OrderSvc-->>WH: order
        alt order.status = "cancelled"
            WH-->>Reepay: 200 OK (already cancelled, idempotent)
        else order is active
            WH->>CancelWF: cancelOrderWorkflow({ order_id, no_notification: false })
            CancelWF-->>WH: result / errors
            WH->>WH: log result
            WH-->>Reepay: 200 OK
        end
    end
```

**Step-by-step:**

1. `invoice_cancelled` arrives in the webhook handler in `src/api/webhooks/frisbii/route.ts`.
2. HMAC signature verification is performed (common to all webhook events).
3. Session is looked up by `charge_handle` (common to all webhook events).
4. `frisbii_payment_status` is updated to `status = "cancelled"` (existing logic).
5. **New logic**: if `session.order_id` is set, the handler:
   - Resolves `cancelOrderWorkflow = MedusaWorkflow.getWorkflow("cancel-order")`.
   - Calls `retrieveOrder(session.order_id, { select: ["id","status"] })` via the order module service.
   - If `order.status !== "cancelled"`: runs `cancelOrderWorkflow({ order_id, no_notification: false })`.
   - Logs errors as `WARN`/`ERROR` — they do **not** affect the `200 OK` response.
6. Always returns `200 OK` to Reepay. A non-200 would cause Reepay to re-deliver the webhook, leading to duplicate cancel attempts.

> **Important**: The webhook cancel path does **not** call `POST /v1/charge/{handle}/cancel` on Reepay — the event already confirms that the charge is cancelled on Reepay's side.

---

## 5. Key Constraints & Safety Rules

| Rule | Reason |
|------|--------|
| Job only runs outside DB transactions | `cancelOrderWorkflow` requires an exclusive lock on the `payment` row — it would deadlock if called inside any active transaction |
| Settled charges are skipped without cancelling the Medusa order | A `settled` charge means the customer paid; cancelling the order in that case would lose the payment |
| Webhook always returns `200` even on cancel error | A non-200 causes Reepay to retry delivery, leading to duplicate cancel attempts |
| Job respects `auto_cancel_enabled` flag; webhook path does not | The webhook fires because Reepay has already voided the charge — it is informational, not optional |
| Job checks Medusa order `payment_status` before acting | Prevents race condition where customer pays between the session age check and the workflow call |

---

## 6. Logging

Both paths write to the `frisbii-cancel` log source (daily-rotating file: `var/log/frisbii/frisbii-cancel-YYYY-MM-DD.log`).

The webhook path also writes to `frisbii-webhook`.

| Event | Level | Path |
|-------|-------|------|
| Order cancelled successfully | `INFO` | Job |
| Charge settled — skipping | `WARN` | Job |
| Reepay API cancel failed | `WARN` | Job |
| Order not found in Medusa | `WARN` | Job |
| Session processing error | `ERROR` | Job |
| Order cancelled via webhook | `INFO` | Webhook |
| Order cancel failed in webhook | `ERROR` | Webhook |

---

## 7. Admin Settings UI

Location: **Admin → Settings → Frisbii Pay → Auto-Cancel Unpaid Orders**

| Setting | Control | Behaviour |
|---------|---------|-----------|
| Enable Auto-Cancel | Toggle (Switch) | When `off`: job exits immediately on every run. When `on`: job scans for expired unpaid sessions. |
| Timeout (minutes) | Number input | Visible only when Enable Auto-Cancel is `on`. Default 30. Minimum value enforced by Zod validator. |
