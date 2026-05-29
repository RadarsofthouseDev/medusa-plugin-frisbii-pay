/**
 * Frisbii Auto-Capture Retry Job
 *
 * Runs every 5 minutes. Finds frisbii_session rows that have
 * auto_capture_pending = true and have not yet exceeded 3 attempts,
 * then retries capturePaymentWorkflow for each one.
 *
 * Retry conditions:
 *   - auto_capture_pending = true
 *   - auto_capture_attempts < 3
 *   - auto_capture_last_attempt_at IS NULL
 *     OR auto_capture_last_attempt_at < NOW() - 5 minutes
 *
 * After 3 failed attempts the session is marked as permanently failed
 * (auto_capture_pending = false) and admin must capture manually.
 */

import type { MedusaContainer } from "@medusajs/types"
import {
  performAutoCapture,
  markAutoCapturePending,
  markAutoCaptureFailed,
  AutoCaptureError,
  type FrisbiiSessionRow,
} from "../utils/auto-capture"
import { entriesToFrisbiiConfig } from "../modules/frisbii-data/config-helpers"
import { frisbiiLog } from "../utils/logger"

const FRISBII_DATA_MODULE = "frisbiiData"
const MAX_ATTEMPTS = 3
const RETRY_INTERVAL_MS = 5 * 60 * 1000 // 5 minutes

export default async function frisbiiAutoCaptureRetry(container: MedusaContainer) {
  const logger = container.resolve("logger")
  const frisbiiData = container.resolve(FRISBII_DATA_MODULE) as any

  // Check if auto_capture is enabled at all — skip if disabled
  let autoCapureEnabled = false
  try {
    const entries = await frisbiiData.listFrisbiiConfigEntries({ config_id: "default" })
    autoCapureEnabled = entriesToFrisbiiConfig(entries).auto_capture ?? false
  } catch (err) {
    logger.warn(`Frisbii auto-capture retry job: could not read config: ${err}`)
    return
  }

  if (!autoCapureEnabled) {
    return
  }

  // Fetch all pending sessions
  let pendingSessions: FrisbiiSessionRow[] = []
  let totalPendingCount = 0
  try {
    const allPending = await frisbiiData.listFrisbiiSessions({
      auto_capture_pending: true,
    })
    totalPendingCount = allPending.length
    // Filter: attempts < MAX and backoff window has passed
    const now = Date.now()
    pendingSessions = (allPending as FrisbiiSessionRow[]).filter((s) => {
      if (s.auto_capture_attempts >= MAX_ATTEMPTS) return false
      if (!s.auto_capture_last_attempt_at) return true
      return now - new Date(s.auto_capture_last_attempt_at).getTime() >= RETRY_INTERVAL_MS
    })
  } catch (err) {
    logger.error(`Frisbii auto-capture retry job: failed to list pending sessions: ${err}`)
    return
  }

  if (pendingSessions.length === 0) {
    return
  }

  logger.info(`Frisbii auto-capture retry job: processing ${pendingSessions.length} pending session(s)`)
  frisbiiLog("frisbii-capture", "INFO", `Auto-capture job: found ${totalPendingCount} pending, ${pendingSessions.length} eligible`, {
    total_pending: totalPendingCount,
    eligible: pendingSessions.length,
  })

  let successCount = 0
  let retryCount = 0
  let failCount = 0

  for (const session of pendingSessions) {
    try {
      await performAutoCapture(session, container, logger)
      successCount++
    } catch (err) {
      const captureErr = err instanceof AutoCaptureError ? err : new AutoCaptureError(String(err), false, err)
      const nextAttempts = session.auto_capture_attempts + 1

      if (nextAttempts >= MAX_ATTEMPTS) {
        // Permanently failed
        await markAutoCaptureFailed(session, frisbiiData, logger)
        failCount++
      } else {
        // Schedule another retry
        await markAutoCapturePending(session.id, session.auto_capture_attempts, frisbiiData, logger)
        retryCount++

        logger.warn(
          `Frisbii auto-capture retry job: attempt ${nextAttempts}/${MAX_ATTEMPTS} failed for charge ${session.charge_handle}` +
          (captureErr.isRaceCondition ? " (race condition)" : "") +
          ` — will retry`
        )
      }
    }
  }

  logger.info(
    `Frisbii auto-capture retry job: done — ` +
    `${successCount} captured, ${retryCount} re-queued, ${failCount} permanently failed`
  )
}

export const config = {
  name: "frisbii-auto-capture-retry",
  schedule: "*/5 * * * *",
}
