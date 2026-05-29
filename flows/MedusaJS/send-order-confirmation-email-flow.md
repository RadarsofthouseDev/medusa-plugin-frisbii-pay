# Send Order Confirmation Email — Flow Documentation

> **Purpose**: Detailed documentation of the "Send Order Confirmation Email" flow in Medusa v2, covering the full flow, functions, files, events, and hook points available to plugin developers.

---

## 1. Overview

When a customer completes checkout, Medusa v2:

1. Converts the Cart → Order via `completeCartWorkflow`
2. Emits two events: `order.created` and `order.placed`
3. The `configurableNotifications` subscriber receives `order.created` and passes data to the Notification Module
4. The Notification Module sends the email via the configured provider (SendGrid, Resend, Local, etc.)

**Important**: The current `medusa-store` (`D:\my_cource\medusa\002\medusa-store`) has no Notification Module configured, so no email is actually sent — it uses the `notification-local` provider which only logs to the console.

---

## 2. Full Flow Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│ STOREFRONT (Next.js)                                                         │
│                                                                             │
│  Customer clicks "Place Order"                                              │
│       │                                                                     │
│       ▼                                                                     │
│  payment-button/index.tsx                                                   │
│    → placeOrder(cartId)          ← Standard checkout                        │
│    → completeOrder(cartId)       ← Frisbii/3DS flow (with retry logic)      │
│       │                                                                     │
│       ▼                                                                     │
│  src/lib/data/cart.ts                                                       │
│    sdk.store.cart.complete(cartId, {}, headers)                             │
│       │                                                                     │
│       ▼                                                                     │
│  Redirect → /{countryCode}/order/{orderId}/confirmed                        │
│  (order-completed-template.tsx renders the confirmation page)               │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                          POST /store/carts/:id/complete
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ BACKEND API (Medusa)                                                         │
│                                                                             │
│  @medusajs/medusa/dist/api/store/carts/[id]/complete/route.js               │
│    workflowEngine.run("complete-cart", { input: { id: cart_id } })          │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ completeCartWorkflow (ID: "complete-cart")                                   │
│ @medusajs/core-flows/dist/cart/workflows/complete-cart.js                   │
│                                                                             │
│  1. acquireLockStep(cart_id)          ← Prevents concurrent checkout        │
│  2. useQueryGraphStep(order_cart)     ← Idempotency check                   │
│  3. useQueryGraphStep(cart)           ← Fetch full cart data                │
│  4. validateCartPaymentsStep()        ← Validate payment session            │
│  5. compensatePaymentIfNeededStep()   ← Prepare compensation handler        │
│  6. [Hook: validate]                  ← Plugin can hook here                │
│                                                                             │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │ when(!orderId) → Create Order only on first execution (idempotency)  │  │
│  │                                                                      │  │
│  │  7. validateShippingStep()                                           │  │
│  │  8. confirmVariantInventory                                          │  │
│  │  9. createOrdersStep([cartToOrder])   ← Persists Order to DB         │  │
│  │     └─ orderModule.createOrders()                                   │  │
│  │        └─ EMITS: "order.created" (auto-emitted by MedusaService)    │  │
│  │                                                                      │  │
│  │  10. parallelize:                                                    │  │
│  │      - createRemoteLinkStep()      ← Link order↔cart, order↔payment  │  │
│  │      - updateCartsStep()           ← Mark cart.completed_at          │  │
│  │      - reserveInventoryStep()      ← Reserve inventory               │  │
│  │      - registerUsageStep()         ← Record promotion usage          │  │
│  │      - emitEventStep("order.placed", { id }) ← Explicit emit         │  │
│  │                                                                      │  │
│  │  11. [Hook: beforePaymentAuthorization]                              │  │
│  │  12. authorizePaymentSessionStep() ← Authorize payment               │  │
│  │  13. addOrderTransactionStep()     ← Record transaction              │  │
│  │  14. [Hook: orderCreated]          ← Plugin hook after order is done │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
│                                                                             │
│  15. releaseLockStep(cart_id)                                               │
│  16. Return { id: orderId }                                                  │
└─────────────────────────────────────────────────────────────────────────────┘
         │                                    │
    "order.created"                      "order.placed"
    (auto-emitted                        (explicitly emitted
     by Order Module)                     by workflow step)
         │                                    │
         ▼                                    ▼
┌─────────────────┐                ┌──────────────────────────────────────────┐
│ configurableNoti│                │ External Subscribers (Plugin/App code)   │
│ fications.js    │                │                                          │
│ (Medusa built-in│                │ e.g. frisbii-order-placed.ts             │
│  subscriber)    │                │      or any other plugin subscriber      │
└─────────────────┘                └──────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ configurableNotifications Subscriber                                         │
│ @medusajs/medusa/dist/subscribers/configurable-notifications.js             │
│                                                                             │
│ handlerConfig = [{                                                          │
│   event:       "order.created",                                             │
│   template:    "order-created-template",                                    │
│   channel:     "email",                                                     │
│   to:          "order.email",           ← pickValueFromObject from payload  │
│   resource_id: "order.id",                                                  │
│   data: { order_id: "order.id" }                                            │
│ }]                                                                          │
│                                                                             │
│ notificationService.createNotifications({                                   │
│   template:     "order-created-template",                                   │
│   channel:      "email",                                                    │
│   to:           order.email,                                                │
│   trigger_type: "order.created",                                            │
│   resource_id:  order.id,                                                   │
│   data:         { order_id: order.id }                                      │
│ })                                                                          │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ NotificationModuleService.createNotifications()                              │
│ @medusajs/notification/dist/services/notification-module-service.js         │
│                                                                             │
│ 1. Check idempotency_key (prevents duplicate sends)                         │
│ 2. Persist Notification record to DB                                        │
│ 3. Find the provider that handles the "email" channel                       │
│ 4. Call provider.send(notification)                                         │
└─────────────────────────────────────────────────────────────────────────────┘
                                    │
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ Notification Provider (as configured in medusa-config.ts)                   │
│                                                                             │
│ ┌────────────────────────────────────────────────────────────────────────┐ │
│ │ notification-local (default / development)                             │ │
│ │ @medusajs/notification-local                                           │ │
│ │   → logger.info("Attempting to send notification to: order@email.com") │ │
│ │   → Does NOT send a real email — logs only                             │ │
│ └────────────────────────────────────────────────────────────────────────┘ │
│                                                                             │
│ ┌────────────────────────────────────────────────────────────────────────┐ │
│ │ notification-sendgrid (production)                                     │ │
│ │ @medusajs/notification-sendgrid                                        │ │
│ │   → SendGrid API.send({ to, templateId, data })                        │ │
│ │   → Sends real email via SendGrid dynamic templates                    │ │
│ └────────────────────────────────────────────────────────────────────────┘ │
│                                                                             │
│ ┌────────────────────────────────────────────────────────────────────────┐ │
│ │ notification-resend / notification-postmark / etc.                     │ │
│ │   → Other community providers                                          │ │
│ └────────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Files & Functions Reference

### 3.1 Storefront (Next.js)

| File | Function | Role |
|------|----------|------|
| `src/lib/data/cart.ts` | `placeOrder(cartId?)` | Standard checkout: calls `sdk.store.cart.complete()` and redirects to the confirmed page |
| `src/lib/data/cart.ts` | `completeOrder(cartId, options?)` | Frisbii/3DS checkout: retries up to 4 times, returns `{ success, redirectUrl }` instead of redirecting immediately |
| `src/modules/checkout/components/payment-button/index.tsx` | `<PaymentButton>` | Component the user clicks to place an order; calls `placeOrder()` |
| `src/app/[countryCode]/(main)/order/[id]/confirmed/page.tsx` | `OrderConfirmedPage` | The confirmation page rendered after a successful checkout |
| `src/modules/order/templates/order-completed-template.tsx` | `OrderCompletedTemplate` | Template that displays the confirmed order details |

### 3.2 Backend API Route

| File | Function | Role |
|------|----------|------|
| `@medusajs/medusa/dist/api/store/carts/[id]/complete/route.js` | `POST` | Receives request from storefront, runs `workflowEngine.run("complete-cart")`, returns `{ type: "order", order }` or `{ type: "cart", cart, error }` |

### 3.3 Workflow & Steps (Core-Flows)

| File | Function/Export | Role |
|------|-----------------|------|
| `@medusajs/core-flows/dist/cart/workflows/complete-cart.js` | `completeCartWorkflow` | Main workflow ID: `"complete-cart"`. Handles the full Cart → Order conversion |
| `@medusajs/core-flows/dist/order/steps/create-orders.js` | `createOrdersStep` | Calls `orderModule.createOrders()` → triggers `order.created` event |
| `@medusajs/core-flows/dist/common/steps/emit-event.js` | `emitEventStep` | Explicitly emits the `order.placed` event with `{ id: orderId }` |
| `@medusajs/core-flows/dist/payment/steps/authorize-payment-session.js` | `authorizePaymentSessionStep` | Calls the payment provider (e.g. Frisbii) to authorize the payment |
| `@medusajs/core-flows/dist/locking/steps/acquire-lock.js` | `acquireLockStep` | Locks the cart_id to prevent concurrent checkout |

### 3.4 Notification System

| File | Function | Role |
|------|----------|------|
| `@medusajs/medusa/dist/subscribers/configurable-notifications.js` | `configurableNotifications` | Subscriber receives `order.created` → calls `notificationService.createNotifications()` |
| `@medusajs/core-flows/dist/notification/steps/send-notifications.js` | `sendNotificationsStep` | Step for use in custom workflows to send notifications |
| `@medusajs/notification/dist/services/notification-module-service.js` | `NotificationModuleService.createNotifications()` | Persists notification to DB and dispatches via provider |
| `@medusajs/notification-local/dist/services/local.js` | `LocalNotificationService.send()` | Dev provider — logs only, does not send |
| `@medusajs/notification-sendgrid` | `SendgridNotificationService.send()` | Production provider — sends via SendGrid |

---

## 4. Events Deep Dive

### 4.1 `order.created` — Internal Event

- **Emitted by**: `orderModule.createOrders()` inside `createOrdersStep` (auto-emitted by the MedusaService base class via `@EmitEvents` decorator)
- **Constant**: Not part of `OrderWorkflowEvents` — it is a generic CRUD event
- **Payload**: Contains the full order object including `order.email`
- **Subscriber**: `configurableNotifications` (Medusa built-in)
- **Purpose**: Used exclusively by the Medusa internal notification system

### 4.2 `order.placed` — Workflow Event

- **Emitted by**: `emitEventStep` inside `completeCartWorkflow` (explicit)
- **Constant**: `OrderWorkflowEvents.PLACED = "order.placed"` in `@medusajs/utils/dist/core-flows/events.js`
- **Payload**: `{ id: orderId }` only
- **Priority**: `EventPriority.CRITICAL`
- **Subscriber**: No Medusa built-in — **this is the event plugin/application developers should subscribe to**
- **Purpose**: For external business logic such as order processing, ERP sync, custom notifications

> **Key distinction**: `order.created` → triggers Medusa's built-in email notification | `order.placed` → intended for plugin hooks written by developers

---

## 5. Configuring the Notification Module for Production

The current `medusa-config.ts` in medusa-store has **no Notification Module configured**, so no email is sent.

### 5.1 Add the Notification Module to medusa-config.ts

```typescript
// medusa-config.ts
import { loadEnv, defineConfig } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

module.exports = defineConfig({
  // ... projectConfig ...
  modules: [
    // Example: SendGrid
    {
      resolve: "@medusajs/medusa/notification",
      options: {
        providers: [
          {
            resolve: "@medusajs/notification-sendgrid",
            id: "sendgrid",
            options: {
              channels: ["email"],
              api_key: process.env.SENDGRID_API_KEY,
              from: process.env.SENDGRID_FROM_EMAIL,
            },
          },
        ],
      },
    },
    // ... payment module ...
  ],
})
```

### 5.2 Template Required in SendGrid

Medusa sends `template: "order-created-template"` to the provider.  
The provider must have a matching template ID (created in the SendGrid Dashboard).

**Data sent in `data`**:
```json
{
  "order_id": "order_01JXXXXXXXXX"
}
```

> **Note**: `data` contains only `order_id` — the provider must fetch additional order details itself if they are needed in the email body.

---

## 6. Workflow Hooks for Plugin Developers

`completeCartWorkflow` exposes 3 hooks that developers can attach to:

### Hook 1: `validate` — Before all operations

```typescript
// Use for: custom validation before checkout
// Throwing an error here aborts the entire checkout
completeCartWorkflow.hooks.validate(
  async ({ input, cart }, { container }) => {
    // Example: require authenticated customers only
    if (!cart.customer_id) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        "Guest checkout not allowed"
      )
    }
  }
)
```

### Hook 2: `beforePaymentAuthorization` — Before payment is authorized

```typescript
// Use for: logic that must run before payment authorization
// e.g. recording custom data, fraud score checks
completeCartWorkflow.hooks.beforePaymentAuthorization(
  async ({ input }, { container }) => {
    // ...
  }
)
```

### Hook 3: `orderCreated` — After the order is fully created

```typescript
// Use for: post-order actions such as sending a custom email
completeCartWorkflow.hooks.orderCreated(
  async ({ order_id, cart_id }, { container }) => {
    const notificationService = container.resolve(Modules.NOTIFICATION)
    const query = container.resolve(ContainerRegistrationKeys.QUERY)

    const { data: [order] } = await query.graph({
      entity: "order",
      fields: ["id", "email", "items.*", "shipping_address.*"],
      filters: { id: order_id },
    })

    await notificationService.createNotifications({
      to: order.email,
      channel: "email",
      template: "frisbii-order-confirmation",
      data: { order_id, order },
    })
  }
)
```

---

## 7. Sending Order Confirmation Email from a Plugin

There are two approaches:

### Approach A: Subscriber on `order.placed`

```typescript
// src/subscribers/order-placed.ts
import type { SubscriberConfig } from "@medusajs/framework"
import { Modules, ContainerRegistrationKeys } from "@medusajs/framework/utils"

export default async function orderPlacedHandler({
  event,
  container,
}: {
  event: { data: { id: string } }
  container: any
}) {
  const { id: orderId } = event.data

  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const notificationService = container.resolve(Modules.NOTIFICATION)

  // Fetch the order with email and line items
  const { data: [order] } = await query.graph({
    entity: "order",
    fields: [
      "id", "email", "display_id",
      "items.*", "items.variant.*", "items.product.*",
      "shipping_address.*", "billing_address.*",
      "shipping_methods.*",
      "total", "subtotal", "shipping_total", "tax_total",
      "currency_code",
    ],
    filters: { id: orderId },
  })

  if (!order) return

  await notificationService.createNotifications({
    to: order.email,
    channel: "email",
    template: "order-placed-template",   // template name in the email provider
    trigger_type: "order.placed",
    resource_id: orderId,
    data: {
      order_id: orderId,
      order,                              // pass full order data to the template
    },
  })
}

export const config: SubscriberConfig = {
  event: "order.placed",  // OrderWorkflowEvents.PLACED
  context: {
    subscriberId: "order-placed-email-handler",
  },
}
```

### Approach B: Hook into the `orderCreated` Workflow Hook

See the example in Section 6, Hook 3 above — best used when a different email template is needed than the default Medusa one.

---

## 8. Pitfalls for Plugin Developers

### ❌ Do NOT call `capturePaymentWorkflow` inside an `order.placed` subscriber

```typescript
// ❌ Wrong — causes a deadlock!
export default async function handler({ event, container }) {
  // order.placed fires INSIDE the completeCartWorkflow transaction
  // which still holds a lock on the payment row
  await capturePaymentWorkflow(container).run({ input: { payment_id } })
  //    ^^^ DEADLOCK: this workflow needs the same lock
}
```

### ✅ Correct: Use a pending flag + scheduled job

```typescript
// ✅ Correct: set a pending flag in the subscriber
export default async function handler({ event, container }) {
  const frisbiiService = container.resolve("frisbiiData")
  await frisbiiService.updateFrisbiiSession({
    cart_id: cartId,
    auto_capture_pending: true,
  })
}

// ✅ Correct: the scheduled job performs the capture outside any transaction
// src/jobs/frisbii-auto-capture.ts → runs outside the DB transaction
```

### ❌ Do NOT subscribe to `payment.authorized`

```typescript
// ❌ Wrong — this event does not exist in Medusa v2 PaymentEvents
export const config: SubscriberConfig = {
  event: "payment.authorized",  // ❌ does not exist
}
```

### ✅ Correct: use `order.placed` instead

```typescript
// ✅ Correct
export const config: SubscriberConfig = {
  event: "order.placed",  // ✅ OrderWorkflowEvents.PLACED
}
```

---

## 9. Data Available in Order Confirmation Email

When querying an order via `query.graph()`, the following fields are available:

```typescript
const { data: [order] } = await query.graph({
  entity: "order",
  fields: [
    // Basic
    "id",
    "display_id",           // Order number shown to the customer (#1001)
    "email",                // Customer email
    "status",               // pending | completed | canceled
    "created_at",

    // Financial
    "currency_code",        // "dkk", "usd", etc.
    "total",                // Grand total (major units)
    "subtotal",             // Before tax + shipping
    "shipping_total",
    "tax_total",
    "discount_total",

    // Items
    "items.id",
    "items.title",
    "items.quantity",
    "items.unit_price",
    "items.total",
    "items.thumbnail",
    "items.variant.title",
    "items.product.title",

    // Addresses
    "shipping_address.first_name",
    "shipping_address.last_name",
    "shipping_address.address_1",
    "shipping_address.city",
    "shipping_address.postal_code",
    "shipping_address.country_code",

    // Customer
    "customer.id",
    "customer.email",
    "customer.first_name",
    "customer.last_name",

    // Shipping
    "shipping_methods.name",
    "shipping_methods.amount",

    // Payment (must go through payment_collections)
    "payment_collections.payments.id",
    "payment_collections.payments.provider_id",
    "payment_collections.payments.status",
  ],
  filters: { id: orderId },
})
```

---

## 10. Sequence Diagram (Simplified)

```
Customer        Storefront      Backend API     Workflow Engine    Event Bus       Notification
   │                │                │                 │                │               │
   │── "Place Order"─▶               │                 │                │               │
   │                │─POST /carts/x/complete─▶         │                │               │
   │                │                │──run("complete-cart")─▶          │               │
   │                │                │                 │                │               │
   │                │                │           [createOrders]         │               │
   │                │                │                 │──emit("order.created")─▶       │
   │                │                │                 │                │               │
   │                │                │           [emitEventStep]        │               │
   │                │                │                 │──emit("order.placed")─▶        │
   │                │                │                 │                │               │
   │                │                │           [authorizePayment]     │               │
   │                │                │                 │                │               │
   │                │                │◀─── { id: orderId } ────────────│               │
   │                │◀─{ type:"order", order }         │                │               │
   │                │                │                 │       configurableNotifications │
   │                │                │                 │                │──createNotifications()─▶
   │                │                │                 │                │               │
   │◀─redirect to confirmed page─────│                 │                │         provider.send()
   │                │                │                 │                │         (SendGrid/Local)
```

---

## 11. Current State of medusa-store

| Component | Status | Notes |
|-----------|--------|-------|
| Notification Module | ❌ Not configured | Uses default local provider |
| Email Provider | ❌ None | No real email sent |
| Order Confirmation Email | ⚠️ Log only | `notification-local` logs to console instead of sending |
| `order.placed` Subscriber | ❌ No custom subscriber | No handler registered for this event |
| Custom Email Template | ❌ None | Must be created in the email provider |

**Steps required to enable real email delivery**:
1. Add `@medusajs/notification-sendgrid` (or another provider) to `medusa-config.ts`
2. Create the email template in the SendGrid Dashboard named `order-created-template`
3. Set environment variables: `SENDGRID_API_KEY`, `SENDGRID_FROM_EMAIL`
4. (Optional) Create a custom subscriber for `order.placed` to send a richer email with full order data

---

## 12. References

| Resource | URL / Path |
|----------|-----------|
| Medusa Docs — Notifications | https://docs.medusajs.com/cloud/notifications#content |
| Medusa Docs — Subscribers | https://docs.medusajs.com/learn/fundamentals/events-and-subscribers |
| Medusa Docs — completeCartWorkflow | https://docs.medusajs.com/resources/references/medusa-workflows/completeCartWorkflow#completecartworkflow---medusa-core-workflows-referenceCart.completeCartWorkflow |
| Medusa Docs — Workflow Hooks | https://docs.medusajs.com/learn/fundamentals/workflows/workflow-hooks |
| OrderWorkflowEvents constants | `node_modules/@medusajs/utils/dist/core-flows/events.js` |
| completeCartWorkflow source | `node_modules/@medusajs/core-flows/dist/cart/workflows/complete-cart.js` |
| configurableNotifications source | `node_modules/@medusajs/medusa/dist/subscribers/configurable-notifications.js` |
| NotificationModuleService source | `node_modules/@medusajs/notification/dist/services/notification-module-service.js` |
| LocalNotificationService source | `node_modules/@medusajs/notification-local/dist/services/local.js` |
| Cart Complete API Route | `node_modules/@medusajs/medusa/dist/api/store/carts/[id]/complete/route.js` |
| Storefront completeOrder() | `medusa-store-storefront/src/lib/data/cart.ts` |
| Storefront placeOrder() | `medusa-store-storefront/src/lib/data/cart.ts` |
| Order Confirmed Page | `medusa-store-storefront/src/app/[countryCode]/(main)/order/[id]/confirmed/page.tsx` |
