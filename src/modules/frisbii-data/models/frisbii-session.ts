import { model } from "@medusajs/framework/utils";

export const FrisbiiSession = model
  .define("frisbii_session", {
    id: model.id().primaryKey(),
    session_handle: model.text(),
    charge_handle: model.text(),
    cart_id: model.text(),
    order_id: model.text().nullable(),
    payment_session_id: model.text(),
    expires_at: model.dateTime().nullable(),
    // Auto-capture retry state
    auto_capture_pending: model.boolean().default(false),
    auto_capture_attempts: model.number().default(0),
    auto_capture_last_attempt_at: model.dateTime().nullable(),
    // Auto-cancel attempt tracking
    auto_cancel_attempts: model.number().default(0),
  })
  .indexes([{ on: ["session_handle"] }, { on: ["charge_handle"] }]);
