import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { MedusaWorkflow } from "@medusajs/workflows-sdk"
import { frisbiiLog } from "../../../utils/logger"
import { entriesToFrisbiiConfig } from "../../../modules/frisbii-data/config-helpers"

const FRISBII_DATA_MODULE = "frisbiiData"

interface FrisbiiWebhookPayload {
  id: string
  event_type: string
  timestamp: string
  signature?: string
  invoice?: string
  transaction?: string
  subscription?: string
}

interface ReepayChargeSource {
  type?: string
  card_type?: string
  masked_card?: string
  fingerprint?: string
  exp_date?: string
}

interface ReepayTransaction {
  id: string
  type: string
  amount: number
  currency?: string
  created: string
  settled?: string
  state: string
  payment_type?: string
}

interface ReepayCharge {
  handle: string
  state: string
  amount: number
  currency: string
  source?: ReepayChargeSource
  transactions?: ReepayTransaction[]
  surcharge_fee?: number
}

async function fetchChargeDetails(
  chargeHandle: string,
  apiKey: string,
  logger: any
): Promise<ReepayCharge | null> {
  try {
    const encoded = Buffer.from(`${apiKey}:`).toString("base64")
    const response = await fetch(
      `https://api.reepay.com/v1/charge/${chargeHandle}`,
      {
        headers: {
          Authorization: `Basic ${encoded}`,
          Accept: "application/json",
        },
      }
    )
    if (!response.ok) {
      logger.warn(`Frisbii webhook: failed to fetch charge ${chargeHandle}: ${response.status}`)
      return null
    }
    return (await response.json()) as ReepayCharge
  } catch (error) {
    logger.warn(`Frisbii webhook: error fetching charge ${chargeHandle}: ${error}`)
    return null
  }
}

function mapStatusFromEvent(eventType: string): string {
  switch (eventType) {
    case "invoice_authorized":
      return "authorized"
    case "invoice_settled":
      return "settled"
    case "invoice_refund":
      return "refunded"
    case "invoice_cancelled":
      return "cancelled"
    default:
      return "pending"
  }
}

export const POST = async (req: MedusaRequest, res: MedusaResponse) => {
  const logger = req.scope.resolve("logger")
  const frisbiiData = req.scope.resolve(FRISBII_DATA_MODULE) as any

  const payload = req.body as FrisbiiWebhookPayload

  logger.info(`Frisbii webhook received: ${payload.event_type} for invoice ${payload.invoice}`)

  frisbiiLog("frisbii-webhook", "INFO", `Webhook received: ${payload.event_type}`, {
    event_id: payload.id,
    event_type: payload.event_type,
    invoice: payload.invoice,
    timestamp: payload.timestamp,
  })

  if (!payload.event_type) {
    res.status(400).json({ status: "error", message: "Missing event_type" })
    return
  }

  // Verify webhook signature if configured
  const entries = await frisbiiData.listFrisbiiConfigEntries({ config_id: "default" })
  const config = entriesToFrisbiiConfig(entries)
  if (config.webhook_secret && payload.signature) {
    const crypto = await import("crypto")
    const timestamp = payload.timestamp || ""
    const expectedSig = crypto
      .createHmac("sha256", config.webhook_secret)
      .update(timestamp + payload.id)
      .digest("hex")
    if (payload.signature !== expectedSig) {
      logger.warn("Frisbii webhook: invalid signature")
      frisbiiLog("frisbii-webhook", "WARN", "Webhook signature verification failed", {
        event_id: payload.id,
        event_type: payload.event_type,
      })
      res.status(401).json({ status: "error", message: "Invalid signature" })
      return
    }
  }

  // Ignore subscription events
  if (payload.subscription) {
    logger.info("Frisbii webhook: ignoring subscription event")
    res.status(200).json({ status: "ok" })
    return
  }

  const chargeHandle = payload.invoice
  if (!chargeHandle) {
    res.status(400).json({ status: "error", message: "Missing invoice handle" })
    return
  }

  // Only process payment-related events
  const handledEvents = [
    "invoice_authorized",
    "invoice_settled",
    "invoice_refund",
    "invoice_cancelled",
  ]
  if (!handledEvents.includes(payload.event_type)) {
    logger.info(`Frisbii webhook: ignoring event type ${payload.event_type}`)
    res.status(200).json({ status: "ok" })
    return
  }

  try {
    const sessions = await frisbiiData.listFrisbiiSessions({
      charge_handle: chargeHandle,
    })
    const session = sessions[0]

    if (!session) {
      logger.warn(`Frisbii webhook: no session found for charge handle ${chargeHandle}`)
      res.status(200).json({ status: "ok", message: "No session found" })
      return
    }

    // Determine the order_id to use (actual order_id or charge_handle as fallback)
    const orderId = session.order_id || chargeHandle

    // Get the API key to fetch charge details
    const apiKey = config?.api_mode === "live"
      ? config?.api_key_live
      : config?.api_key_test

    // Fetch full charge details from Reepay
    let charge: ReepayCharge | null = null
    if (apiKey) {
      charge = await fetchChargeDetails(chargeHandle, apiKey, logger)
    }

    const newStatus = mapStatusFromEvent(payload.event_type)

    // Build the update data from charge details
    const chargeData: Record<string, unknown> = {
      status: newStatus,
    }

    if (charge) {
      if (charge.source) {
        chargeData.masked_card = charge.source.masked_card || null
        chargeData.card_type = charge.source.card_type || null
        chargeData.fingerprint = charge.source.fingerprint || null
        chargeData.payment_method_type = charge.source.type || null
      }
      chargeData.surcharge_fee = charge.surcharge_fee || null

      // Store transaction history
      if (charge.transactions) {
        chargeData.transactions = charge.transactions.map((t) => ({
          id: t.id,
          type: t.type,
          amount: t.amount,
          currency: charge!.currency,
          created: t.created,
          settled: t.settled || null,
          state: t.state,
          payment_type: t.payment_type || null,
        }))
      }
    }

    // Find or create the payment status record
    const existingStatuses = await frisbiiData.listFrisbiiPaymentStatuses({
      order_id: orderId,
    })

    if (existingStatuses.length > 0) {
      await frisbiiData.updateFrisbiiPaymentStatuses({
        id: existingStatuses[0].id,
        ...chargeData,
      })
      logger.info(`Frisbii webhook: updated payment status for order ${orderId} to ${newStatus}`)
      frisbiiLog("frisbii-webhook", "INFO", `Webhook processed: ${payload.event_type} — updated order ${orderId}`, {
        event_type: payload.event_type,
        order_id: orderId,
        status: newStatus,
      })
    } else {
      await frisbiiData.createFrisbiiPaymentStatuses({
        order_id: orderId,
        ...chargeData,
      })
      logger.info(`Frisbii webhook: created payment status for order ${orderId} with status ${newStatus}`)
      frisbiiLog("frisbii-webhook", "INFO", `Webhook processed: ${payload.event_type} — created status for order ${orderId}`, {
        event_type: payload.event_type,
        order_id: orderId,
        status: newStatus,
      })
    }

    // When Reepay cancels an invoice, also cancel the corresponding Medusa order
    if (newStatus === "cancelled" && session.order_id) {
      try {
        const cancelWorkflow = MedusaWorkflow.getWorkflow("cancel-order")
        if (!cancelWorkflow) {
          logger.warn(
            `Frisbii webhook: 'cancel-order' workflow not registered — cannot cancel order ${session.order_id}`
          )
        } else {
          const orderModuleService = req.scope.resolve("order") as any
          let order: { status: string } | null = null
          try {
            order = await orderModuleService.retrieveOrder(session.order_id, {
              select: ["id", "status"],
            })
          } catch {
            order = null
          }

          if (order && order.status !== "cancelled") {
            const { errors } = await cancelWorkflow.run({
              container: req.scope,
              input: { order_id: session.order_id, no_notification: false },
              throwOnError: false,
            })
            if (errors?.length) {
              const err = errors[0]?.error
              const msg = err?.message ?? (err instanceof Error ? err.toString() : JSON.stringify(err))
              logger.warn(
                `Frisbii webhook: cancelOrderWorkflow errors for order ${session.order_id}: ${msg}`
              )
            } else {
              logger.info(
                `Frisbii webhook: cancelled order ${session.order_id} via invoice_cancelled webhook`
              )
              frisbiiLog("frisbii-webhook", "INFO", `Webhook: cancelled Medusa order via invoice_cancelled`, {
                order_id: session.order_id,
                charge_handle: chargeHandle,
              })
            }
          }
        }
      } catch (cancelErr) {
        // Errors here must not prevent the 200 response — Reepay would retry the webhook
        logger.error(
          `Frisbii webhook: failed to cancel order ${session.order_id}: ${cancelErr}`
        )
        frisbiiLog("frisbii-webhook", "ERROR", `Webhook: order cancel failed`, {
          order_id: session.order_id,
          charge_handle: chargeHandle,
          error: String(cancelErr),
        })
      }
    }

    res.status(200).json({ status: "ok" })
  } catch (error) {
    logger.error(`Frisbii webhook error: ${error}`)
    res.status(500).json({ status: "error", message: "Internal error" })
  }
}
