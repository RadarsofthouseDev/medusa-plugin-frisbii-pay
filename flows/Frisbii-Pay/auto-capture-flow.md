# Auto-Capture Flow

Frisbii Pay auto-capture automatically calls Medusa's `capturePaymentWorkflow` after an order is placed — no manual action required from the merchant.

> **Important design note**: Auto-capture is triggered by the `order.placed` Medusa event, **not** by the Reepay `invoice_authorized` webhook. A scheduled job running every 5 minutes handles the actual capture call. This design avoids a database deadlock that would occur if `capturePaymentWorkflow` were called inside the `order.placed` subscriber's database transaction.

---

## Trigger Path

```
Customer completes checkout
         │
         ▼
Medusa fires: order.placed event
         │
         ▼
frisbii-order-placed.ts subscriber
         │
         ├── Links frisbii session to order (charge_handle, payment_session_id)
         ├── Creates frisbii_payment_status record
         │
         ▼
config.auto_capture === true?
         │ YES
         ▼
frisbii_session updated:
  auto_capture_pending = true
  auto_capture_attempts = 0
  auto_capture_last_attempt_at = NULL
         │
         ▼
Subscriber returns — NO capture attempted here
(avoids DB deadlock: order.placed runs inside Medusa's
 order-creation transaction which holds a lock on the payment row)
```

---

## Capture Execution (Scheduled Job)

```
frisbii-auto-capture-retry job (cron: */5 * * * *)
         │
         ▼
config.auto_capture === true?
         │ NO → skip
         │ YES
         ▼
listFrisbiiSessions({ auto_capture_pending: true })
filter: attempts < 3
    AND (last_attempt_at IS NULL            ← first attempt: run immediately
         OR last_attempt_at < now - 5 min) ← retry: 5-min backoff
         │
         ▼  for each session
performAutoCapture(session, container, logger)
         │
         ┌────────────────┬──────────────────────────┐
         │ Success        │ Failure, attempts < 3     │ Failure, attempts >= 3
         ▼                ▼                           ▼
  pending = false   markAutoCapturePending        markAutoCaptureFailed
  (captured)        attempts + 1                  pending = false
                    last_attempt_at = now          ERROR log:
                    (re-queued for next run)       "manual capture required"
```

---

## `performAutoCapture` Detail

```
performAutoCapture(session, container, logger)
         │
         ▼
PAYMENT_MODULE.listPayments({ payment_session_id: session.payment_session_id })
         │
         ├── [] empty → throw AutoCaptureError(isRaceCondition=true)
         │
         ▼
payment = results[0]
         │
         ▼
MedusaWorkflow.getWorkflow("capture-payment-workflow").run({
  container,
  input: {
    payment_id: payment.id,
    amount: payment.authorized_amount,
  }
})
         │
         ├── throws → throw AutoCaptureError(isRaceCondition=false, originalError)
         │
         ▼
frisbiiData.updateFrisbiiSessions({
  id: session.id,
  auto_capture_pending: false,
})
log: "Auto-capture: successfully captured payment"
```

---

## Data Flow

### Session state transitions

| State | `auto_capture_pending` | `auto_capture_attempts` | `auto_capture_last_attempt_at` |
|-------|------------------------|-------------------------|-------------------------------|
| No auto-capture configured | `false` | `0` | `NULL` |
| order.placed fired, queued | `true` | `0` | `NULL` |
| Job ran, first attempt failed | `true` | `1` | `<timestamp>` |
| Job ran, second attempt failed | `true` | `2` | `<timestamp>` |
| Job ran, third attempt failed | `false` | `3` | `<timestamp>` |
| Successfully captured | `false` | `0`–`3` | any |

### Amount consistency

`performAutoCapture` fetches `payment.authorized_amount` (Medusa major units) from `IPaymentModuleService.listPayments()`.

This value is passed directly to `capturePaymentWorkflow({ payment_id, amount })`.

The workflow calls `FrisbiiPaymentProviderService.capturePayment()`, which calls `toMinorUnits()` before posting to the Reepay settle API. There is **no double conversion**.

### `initiatePayment` does NOT send `settle: true`

The Reepay checkout session is created without the `settle: true` flag. Capture always goes through `capturePayment()` → Reepay settle API. This prevents a double-settle conflict that occurred in earlier versions.

---

## Log Trail

A successful auto-capture produces three log entries in `var/log/frisbii/frisbii-capture-YYYY-MM-DD.log`:

```
INFO  Auto-capture: queued via order.placed (pending job)       ← subscriber
INFO  capturePayment: settled charge {charge_handle}            ← provider
INFO  Auto-capture: successfully captured payment               ← job
```

If a retry is needed:

```
WARN  Auto-capture: attempt 1 failed for session {id}, re-queued
...
INFO  Auto-capture: successfully captured payment               ← on next job run
```

If permanently failed:

```
ERROR Auto-capture permanently failed for session {id} (3 attempts). Manual capture required.
```

---

## Files Involved

| File | Role |
|------|------|
| [src/subscribers/frisbii-order-placed.ts](../src/subscribers/frisbii-order-placed.ts) | `order.placed` handler — sets `auto_capture_pending = true` |
| [src/jobs/frisbii-auto-capture.ts](../src/jobs/frisbii-auto-capture.ts) | Scheduled job — cron `*/5 * * * *`, executes actual capture |
| [src/utils/auto-capture.ts](../src/utils/auto-capture.ts) | Shared helpers — `performAutoCapture`, `markAutoCapturePending`, `markAutoCaptureFailed`, `AutoCaptureError`, `FrisbiiSessionRow` |
| [src/providers/frisbii/service.ts](../src/providers/frisbii/service.ts) | `capturePayment()` — calls Reepay settle API (no `settle:true` in `initiatePayment`) |
| [src/modules/frisbii-data/models/frisbii-session.ts](../src/modules/frisbii-data/models/frisbii-session.ts) | Session model — 3 retry fields: `auto_capture_pending`, `auto_capture_attempts`, `auto_capture_last_attempt_at` |
| [src/modules/frisbii-data/models/frisbii-config.ts](../src/modules/frisbii-data/models/frisbii-config.ts) | Config model — `auto_capture: boolean` toggle |
| [src/admin/routes/settings/frisbii/page.tsx](../src/admin/routes/settings/frisbii/page.tsx) | Admin settings UI — auto-capture toggle |

---

## Error Scenarios

### Medusa payment record not yet created (most common at first attempt)

**Cause:** `order.placed` fires while Medusa is still committing the payment record. When the job runs seconds later, `listPayments({ payment_session_id })` may return an empty array.

**Handling:** `AutoCaptureError(isRaceCondition=true)` is thrown. `markAutoCapturePending()` increments `attempts` and sets `last_attempt_at`. The retry job picks it up within 5 minutes by which point Medusa will have finished committing.

### Reepay settle API failure

**Cause:** Network error, Reepay outage, or the charge is already in a non-capturable state.

**Handling:** `capturePaymentWorkflow` throws. `AutoCaptureError(isRaceCondition=false)` is thrown. Session is re-queued. Retry job retries up to 3 total attempts.

### Max retries exceeded

**Cause:** 3 consecutive failures over ~15 minutes.

**Handling:** `markAutoCaptureFailed` sets `auto_capture_pending=false` to stop further retries and writes an `ERROR` log entry with the charge handle and `payment_session_id`. The merchant must capture manually from the Medusa admin or the Reepay/Billwerk+ dashboard.

### `auto_capture = false` (default)

No pending flag is set. The merchant captures manually via Medusa admin. Standard flow.

---

## Why NOT trigger from the Reepay webhook?

The `invoice_authorized` Reepay webhook was previously used as the trigger. This was removed for two reasons:

1. **Webhook timing**: The webhook arrives before Medusa finishes its payment-authorize workflow. `listPayments()` returned empty, requiring a retry mechanism anyway.
2. **Redundancy**: Medusa's own `order.placed` event fires reliably and deterministically. The order is guaranteed to exist at that point. There is no need to rely on an external HTTP callback.

The webhook handler (`src/api/webhooks/frisbii/route.ts`) no longer calls `performAutoCapture`.

---

## Configuration

Auto-capture is opt-in. Set in the Frisbii admin settings (`/app/settings/frisbii`):

```
Auto-Capture: [ OFF ] → [ ON ]
```

Stored in `frisbii_config.auto_capture`. Read by the `order.placed` subscriber (to decide whether to set the pending flag) and at each scheduled job invocation (to decide whether to process the queue). Config is cached for 30 seconds in the provider service.
