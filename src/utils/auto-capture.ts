/**
 * Auto-capture utility for Frisbii Pay.
 *
 * Provides performAutoCapture() — a shared helper called by both the webhook
 * handler (first attempt on invoice_authorized) and the retry job
 * (frisbii-auto-capture-retry, runs every 5 minutes).
 *
 * Flow:
 *   1. Look up the Medusa payment record via payment_session_id
 *      (using IPaymentModuleService from the container).
 *   2. If the payment exists, call capturePaymentWorkflow with the full
 *      authorized amount.
 *   3. On success: clear auto_capture_pending flag on frisbii_session.
 *   4. On any error: caller is responsible for marking the pending/attempt
 *      fields and deciding whether to retry.
 *
 * Security:
 *   - No API keys or card data are passed to this utility.
 *   - All errors are caught internally and re-thrown as typed AutoCaptureError
 *     so callers can distinguish race conditions from hard failures.
 */

import { frisbiiLog } from "./logger"
import { MedusaWorkflow } from "@medusajs/workflows-sdk"

// Workflow ID for Medusa's built-in capture workflow (registered by the store at startup)
const CAPTURE_PAYMENT_WORKFLOW_ID = "capture-payment-workflow"

const FRISBII_DATA_MODULE = "frisbiiData"
const PAYMENT_MODULE = "payment"

export class AutoCaptureError extends Error {
  constructor(
    message: string,
    public readonly isRaceCondition: boolean,
    public readonly originalError?: unknown
  ) {
    super(message)
    this.name = "AutoCaptureError"
  }
}

export interface FrisbiiSessionRow {
  id: string
  charge_handle: string
  payment_session_id: string
  auto_capture_pending: boolean
  auto_capture_attempts: number
  auto_capture_last_attempt_at: Date | null
}

/**
 * Attempts to capture (settle) the payment for a given frisbii session.
 *
 * @param session   The frisbii_session row (must have payment_session_id).
 * @param container Medusa DI container (from route handler or job handler).
 * @param logger    Medusa logger instance.
 *
 * @throws {AutoCaptureError} with isRaceCondition=true  when Medusa hasn't
 *         authorized the payment yet (race condition — schedule a retry).
 * @throws {AutoCaptureError} with isRaceCondition=false when capture itself
 *         fails (Reepay error, workflow error — schedule a retry).
 */
export async function performAutoCapture(
  session: FrisbiiSessionRow,
  container: any,
  logger: any
): Promise<void> {
  const { charge_handle, payment_session_id } = session

  // ── Step 1: look up Medusa payment ───────────────────────────────────────
  let payment: { id: string; amount: number; currency_code: string } | null = null

  try {
    const paymentModuleService = container.resolve(PAYMENT_MODULE)
    const payments = await paymentModuleService.listPayments(
      { payment_session_id },
      { select: ["id", "amount", "currency_code"] }
    )
    payment = payments?.[0] ?? null
  } catch (err) {
    logger.warn(`Frisbii auto-capture: failed to resolve payment module for session ${charge_handle}: ${err}`)
    frisbiiLog("frisbii-capture", "WARN", `Auto-capture: could not resolve payment for session ${charge_handle}`, {
      charge_handle,
      payment_session_id,
      error: String(err),
    })
    // Treat as race condition — retry
    throw new AutoCaptureError(
      `Payment module lookup failed: ${err}`,
      true,
      err
    )
  }

  if (!payment) {
    // Medusa hasn't created the payment record yet — race condition
    logger.warn(`Frisbii auto-capture: payment not found for session ${payment_session_id} (race condition — will retry)`)
    frisbiiLog("frisbii-capture", "WARN", `Auto-capture: payment not found yet (race condition)`, {
      charge_handle,
      payment_session_id,
    })
    throw new AutoCaptureError(
      `Payment not found for payment_session_id ${payment_session_id}`,
      true
    )
  }

  // ── Step 1b: delete stale capture records ────────────────────────────────
  // A previous capture attempt may have created a capture record in the DB
  // (via capturePayment_) but failed before setting captured_at (e.g., the
  // provider call or a subsequent step failed). These "orphan" captures block
  // any new capture because the payment module thinks the amount is already
  // captured. We clean them up before retrying.
  //
  // WORKAROUND: Medusa v2 (verified against @medusajs/medusa ^2.x) has no
  // public API to delete orphan capture records. This soft-deletes directly
  // from the `capture` table via raw Knex. Verify after any Medusa major
  // version bump that the table name and `deleted_at` column still exist.
  try {
    const pgConnection = container.resolve("__pg_connection__")
    const staleCaptures = await pgConnection
      .select("id", "amount")
      .from("capture")
      .where("payment_id", payment.id)
      .whereNull("deleted_at")

    if (staleCaptures.length > 0) {
      // Only delete if payment.captured_at is still NULL (not fully captured)
      const paymentRow = await pgConnection
        .select("captured_at")
        .from("payment")
        .where("id", payment.id)
        .first()

      if (!paymentRow?.captured_at) {
        const staleIds = staleCaptures.map((c: any) => c.id)
        await pgConnection("capture")
          .whereIn("id", staleIds)
          .update({ deleted_at: new Date() })

        logger.warn(`Frisbii auto-capture: deleted ${staleIds.length} stale capture(s) before retry`)
        frisbiiLog("frisbii-capture", "WARN", `Auto-capture: deleted stale captures before retry`, {
          charge_handle,
          payment_id: payment.id,
          stale_captures_deleted: staleIds.length,
        })
      }
    }
  } catch (err) {
    // Non-fatal: if cleanup fails, the workflow will fail with the same error.
    // We log it but proceed — the workflow error will be reported normally.
    logger.warn(`Frisbii auto-capture: stale capture cleanup failed for ${payment.id}: ${err}`)
  }

  // ── Step 2: call capturePaymentWorkflow ───────────────────────────────────
  // Resolve the workflow from the shared WorkflowManager (registered by the store
  // at startup) instead of importing @medusajs/medusa/core-flows directly.
  // Direct import would load a second copy of @medusajs/core-flows and cause
  // duplicate-workflow-registration errors at server start.
  try {
    const workflow = MedusaWorkflow.getWorkflow(CAPTURE_PAYMENT_WORKFLOW_ID)
    if (!workflow) {
      throw new Error(`Workflow '${CAPTURE_PAYMENT_WORKFLOW_ID}' is not registered — ensure the Medusa store has loaded its core flows.`)
    }
    const { errors } = await workflow.run({
      container,
      input: {
        payment_id: payment.id,
        amount: payment.amount,
      },
      throwOnError: false,
    })
    if (errors?.length) {
      const firstErr = errors[0]?.error
      const errMsg = firstErr?.message
        ?? (firstErr instanceof Error ? firstErr.toString() : JSON.stringify(firstErr))
        ?? "capture-payment-workflow returned errors"
      throw new Error(errMsg)
    }
  } catch (err) {
    const errDetail = err instanceof Error ? err.message : JSON.stringify(err)
    logger.error(`Frisbii auto-capture: capturePaymentWorkflow failed for payment ${payment.id} / charge ${charge_handle}: ${errDetail}`)
    frisbiiLog("frisbii-capture", "ERROR", `Auto-capture: capturePaymentWorkflow failed`, {
      charge_handle,
      payment_id: payment.id,
      amount: payment.amount,
      error: errDetail,
    })
    throw new AutoCaptureError(
      `capturePaymentWorkflow failed: ${errDetail}`,
      false,
      err
    )
  }

  // ── Step 3: success — clear pending flag ──────────────────────────────────
  try {
    const frisbiiData = container.resolve(FRISBII_DATA_MODULE)
    await frisbiiData.updateFrisbiiSessions({
      id: session.id,
      auto_capture_pending: false,
    })
  } catch (err) {
    // Non-critical: payment was captured successfully. Log but don't fail.
    logger.warn(`Frisbii auto-capture: could not clear pending flag for session ${session.id}: ${err}`)
  }

  logger.info(`Frisbii auto-capture: successfully captured payment ${payment.id} for charge ${charge_handle} (amount: ${payment.amount} ${payment.currency_code})`)
  frisbiiLog("frisbii-capture", "INFO", `Auto-capture: successfully captured payment`, {
    charge_handle,
    payment_id: payment.id,
    amount: payment.amount,
    currency_code: payment.currency_code,
  })
}

/**
 * Marks a session as pending auto-capture (sets auto_capture_pending = true,
 * increments auto_capture_attempts, updates last_attempt_at).
 *
 * Called by both the webhook handler (first attempt) and the retry job
 * (subsequent attempts).
 */
export async function markAutoCapturePending(
  sessionId: string,
  currentAttempts: number,
  frisbiiData: any,
  logger: any
): Promise<void> {
  try {
    await frisbiiData.updateFrisbiiSessions({
      id: sessionId,
      auto_capture_pending: true,
      auto_capture_attempts: currentAttempts + 1,
      auto_capture_last_attempt_at: new Date(),
    })
  } catch (err) {
    logger.warn(`Frisbii auto-capture: failed to update pending state for session ${sessionId}: ${err}`)
  }
}

/**
 * Marks a session as permanently failed (max retries exceeded).
 * Sets auto_capture_pending = false to stop retrying.
 */
export async function markAutoCaptureFailed(
  session: FrisbiiSessionRow,
  frisbiiData: any,
  logger: any
): Promise<void> {
  try {
    await frisbiiData.updateFrisbiiSessions({
      id: session.id,
      auto_capture_pending: false,
    })
  } catch (err) {
    logger.warn(`Frisbii auto-capture: failed to clear pending flag for exhausted session ${session.id}: ${err}`)
  }

  logger.error(
    `Frisbii auto-capture: PERMANENTLY FAILED after 3 attempts for charge ${session.charge_handle}. Manual capture required.`
  )
  frisbiiLog("frisbii-capture", "ERROR", `Auto-capture: permanently failed after 3 attempts — manual capture required`, {
    charge_handle: session.charge_handle,
    payment_session_id: session.payment_session_id,
    auto_capture_attempts: session.auto_capture_attempts,
  })
}
