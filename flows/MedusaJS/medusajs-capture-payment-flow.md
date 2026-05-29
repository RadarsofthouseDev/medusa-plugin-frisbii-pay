# Capture Payment Flow — MedusaJS v2 Framework Deep Dive

> **Purpose**: Provide developers and AI assistants with a complete, detailed reference of how "Capture Payment" works inside MedusaJS v2. This document covers the entire chain from the Admin UI button click (or webhook/job trigger) all the way down to the third-party payment provider call and the resulting database state changes.

---

## Table of Contents

1. [Overview](#overview)
2. [Trigger Points](#trigger-points)
3. [capturePaymentWorkflow — The Orchestrator](#capturepaymentworkflow--the-orchestrator)
4. [capturePaymentStep — The Step](#capturepaymentstep--the-step)
5. [PaymentModuleService.capturePayment() — Module Layer](#paymentmoduleservicecapturepayment--module-layer)
6. [capturePayment_() — Validation & Capture Record Creation](#capturepayment_--validation--capture-record-creation)
7. [capturePaymentFromProvider_() — Provider Call](#capturepaymentfromprovider_--provider-call)
8. [AbstractPaymentProvider.capturePayment() — Provider Contract](#abstractpaymentprovidercapturepayment--provider-contract)
9. [Order Transaction Recording](#order-transaction-recording)
10. [Payment Collection Status Update](#payment-collection-status-update)
11. [Event Emission](#event-emission)
12. [Webhook-Triggered Capture (processPaymentWorkflow)](#webhook-triggered-capture-processpaymentworkflow)
13. [Auto-Capture During Authorization](#auto-capture-during-authorization)
14. [Data Model & Database Tables](#data-model--database-tables)
15. [Type Definitions Reference](#type-definitions-reference)
16. [Key Behavioral Rules](#key-behavioral-rules)
17. [Sequence Diagram](#sequence-diagram)
18. [File Index](#file-index)

---

## Overview

In MedusaJS v2, **capturing a payment** is the process of actually collecting the previously authorized funds from the customer's payment method. The payment lifecycle is:

```
Initiate → Authorize → **Capture** → (optional) Refund
```

**Key concepts:**
- A `PaymentSession` is created during checkout (initiate).
- When the session is authorized, a `Payment` record is created.
- Capturing creates a `Capture` record associated with the `Payment`.
- A payment can be partially captured (multiple captures) or fully captured in one go.
- Once fully captured, `Payment.captured_at` is set.
- The `PaymentCollection` status updates to `COMPLETED` when total captured >= total authorized.

---

## Trigger Points

There are **three** ways a capture can be triggered:

### 1. Admin UI — Manual Capture (Most Common)

The admin clicks the "Capture payment" button in the Order details page.

- **API Route**: `POST /admin/payments/:id/capture`
- **File**: `@medusajs/medusa/dist/api/admin/payments/[id]/capture/route.js`
- **Middleware**: Validates body with `AdminCreatePaymentCapture` Zod schema, requires admin authentication
- **Input**: `{ amount?: number }` — if `amount` is omitted, the full remaining amount is captured

### 2. Webhook Event — Provider-Initiated Capture

When the payment provider sends a webhook indicating the payment was captured externally (e.g., auto-capture by the provider):

- **Webhook Route**: `POST /hooks/payment/:provider`
- Emits `payment.webhook_received` event with a delay (default 5000ms)
- Subscriber `payment-webhook.js` calls `getWebhookActionAndData()` on the payment module
- If the action is `PaymentActions.SUCCESSFUL` (value: `"captured"`), the `processPaymentWorkflow` runs `capturePaymentWorkflow` as a sub-step

### 3. Programmatic — Job or Custom Workflow

Any code with access to the Medusa container can invoke the workflow directly:

```typescript
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"

const { result } = await capturePaymentWorkflow(container).run({
  input: {
    payment_id: "pay_123",
    amount: 2500, // optional
    captured_by: "user_abc", // optional
  }
})
```

---

## capturePaymentWorkflow — The Orchestrator

**Workflow ID**: `"capture-payment-workflow"`

**File**: `@medusajs/core-flows/src/payment/workflows/capture-payment.ts`  
**Compiled**: `@medusajs/core-flows/dist/payment/workflows/capture-payment.js`

**Source Code (decompiled)**:

```typescript
export const capturePaymentWorkflowId = "capture-payment-workflow"

export const capturePaymentWorkflow = createWorkflow(
  capturePaymentWorkflowId,
  (input: CapturePaymentWorkflowInput) => {
    // Step 1: Capture the payment (calls provider)
    const payment = capturePaymentStep(input)

    // Step 2: Query the order linked to this payment
    const orderPayment = useRemoteQueryStep({
      entry_point: "order_payment_collection",
      fields: ["order.id"],
      variables: { payment_collection_id: payment.payment_collection_id },
      list: false,
    })

    // Step 3: If order exists, add an order transaction
    when({ orderPayment }, ({ orderPayment }) => {
      return !!orderPayment?.order?.id
    }).then(() => {
      const orderTransactionData = transform(
        { input, payment, orderPayment },
        ({ input, payment, orderPayment }) => {
          return payment.captures?.map((capture) => ({
            order_id: orderPayment.order.id,
            amount: input.amount ?? capture.raw_amount ?? capture.amount,
            currency_code: payment.currency_code,
            reference_id: capture.id,
            reference: "capture",
          }))
        }
      )
      addOrderTransactionStep(orderTransactionData)
    })

    // Step 4: Emit payment.captured event
    emitEventStep({
      eventName: PaymentEvents.CAPTURED, // "payment.captured"
      data: { id: payment.id },
    })

    return new WorkflowResponse(payment)
  }
)
```

### Workflow Steps (in order):

| # | Step | Purpose |
|---|------|---------|
| 1 | `capturePaymentStep` | Calls payment module's `capturePayment()` method |
| 2 | `useRemoteQueryStep` | Queries for the order linked to this payment's collection |
| 3 | `addOrderTransactionStep` | (conditional) Records the capture as an order transaction |
| 4 | `emitEventStep` | Emits `payment.captured` event for subscribers |

### Input Type:

```typescript
type CapturePaymentWorkflowInput = {
  payment_id: string      // Required - the payment to capture
  captured_by?: string    // Optional - user ID who initiated capture
  amount?: BigNumberInput // Optional - amount to capture (defaults to full)
}
```

### Output Type:

Returns `PaymentDTO` — the full payment object after capture.

---

## capturePaymentStep — The Step

**Step ID**: `"capture-payment-step"`

**File**: `@medusajs/core-flows/dist/payment/steps/capture-payment.js`

```typescript
export const capturePaymentStep = createStep(
  capturePaymentStepId,
  async (input, { container }) => {
    const paymentModule = container.resolve(Modules.PAYMENT)
    const payment = await paymentModule.capturePayment(input)
    return new StepResponse(payment)
  }
  // NO COMPENSATION — captures cannot be automatically rolled back
  // because actual funds have been taken. Refund must be manual.
)
```

**Critical Design Decision**: This step has **no compensation function**. Once funds are captured from the customer, they cannot be automatically reversed. If a later step in the workflow fails, the capture remains — the operator must manually refund if needed.

---

## PaymentModuleService.capturePayment() — Module Layer

**File**: `@medusajs/payment/dist/services/payment-module.js`

This is the main service method that orchestrates the capture at the module level:

```typescript
async capturePayment(data: CreateCaptureDTO, sharedContext = {}) {
  let { is_captured, ...data_ } = data

  // 1. Retrieve the payment with its existing captures
  const payment = await this.paymentService_.retrieve(data_.payment_id, {
    select: [
      "id", "data", "provider_id", "payment_collection_id",
      "amount", "raw_amount", "currency_code", "captured_at", "canceled_at"
    ],
    relations: ["captures.raw_amount"],
  }, sharedContext)

  // 2. Check if already auto-captured
  let isCaptured = is_captured
  if (!isCaptured) {
    const isAutoCaptured = !!payment?.captured_at
    isCaptured = isAutoCaptured
  }

  // 3. Create the capture record (validation + DB insert)
  const { isFullyCaptured, capture } = await this.capturePayment_(
    data_, payment, sharedContext
  )

  // 4. Call the third-party provider (unless already captured)
  try {
    await this.capturePaymentFromProvider_(
      payment, capture, { isFullyCaptured, isCaptured }, sharedContext
    )
  } catch (error) {
    // If provider call fails, delete the capture record
    if (capture?.id) {
      await super.deleteCaptures({ id: capture.id }, sharedContext)
    }
    throw error
  }

  // 5. Update the payment collection status
  await this.maybeUpdatePaymentCollection_(
    payment.payment_collection_id, sharedContext
  )

  return await this.baseRepository_.serialize(payment)
}
```

### Key Behavior:
- If the provider call fails, the capture record is **rolled back** (deleted)
- The `is_captured` flag signals auto-capture scenarios (e.g., provider already settled the charge)
- After successful capture, the payment collection status is recalculated

---

## capturePayment_() — Validation & Capture Record Creation

**File**: `@medusajs/payment/dist/services/payment-module.js` (private method)

```typescript
async capturePayment_(data, payment, sharedContext = {}) {
  // Guard: payment already canceled
  if (payment.canceled_at) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `The payment: ${payment.id} has been canceled.`
    )
  }

  // Guard: payment already fully captured (idempotent)
  if (payment.captured_at) {
    return { isFullyCaptured: true }
  }

  // Default to full amount if no custom amount specified
  if (!data.amount) {
    data.amount = payment.amount
  }

  // Calculate how much has already been captured
  const capturedAmount = payment.captures.reduce(
    (acc, next) => MathBN.add(acc, next.raw_amount),
    MathBN.convert(0)
  )

  const authorizedAmount = new BigNumber(payment.raw_amount)
  const newCaptureAmount = new BigNumber(data.amount)
  const remainingToCapture = MathBN.sub(authorizedAmount, capturedAmount)

  // Guard: cannot capture more than remaining
  if (MathBN.gt(
    this.roundToCurrencyPrecision(newCaptureAmount, payment.currency_code),
    this.roundToCurrencyPrecision(remainingToCapture, payment.currency_code)
  )) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `You cannot capture more than the authorized amount substracted by what is already captured.`
    )
  }

  // Determine if this capture completes the full authorized amount
  const totalCaptured = MathBN.add(capturedAmount, newCaptureAmount)
  const isFullyCaptured = MathBN.gte(
    this.roundToCurrencyPrecision(totalCaptured, payment.currency_code),
    this.roundToCurrencyPrecision(authorizedAmount, payment.currency_code)
  )

  // Create the capture record in database
  const capture = await this.captureService_.create({
    payment: data.payment_id,
    amount: data.amount,
    captured_by: data.captured_by,
  }, sharedContext)

  return { isFullyCaptured, capture }
}
```

### Validation Rules:
1. **Canceled payments** cannot be captured → throws `INVALID_DATA`
2. **Already fully captured** payments return early (idempotent) → `{ isFullyCaptured: true }`
3. **Capture amount** must not exceed `authorizedAmount - alreadyCaptured`
4. **Currency precision** is respected using `roundToCurrencyPrecision()`

### Currency Precision:
The `roundToCurrencyPrecision()` method uses `Intl.NumberFormat` to determine the decimal places for a currency:
- EUR → 2 decimal places (€25.00)
- JPY → 0 decimal places (¥2500)
- Unknown currencies → keep full precision

---

## capturePaymentFromProvider_() — Provider Call

**File**: `@medusajs/payment/dist/services/payment-module.js` (private method)

```typescript
async capturePaymentFromProvider_(payment, capture, options = {}, sharedContext = {}) {
  if (!options.isCaptured) {
    // Normal flow: call the provider to capture
    const paymentData = await this.paymentProviderService_.capturePayment(
      payment.provider_id,
      {
        data: payment.data,
        context: {
          idempotency_key: capture?.id, // capture ID used for idempotency
        },
      }
    )

    // Update payment with new data from provider + set captured_at if fully captured
    await this.paymentService_.update({
      id: payment.id,
      data: paymentData.data,
      captured_at: options.isFullyCaptured ? new Date() : undefined,
    }, sharedContext)
  } else if (options.isFullyCaptured && !payment.captured_at) {
    // Auto-capture flow: provider already captured, just update the timestamp
    await this.paymentService_.update({
      id: payment.id,
      captured_at: new Date(),
    }, sharedContext)
  }

  return payment
}
```

### Two Execution Paths:

| Scenario | `isCaptured` | Action |
|----------|-------------|--------|
| **Normal capture** (admin button, job) | `false` | Calls provider's `capturePayment()`, updates payment `data` + `captured_at` |
| **Auto-capture** (provider already settled) | `true` | Only updates `captured_at` timestamp, does NOT call provider again |

### Idempotency:
The `capture.id` (e.g., `capt_abc123`) is passed as `idempotency_key` in the context. This allows providers to deduplicate capture requests.

---

## AbstractPaymentProvider.capturePayment() — Provider Contract

**File**: `@medusajs/utils/dist/payment/abstract-payment-provider.d.ts`

This is the abstract method that every payment provider must implement:

```typescript
abstract capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput>
```

### Input (`CapturePaymentInput`):

```typescript
interface CapturePaymentInput {
  // Data stored in Payment.data (set during authorization)
  data?: Record<string, unknown>
  // Context with idempotency key and other metadata
  context?: {
    idempotency_key?: string
    // ... other fields from PaymentProviderContext
  }
}
```

### Output (`CapturePaymentOutput`):

```typescript
interface CapturePaymentOutput {
  // Data to store back in Payment.data
  data?: Record<string, unknown>
}
```

### Example — Stripe Implementation:

```typescript
async capturePayment({ data, context }) {
  const id = data?.id  // Stripe PaymentIntent ID from authorization
  try {
    const intent = await this.stripe_.paymentIntents.capture(id, {
      idempotencyKey: context?.idempotency_key,
    })
    return { data: intent }
  } catch (error) {
    if (error.code === "payment_intent_unexpected_state") {
      if (error.payment_intent?.status === "succeeded") {
        return { data: error.payment_intent }  // Already captured
      }
    }
    throw this.buildError("An error occurred in capturePayment", error)
  }
}
```

### Provider Contract Rules:
1. **Return `{ data }` on success** — the returned `data` replaces `Payment.data` in the DB
2. **Throw on failure** — exceptions propagate up and the capture record is deleted
3. **Handle idempotency** — use `context.idempotency_key` if the provider supports it
4. **Handle already-captured** — if the payment is already captured at the provider, return success (don't throw)

---

## Order Transaction Recording

**Step**: `addOrderTransactionStep` (Step ID: `"add-order-transaction"`)

**File**: `@medusajs/core-flows/dist/order/steps/add-order-transaction.js`

After a successful capture, the workflow queries for the associated order (via `order_payment_collection` link) and records an order transaction:

```typescript
{
  order_id: orderPayment.order.id,
  amount: input.amount ?? capture.raw_amount ?? capture.amount,
  currency_code: payment.currency_code,
  reference_id: capture.id,  // Links back to the Capture record
  reference: "capture",      // Transaction type identifier
}
```

### Key Details:
- This step is **conditional** — only runs if an order is linked to the payment collection
- Uses deduplication: checks existing transactions before creating to prevent duplicates
- Has a **compensation** function that deletes the created transactions on rollback
- The `reference: "capture"` distinguishes it from `"refund"` transactions

---

## Payment Collection Status Update

**Method**: `maybeUpdatePaymentCollection_()`

**File**: `@medusajs/payment/dist/services/payment-module.js`

After every capture (and refund), the payment collection status is recalculated:

```typescript
async maybeUpdatePaymentCollection_(paymentCollectionId, sharedContext) {
  // Load collection with all sessions, captures, and refunds
  const paymentCollection = await this.paymentCollectionService_.retrieve(...)

  // Calculate totals
  let authorizedAmount = 0   // Sum of all authorized sessions
  let capturedAmount = 0     // Sum of all captures across all payments
  let refundedAmount = 0     // Sum of all refunds across all payments

  // Determine new status
  let status = "awaiting"
  if (authorizedAmount > 0) {
    status = authorizedAmount >= collectionAmount
      ? "authorized"
      : "partially_authorized"
  }
  if (capturedAmount >= collectionAmount) {
    status = "completed"
    completedAt = new Date()
  }

  // Update the collection
  await this.paymentCollectionService_.update({
    id: paymentCollectionId,
    status,
    authorized_amount: authorizedAmount,
    captured_amount: capturedAmount,
    refunded_amount: refundedAmount,
    completed_at: completedAt,
  })
}
```

### Status Transitions:

| Status | Condition |
|--------|-----------|
| `NOT_PAID` | No payment sessions |
| `AWAITING` | Sessions exist but none authorized |
| `PARTIALLY_AUTHORIZED` | Some amount authorized but less than total |
| `AUTHORIZED` | Full amount authorized |
| `COMPLETED` | Captured amount >= collection amount |

---

## Event Emission

After successful capture, the workflow emits:

```typescript
emitEventStep({
  eventName: "payment.captured",
  data: { id: payment.id }
})
```

**Important**: The `emitEventStep` only actually emits **after the entire workflow completes successfully**. If any subsequent step fails and the workflow rolls back, the event is never emitted.

### Event Payload:
```typescript
{
  id: string  // The Payment record ID (e.g., "pay_abc123")
}
```

### Subscribers Listening:
- Custom subscribers can listen to `"payment.captured"` to trigger post-capture logic (e.g., update order status, send notification, etc.)

---

## Webhook-Triggered Capture (processPaymentWorkflow)

**Workflow ID**: `"process-payment-workflow"`

**File**: `@medusajs/core-flows/dist/payment/workflows/process-payment.js`

### Full Flow:

```
Payment Provider (e.g., Reepay) sends webhook
  → POST /hooks/payment/:provider (Medusa webhook route)
    → Emits "payment.webhook_received" event (delayed 5s, 3 retries)
      → payment-webhook subscriber handles event
        → Calls paymentModule.getWebhookActionAndData(event)
          → Provider's getWebhookActionAndData() interprets webhook
            → Returns { action: "captured", data: { session_id, amount } }
        → Runs processPaymentWorkflow with the result
```

### processPaymentWorkflow Logic for Capture:

```typescript
// When action is SUCCESSFUL ("captured") AND payment already exists
when(input.action === "captured" && paymentData.data.length > 0)
  → capturePaymentWorkflow.runAsStep({
      input: {
        payment_id: paymentData.data[0].id,
        amount: input.data?.amount,
      }
    })

// When action is SUCCESSFUL ("captured") AND no payment exists (auto-capture during auth)
when(input.action === "captured" && paymentData.data.length === 0)
  → authorizePaymentSessionStep(...)  // Creates the Payment record first
  → capturePaymentWorkflow.runAsStep({
      input: {
        payment_id: payment.id,
        amount: input.data?.amount,
      }
    })
```

### Webhook Delay & Retries:
- **Default delay**: 5000ms (configurable via `options.webhook_delay`)
- **Default retries**: 3 (configurable via `options.webhook_retries`)
- This delay prevents race conditions with the checkout flow

---

## Auto-Capture During Authorization

When a payment provider returns `status = "captured"` during the `authorizePayment()` call, Medusa handles it as auto-capture:

**File**: `@medusajs/payment/dist/services/payment-module.js` — `authorizePaymentSession_()`

```typescript
async authorizePaymentSession_(session, data, status, sharedContext) {
  let isCaptured = false

  // If provider says "captured" instead of "authorized"
  if (status === PaymentSessionStatus.CAPTURED) {
    status = PaymentSessionStatus.AUTHORIZED  // Normalize to AUTHORIZED
    isCaptured = true                          // Flag for auto-capture
  }

  // Create the Payment record
  const payment = await this.paymentService_.create({...})

  // If auto-captured, immediately create a capture record
  if (isCaptured) {
    await this.capturePayment({
      payment_id: payment.id,
      amount: session.amount,
      is_captured: isCaptured,  // Signals: don't call provider again
    })
  }

  return payment
}
```

### Important: `is_captured` flag
When `is_captured = true` is passed to `capturePayment()`:
- The capture **record** is created in the database
- The provider is **NOT** called again (since it already captured the funds)
- Only `captured_at` timestamp is set on the Payment record

---

## Data Model & Database Tables

### Payment (table: `payment`)

| Column | Type | Description |
|--------|------|-------------|
| `id` | `varchar` | Primary key, prefix `pay_` |
| `amount` | `numeric` | Authorized amount (major units in Medusa v2) |
| `currency_code` | `varchar(3)` | ISO currency code |
| `provider_id` | `varchar` | e.g., `pp_frisbii-Payment_frisbii-Payment` |
| `data` | `jsonb` | Provider-specific data (updated after capture) |
| `captured_at` | `timestamp` | Set when fully captured, `NULL` otherwise |
| `canceled_at` | `timestamp` | Set if payment was canceled |
| `payment_collection_id` | `varchar` | FK to payment_collection |
| `payment_session_id` | `varchar` | FK to payment_session |

### Capture (table: `capture`)

| Column | Type | Description |
|--------|------|-------------|
| `id` | `varchar` | Primary key, prefix `capt_` |
| `amount` | `numeric` | Captured amount |
| `payment_id` | `varchar` | FK to payment |
| `metadata` | `jsonb` | Optional metadata |
| `created_by` | `varchar` | User ID who triggered capture |
| `created_at` | `timestamp` | Auto-set |

### PaymentCollection (table: `payment_collection`)

| Column | Type | Description |
|--------|------|-------------|
| `id` | `varchar` | Primary key, prefix `paycol_` |
| `status` | `varchar` | One of: `not_paid`, `awaiting`, `authorized`, `partially_authorized`, `completed` |
| `amount` | `numeric` | Total amount for this collection |
| `authorized_amount` | `numeric` | Sum of authorized sessions |
| `captured_amount` | `numeric` | Sum of all captures |
| `refunded_amount` | `numeric` | Sum of all refunds |
| `completed_at` | `timestamp` | Set when status becomes `completed` |

### Relationships:

```
PaymentCollection (1) ──→ (many) PaymentSession
PaymentCollection (1) ──→ (many) Payment
Payment (1) ──→ (many) Capture
Payment (1) ──→ (many) Refund
Payment (1) ←── (1) PaymentSession
Order ←──link──→ PaymentCollection (via order_payment_collection)
Cart ←──link──→ PaymentCollection (via cart_payment_collection)
```

---

## Type Definitions Reference

### CapturePaymentWorkflowInput
```typescript
type CapturePaymentWorkflowInput = {
  payment_id: string
  captured_by?: string
  amount?: BigNumberInput
}
```

### CreateCaptureDTO (Payment Module input)
```typescript
interface CreateCaptureDTO {
  amount?: BigNumberInput
  payment_id: string
  captured_by?: string
  is_captured?: boolean  // Internal flag for auto-capture
}
```

### CapturePaymentInput (Provider input)
```typescript
interface CapturePaymentInput {
  data?: Record<string, unknown>    // From Payment.data
  context?: {
    idempotency_key?: string         // = Capture record ID
    // ... PaymentProviderContext
  }
}
```

### CapturePaymentOutput (Provider output)
```typescript
interface CapturePaymentOutput {
  data?: Record<string, unknown>    // Stored back to Payment.data
}
```

### CaptureDTO (Returned capture record)
```typescript
interface CaptureDTO {
  id: string
  amount: BigNumberValue
  raw_amount?: BigNumberValue
  created_at: Date
  created_by?: string
  payment: PaymentDTO
}
```

### PaymentActions (Webhook action constants)
```typescript
enum PaymentActions {
  AUTHORIZED = "authorized"
  SUCCESSFUL = "captured"    // ← This is the capture action
  FAILED = "failed"
  PENDING = "pending"
  REQUIRES_MORE = "requires_more"
  CANCELED = "canceled"
  NOT_SUPPORTED = "not_supported"
}
```

### PaymentEvents (Event constants)
```typescript
const PaymentEvents = {
  CAPTURED: "payment.captured",
  REFUNDED: "payment.refunded",
}
```

---

## Key Behavioral Rules

### 1. No Automatic Rollback on Capture

Once `capturePaymentStep` succeeds, there is **no compensation**. The step's comment explains:
> "We don't want to compensate a capture automatically as the actual funds have already been taken. The only way to compensate here is to issue a refund, but it's better to leave that as a manual operation."

### 2. Provider Call is Skipped for Auto-Capture

When `is_captured = true` (or the payment already has `captured_at` set), the `capturePaymentFromProvider_()` method does **not** call the third-party provider. It only updates the `captured_at` timestamp.

### 3. Partial Captures are Supported

- Multiple captures can exist for a single payment
- Each capture can be for a different amount
- `captured_at` is only set when `totalCaptured >= authorizedAmount`
- The `roundToCurrencyPrecision` method ensures currency-appropriate comparison

### 4. Idempotency

- If `payment.captured_at` is already set, `capturePayment_()` returns early with `{ isFullyCaptured: true }` — no new capture record is created
- The capture ID is passed as `idempotency_key` to the provider
- `addOrderTransactionStep` checks for existing transactions before creating

### 5. Error Handling — Capture Record Cleanup

If the provider call throws an error:
```typescript
try {
  await this.capturePaymentFromProvider_(...)
} catch (error) {
  if (capture?.id) {
    await super.deleteCaptures({ id: capture.id })  // Clean up
  }
  throw error  // Propagate to workflow
}
```

### 6. Amount Validation

```
newCaptureAmount must be <= (authorizedAmount - alreadyCapturedAmount)
```

If violated, throws: `"You cannot capture more than the authorized amount substracted by what is already captured."`

### 7. Medusa v2 Amount Units

- **Medusa stores amounts in MAJOR units** (e.g., `25.00` = €25.00)
- **Most providers expect MINOR units** (e.g., `2500` = €25.00)
- The conversion is the **provider's responsibility** in its `capturePayment()` implementation
- The `amount` passed through the workflow/module is always in major units

### 8. Transaction Context Warning

The `capturePaymentWorkflow` opens its own transaction context. **Never** call it from within another transaction that holds a lock on the same payment row — this causes deadlocks.

This is why:
- The `order.placed` subscriber must **NOT** directly call `capturePaymentWorkflow`
- Auto-capture should be handled by a **scheduled job** that runs outside any transaction
- The webhook handler runs in a separate event processing context (delayed by default)

---

## Sequence Diagram

```
┌─────────┐    ┌──────────────┐    ┌────────────────────┐    ┌───────────────┐    ┌──────────┐
│ Admin UI│    │ API Route    │    │ capturePayment     │    │ Payment Module│    │ Provider │
│         │    │              │    │ Workflow           │    │ Service       │    │          │
└────┬────┘    └──────┬───────┘    └─────────┬──────────┘    └──────┬────────┘    └────┬─────┘
     │                │                      │                      │                   │
     │ Click Capture  │                      │                      │                   │
     ├───────────────►│                      │                      │                   │
     │                │ POST /admin/         │                      │                   │
     │                │ payments/:id/capture │                      │                   │
     │                ├─────────────────────►│                      │                   │
     │                │                      │ capturePaymentStep   │                   │
     │                │                      ├─────────────────────►│                   │
     │                │                      │                      │ validate(amount,  │
     │                │                      │                      │ canceled, etc)    │
     │                │                      │                      │                   │
     │                │                      │                      │ Create Capture    │
     │                │                      │                      │ record in DB      │
     │                │                      │                      │                   │
     │                │                      │                      │ capturePayment()  │
     │                │                      │                      ├──────────────────►│
     │                │                      │                      │                   │
     │                │                      │                      │ { data: {...} }   │
     │                │                      │                      │◄──────────────────┤
     │                │                      │                      │                   │
     │                │                      │                      │ Update Payment.data│
     │                │                      │                      │ Set captured_at   │
     │                │                      │                      │                   │
     │                │                      │                      │ Update PaymentCol │
     │                │                      │                      │ status→completed  │
     │                │                      │                      │                   │
     │                │                      │ PaymentDTO           │                   │
     │                │                      │◄─────────────────────┤                   │
     │                │                      │                      │                   │
     │                │                      │ useRemoteQueryStep   │                   │
     │                │                      │ (find order)         │                   │
     │                │                      │                      │                   │
     │                │                      │ addOrderTransaction  │                   │
     │                │                      │ Step (if order)      │                   │
     │                │                      │                      │                   │
     │                │                      │ emitEventStep        │                   │
     │                │                      │ "payment.captured"   │                   │
     │                │                      │                      │                   │
     │                │ { payment: {...} }   │                      │                   │
     │                │◄─────────────────────┤                      │                   │
     │ 200 OK         │                      │                      │                   │
     │◄───────────────┤                      │                      │                   │
     │                │                      │                      │                   │
```

---

## File Index

### Core Workflow & Steps

| File (relative to node_modules) | Purpose |
|--------------------------------|---------|
| `@medusajs/core-flows/dist/payment/workflows/capture-payment.js` | `capturePaymentWorkflow` definition |
| `@medusajs/core-flows/dist/payment/steps/capture-payment.js` | `capturePaymentStep` — calls module service |
| `@medusajs/core-flows/dist/order/steps/add-order-transaction.js` | `addOrderTransactionStep` — records order txn |
| `@medusajs/core-flows/dist/payment/workflows/process-payment.js` | `processPaymentWorkflow` — webhook handler |

### Payment Module Service

| File | Purpose |
|------|---------|
| `@medusajs/payment/dist/services/payment-module.js` | Main module service with `capturePayment()`, `capturePayment_()`, `capturePaymentFromProvider_()`, `maybeUpdatePaymentCollection_()` |
| `@medusajs/payment/dist/services/payment-provider.js` | Thin proxy that resolves provider and delegates calls |

### API Routes

| File | Route | Method |
|------|-------|--------|
| `@medusajs/medusa/dist/api/admin/payments/[id]/capture/route.js` | `/admin/payments/:id/capture` | POST |
| `@medusajs/medusa/dist/api/admin/payments/validators.js` | Zod schema: `AdminCreatePaymentCapture` | — |
| `@medusajs/medusa/dist/api/admin/payments/middlewares.js` | Route middleware config | — |
| `@medusajs/medusa/dist/api/hooks/payment/[provider]/route.js` | `/hooks/payment/:provider` (webhook) | POST |

### Subscribers

| File | Event | Purpose |
|------|-------|---------|
| `@medusajs/medusa/dist/subscribers/payment-webhook.js` | `payment.webhook_received` | Processes webhook → runs `processPaymentWorkflow` |

### Models

| File | Entity |
|------|--------|
| `@medusajs/payment/dist/models/payment.js` | `Payment` model |
| `@medusajs/payment/dist/models/capture.js` | `Capture` model |
| `@medusajs/payment/dist/models/payment-collection.js` | `PaymentCollection` model |
| `@medusajs/payment/dist/models/payment-session.js` | `PaymentSession` model |

### Types

| File | Key Types |
|------|-----------|
| `@medusajs/types/dist/payment/provider.d.ts` | `CapturePaymentInput`, `CapturePaymentOutput`, `PaymentProviderInput`, `PaymentProviderOutput` |
| `@medusajs/types/dist/payment/mutations.d.ts` | `CreateCaptureDTO` |
| `@medusajs/types/dist/payment/common.d.ts` | `CaptureDTO`, `PaymentDTO`, `PaymentCollectionDTO` |
| `@medusajs/utils/dist/payment/webhook.js` | `PaymentActions`, `PaymentWebhookEvents` |
| `@medusajs/utils/dist/payment/payment-session.js` | `PaymentSessionStatus` |
| `@medusajs/utils/dist/core-flows/events.js` | `PaymentEvents` (`CAPTURED`, `REFUNDED`) |

### Provider Reference

| File | Purpose |
|------|---------|
| `@medusajs/utils/dist/payment/abstract-payment-provider.js` | `AbstractPaymentProvider` base class |
| `@medusajs/payment-stripe/dist/core/stripe-base.js` | Stripe's `capturePayment()` reference implementation |

---

## Appendix: How to Invoke capturePaymentWorkflow from a Plugin

### From an API Route:
```typescript
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"

export const POST = async (req, res) => {
  const { result } = await capturePaymentWorkflow(req.scope).run({
    input: {
      payment_id: "pay_123",
      amount: 25.00,  // Major units
    }
  })
  res.json({ payment: result })
}
```

### From a Scheduled Job:
```typescript
import { MedusaWorkflow } from "@medusajs/framework/workflows-sdk"

export default async function handler({ container }) {
  const workflow = MedusaWorkflow.getWorkflow("capture-payment-workflow")
  const { result } = await workflow(container).run({
    input: { payment_id: "pay_123" }
  })
}
```

### From a Subscriber (DANGEROUS — read caveats):
```typescript
// ⚠️ NEVER do this from order.placed — causes deadlock!
// Only safe from events that don't hold payment row locks.
import { capturePaymentWorkflow } from "@medusajs/medusa/core-flows"

export default async function handler({ event, container }) {
  await capturePaymentWorkflow(container).run({
    input: { payment_id: event.data.id }
  })
}
```

---

## Appendix: Common Pitfalls for Plugin Developers

### 1. Deadlock When Capturing from `order.placed`
The `order.placed` event fires inside the order-creation transaction, which holds a lock on the payment row. Calling `capturePaymentWorkflow` from the same context deadlocks. **Solution**: Use a scheduled job or a delayed event.

### 2. Provider Already Settled — Double Capture Error
If your provider auto-captures (e.g., Reepay with `settle: true`), and you also call `capturePaymentWorkflow`, the provider will reject the second capture. **Solution**: Never send `settle: true` at session creation. Let the workflow handle captures.

### 3. Amount Unit Mismatch
Medusa v2 uses major units internally. Your provider's `capturePayment()` must convert to minor units before calling the external API.

### 4. Missing `data` Property
The `data` property passed to `capturePayment()` comes from `Payment.data`, which was set during `authorizePayment()`. If your provider needs a charge ID for capture, store it in `data` during authorization.

### 5. Capture Record Not Cleaned Up
If your provider throws a non-standard error (not a JS Error object), the cleanup logic might not execute properly. Always throw proper Error instances from your provider.
