import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { frisbiiLog } from "../utils/logger"
import { type FrisbiiSessionRow } from "../utils/auto-capture"
import { entriesToFrisbiiConfig } from "../modules/frisbii-data/config-helpers"

const FRISBII_DATA_MODULE = "frisbiiData"

export default async function frisbiiOrderPlaced({
  event: { data },
  container,
}: SubscriberArgs<{ id: string }>) {
  const logger = container.resolve("logger")
  const frisbiiData = container.resolve(FRISBII_DATA_MODULE) as any
  const query = container.resolve("query") as any

  const orderId = data.id

  logger.info(`Frisbii: order placed event for ${orderId}`)

  try {
    // Use query.graph() for cross-module data (order → payment_collections → payments)
    const { data: orders } = await query.graph({
      entity: "order",
      filters: { id: orderId },
      fields: [
        "id",
        "payment_collections.payments.id",
        "payment_collections.payments.data",
      ],
    })

    const order = orders[0]
    if (!order?.payment_collections?.length) {
      logger.info(`Frisbii: no payment collections for order ${orderId}`)
      return
    }

    // Look through payments to find one with a frisbii charge_handle
    for (const pc of order.payment_collections) {
      for (const payment of pc.payments || []) {
        const chargeHandle = payment.data?.charge_handle as string
        if (!chargeHandle) continue

        // Find the frisbii session for this charge
        const sessions = await frisbiiData.listFrisbiiSessions({
          charge_handle: chargeHandle,
        })
        const session = sessions[0]
        if (!session) continue

        logger.info(
          `Frisbii: linking session ${session.id} (charge: ${chargeHandle}) to order ${orderId}`
        )

        // Update the session with the order_id
        if (!session.order_id) {
          await frisbiiData.updateFrisbiiSessions({
            id: session.id,
            order_id: orderId,
          })
        }

        // Migrate payment status record from charge_handle key to order_id
        const statusesByCharge = await frisbiiData.listFrisbiiPaymentStatuses({
          order_id: chargeHandle,
        })
        if (statusesByCharge.length > 0) {
          await frisbiiData.updateFrisbiiPaymentStatuses({
            id: statusesByCharge[0].id,
            order_id: orderId,
          })
          logger.info(
            `Frisbii: migrated payment status from charge ${chargeHandle} to order ${orderId}`
          )
        }

        // If no payment status exists yet (webhook hasn't fired), create one
        const statusesByOrder = await frisbiiData.listFrisbiiPaymentStatuses({
          order_id: orderId,
        })
        if (statusesByOrder.length === 0) {
          await frisbiiData.createFrisbiiPaymentStatuses({
            order_id: orderId,
            status: "pending",
          })
          logger.info(`Frisbii: created pending payment status for order ${orderId}`)
        }

        // ── Read config (auto-capture + email) ──────────────────────────────────
        let config: ReturnType<typeof entriesToFrisbiiConfig> | null = null
        try {
          const entries = await frisbiiData.listFrisbiiConfigEntries({ config_id: "default" })
          config = entriesToFrisbiiConfig(entries)
        } catch (configErr) {
          logger.warn(`Frisbii: config lookup failed for order ${orderId}: ${configErr}`)
        }

        // ── Auto-capture: mark pending for the retry job ─────────────────────
        // Do NOT call capturePaymentWorkflow directly here — order.placed fires
        // inside Medusa's order-creation DB transaction which holds a lock on the
        // payment row. Calling the workflow here would deadlock.
        // Set auto_capture_pending = true and let the scheduled job handle capture.
        if (config?.auto_capture) {
          try {
            frisbiiLog("frisbii-capture", "INFO", `Auto-capture: queued via order.placed (pending job)`, {
              order_id: orderId,
              charge_handle: chargeHandle,
              session_id: session.id,
            })
            await frisbiiData.updateFrisbiiSessions({
              id: session.id,
              auto_capture_pending: true,
              auto_capture_attempts: 0,
            })
          } catch (captureErr) {
            logger.warn(`Frisbii auto-capture: failed to queue for order ${orderId}: ${captureErr}`)
          }
        }

        // ── Send order confirmation email ─────────────────────────────────────
        // Runs only for Frisbii Pay orders. Failure never breaks the order flow.
        try {
          if (config === null || config.send_order_email !== false) {
            let notificationService: any = null
            try {
              notificationService = container.resolve("notification")
            } catch {
              /* Notification Module not configured — skip */
            }

            if (!notificationService) {
              logger.warn(
                `Frisbii: Notification Module not configured — order email not sent for ${orderId}`
              )
            } else {
              const { data: orderDetails } = await query.graph({
                entity: "order",
                filters: { id: orderId },
                fields: [
                  "id", "display_id", "email", "currency_code", "total",
                  "subtotal", "shipping_total", "tax_total", "discount_total",
                  "created_at", "items.*", "items.variant.*",
                  "items.variant.product.*", "shipping_address.*",
                  "billing_address.*", "shipping_methods.*", "customer.*",
                ],
              })
              const orderDetail = orderDetails[0]

              if (orderDetail?.email) {
                await notificationService.createNotifications({
                  to: orderDetail.email,
                  channel: "email",
                  template: "order-placed",
                  data: {
                    order_id:         orderDetail.id,
                    display_id:       orderDetail.display_id,
                    email:            orderDetail.email,
                    currency_code:    orderDetail.currency_code,
                    total:            orderDetail.total,
                    items:            orderDetail.items,
                    shipping_address: orderDetail.shipping_address,
                  },
                })
                frisbiiLog("frisbii-order-status", "INFO",
                  `Order confirmation email sent for order ${orderId}`,
                  { order_id: orderId })
              } else {
                logger.warn(
                  `Frisbii: order ${orderId} has no email address — skipping notification`
                )
              }
            }
          } else {
            frisbiiLog("frisbii-order-status", "INFO",
              `Order email skipped (send_order_email = false) for order ${orderId}`,
              { order_id: orderId })
          }
        } catch (emailErr) {
          logger.warn(`Frisbii: order email error for ${orderId}: ${emailErr}`)
        }

        return // Found our frisbii payment, done
      }
    }

    logger.info(`Frisbii: no frisbii payment found for order ${orderId}`)
  } catch (error) {
    logger.error(`Frisbii: error in order placed handler: ${error}`)
  }
}

export const config: SubscriberConfig = {
  event: "order.placed",
}
