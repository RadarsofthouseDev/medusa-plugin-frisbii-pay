import type { MedusaContainer } from "@medusajs/types"
import { MedusaWorkflow } from "@medusajs/workflows-sdk"
import { entriesToFrisbiiConfig } from "../modules/frisbii-data/config-helpers"
import { frisbiiLog } from "../utils/logger"

const FRISBII_DATA_MODULE = "frisbiiData"
const ORDER_MODULE = "order"
const CANCEL_ORDER_WORKFLOW_ID = "cancel-order"
const MAX_CANCEL_ATTEMPTS = 3

// Reepay charge states that can be cancelled via the API
const CANCELLABLE_CHARGE_STATES = new Set(["created", "authorized"])

async function getReepayChargeState(
  chargeHandle: string,
  apiKey: string
): Promise<string | null> {
  try {
    const encoded = Buffer.from(`${apiKey}:`).toString("base64")
    const response = await fetch(`https://api.reepay.com/v1/charge/${chargeHandle}`, {
      headers: { Authorization: `Basic ${encoded}`, Accept: "application/json" },
    })
    if (!response.ok) return null
    const data = (await response.json()) as { state?: string }
    return data.state ?? null
  } catch {
    return null
  }
}

async function cancelReepayCharge(chargeHandle: string, apiKey: string): Promise<boolean> {
  try {
    const encoded = Buffer.from(`${apiKey}:`).toString("base64")
    const response = await fetch(`https://api.reepay.com/v1/charge/${chargeHandle}/cancel`, {
      method: "POST",
      headers: { Authorization: `Basic ${encoded}`, Accept: "application/json" },
    })
    return response.ok
  } catch {
    return false
  }
}

async function setAutoCancelAttempts(
  sessionId: string,
  attempts: number,
  frisbiiData: any
): Promise<void> {
  try {
    await frisbiiData.updateFrisbiiSessions({ id: sessionId, auto_cancel_attempts: attempts })
  } catch {
    // Non-critical — log failure is acceptable
  }
}

export default async function frisbiiAutoCancel(container: MedusaContainer) {
  const logger = container.resolve("logger")
  const frisbiiData = container.resolve(FRISBII_DATA_MODULE) as any

  try {
    const entries = await frisbiiData.listFrisbiiConfigEntries({ config_id: "default" })
    const config = entriesToFrisbiiConfig(entries)

    if (!config.auto_cancel_enabled) {
      return
    }

    const timeoutMinutes = config.auto_cancel_timeout || 30
    const cutoffDate = new Date(Date.now() - timeoutMinutes * 60 * 1000)
    const apiKey = config.api_mode === "live" ? config.api_key_live : config.api_key_test

    // Only process sessions that: are linked to an order, have expired, and have not
    // exhausted their cancel attempts (< MAX_CANCEL_ATTEMPTS).
    const allSessions = (await frisbiiData.listFrisbiiSessions({})) as any[]
    const expiredSessions = allSessions.filter(
      (s) =>
        s.order_id !== null &&
        new Date(s.created_at) < cutoffDate &&
        (s.auto_cancel_attempts ?? 0) < MAX_CANCEL_ATTEMPTS
    )

    if (expiredSessions.length === 0) {
      return
    }

    const cancelWorkflow = MedusaWorkflow.getWorkflow(CANCEL_ORDER_WORKFLOW_ID)
    if (!cancelWorkflow) {
      logger.error(
        `Frisbii auto-cancel: workflow '${CANCEL_ORDER_WORKFLOW_ID}' is not registered — ` +
          `ensure the Medusa store has loaded its core flows.`
      )
      return
    }

    const orderModuleService = container.resolve(ORDER_MODULE) as any
    let cancelledCount = 0

    for (const session of expiredSessions) {
      const currentAttempts: number = session.auto_cancel_attempts ?? 0

      try {
        // Retrieve Medusa order to check current payment/cancel state.
        // Medusa uses American spelling: "canceled" (not "cancelled").
        let order: { status: string; payment_status: string } | null = null
        try {
          order = await orderModuleService.retrieveOrder(session.order_id, {
            select: ["id", "status", "payment_status"],
          })
        } catch {
          logger.warn(
            `Frisbii auto-cancel: order ${session.order_id} not found in Medusa — marking as done`
          )
          await setAutoCancelAttempts(session.id, MAX_CANCEL_ATTEMPTS, frisbiiData)
          continue
        }

        // Skip if already resolved. "canceled" is Medusa's canonical spelling.
        const resolvedPaymentStatuses = new Set(["paid", "captured", "canceled", "cancelled"])
        if (
          !order ||
          order.status === "canceled" ||
          order.status === "cancelled" ||
          resolvedPaymentStatuses.has(order.payment_status)
        ) {
          // Mark as done so this session is excluded from all future cron runs
          await setAutoCancelAttempts(session.id, MAX_CANCEL_ATTEMPTS, frisbiiData)
          continue
        }

        // Check Reepay charge state before calling the cancel API
        if (apiKey && session.charge_handle) {
          const chargeState = await getReepayChargeState(session.charge_handle, apiKey)

          if (chargeState === "settled") {
            // Charge was settled (customer paid) — mark as permanently done
            logger.warn(
              `Frisbii auto-cancel: charge ${session.charge_handle} is settled — ` +
                `skipping cancel for order ${session.order_id}`
            )
            frisbiiLog("frisbii-cancel", "WARN", `Auto-cancel: charge settled — marking done`, {
              order_id: session.order_id,
              charge_handle: session.charge_handle,
            })
            await setAutoCancelAttempts(session.id, MAX_CANCEL_ATTEMPTS, frisbiiData)
            continue
          }

          if (chargeState && CANCELLABLE_CHARGE_STATES.has(chargeState)) {
            const ok = await cancelReepayCharge(session.charge_handle, apiKey)
            if (!ok) {
              const nextAttempts = currentAttempts + 1
              logger.warn(
                `Frisbii auto-cancel: Reepay API cancel failed for charge ${session.charge_handle} ` +
                  `(attempt ${nextAttempts}/${MAX_CANCEL_ATTEMPTS}) — order ${session.order_id}`
              )
              frisbiiLog("frisbii-cancel", "WARN", `Auto-cancel: Reepay API cancel failed`, {
                order_id: session.order_id,
                charge_handle: session.charge_handle,
                attempt: nextAttempts,
              })
              await setAutoCancelAttempts(
                session.id,
                Math.min(nextAttempts, MAX_CANCEL_ATTEMPTS),
                frisbiiData
              )
              continue
            }
          }
          // chargeState === "canceled" (already cancelled on Reepay) → proceed to Medusa cancel
          // chargeState === null (fetch failed / unknown handle) → proceed to Medusa cancel
        }

        // Cancel the Medusa order
        const { errors } = await cancelWorkflow.run({
          container,
          input: { order_id: session.order_id, no_notification: false },
          throwOnError: false,
        })

        if (errors?.length) {
          const err = errors[0]?.error
          const msg =
            err?.message ??
            (err instanceof Error ? err.toString() : JSON.stringify(err)) ??
            "cancel-order workflow returned errors"

          // If Medusa reports the order is already canceled, treat as success
          if (msg.toLowerCase().includes("canceled") || msg.toLowerCase().includes("cancelled")) {
            logger.info(
              `Frisbii auto-cancel: order ${session.order_id} already canceled — marking done`
            )
            await setAutoCancelAttempts(session.id, MAX_CANCEL_ATTEMPTS, frisbiiData)
            cancelledCount++
            continue
          }

          throw new Error(msg)
        }

        // Success — update payment status and mark session as permanently done
        try {
          const existing = await frisbiiData.listFrisbiiPaymentStatuses({
            order_id: session.order_id,
          })
          if (existing.length > 0) {
            await frisbiiData.updateFrisbiiPaymentStatuses({
              id: existing[0].id,
              status: "cancelled",
            })
          }
        } catch (statusErr) {
          logger.warn(
            `Frisbii auto-cancel: could not update payment status for order ${session.order_id}: ${statusErr}`
          )
        }

        await setAutoCancelAttempts(session.id, MAX_CANCEL_ATTEMPTS, frisbiiData)
        cancelledCount++
        logger.info(
          `Frisbii auto-cancel: cancelled order ${session.order_id} (charge: ${session.charge_handle})`
        )
        frisbiiLog("frisbii-cancel", "INFO", `Auto-cancel: cancelled order`, {
          order_id: session.order_id,
          charge_handle: session.charge_handle,
        })
      } catch (sessionErr) {
        const nextAttempts = currentAttempts + 1
        await setAutoCancelAttempts(
          session.id,
          Math.min(nextAttempts, MAX_CANCEL_ATTEMPTS),
          frisbiiData
        )

        if (nextAttempts >= MAX_CANCEL_ATTEMPTS) {
          logger.error(
            `Frisbii auto-cancel: giving up on session ${session.id} ` +
              `(order ${session.order_id}) after ${MAX_CANCEL_ATTEMPTS} attempts: ${sessionErr}`
          )
          frisbiiLog("frisbii-cancel", "ERROR", `Auto-cancel: max attempts reached — giving up`, {
            session_id: session.id,
            order_id: session.order_id,
            error: String(sessionErr),
          })
        } else {
          logger.warn(
            `Frisbii auto-cancel: attempt ${nextAttempts}/${MAX_CANCEL_ATTEMPTS} failed for session ${session.id} ` +
              `(order ${session.order_id}) — will retry: ${sessionErr}`
          )
          frisbiiLog("frisbii-cancel", "WARN", `Auto-cancel: attempt failed — will retry`, {
            session_id: session.id,
            order_id: session.order_id,
            attempt: nextAttempts,
            error: String(sessionErr),
          })
        }
      }
    }

    if (cancelledCount > 0) {
      logger.info(`Frisbii auto-cancel: cancelled ${cancelledCount} unpaid order(s)`)
    }
  } catch (error) {
    logger.error(`Frisbii auto-cancel job error: ${error}`)
  }
}

export const config = {
  name: "frisbii-auto-cancel-unpaid",
  schedule: "*/5 * * * *",
}


