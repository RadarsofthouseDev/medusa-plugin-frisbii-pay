# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0-beta.3] - 2026-05-29

### Added

- **README Deployment Guide**: Comprehensive setup instructions covering database migrations, backend/admin build process, server startup, and adding Frisbii Pay to payment provider regions with visual guidance.
- **Log Directory Display**: Admin logs viewer now displays the configured log directory path, improving visibility into log file storage location.
- **Test Auto-Capture Disabled Prompt**: Comprehensive manual testing guide for verifying auto-capture disabled flow with step-by-step checkout and capture verification.

### Fixed

- **Payment Capture HTTP 204 Response**: Fixed `capturePayment()` to handle HTTP 204 No Content responses from Reepay's settle endpoint. When Reepay settles successfully, it returns 204 with no body; the code now safely falls back to "settled" state instead of attempting to access an undefined `result.state`.
- **Configuration Warning**: Added critical documentation warning about log directory placement in Medusa develop mode. Default log location inside `apps/backend/` triggers file watcher restarts on every write, breaking in-flight payment captures. Users should set `FRISBII_LOG_DIR` to a path outside `apps/backend/` when using `npx medusa develop`.

## [0.1.0-beta.2] - 2026-05-26

### Added

- **Auto-Capture** (`auto_capture` setting): Payments are automatically captured after an order is placed when `auto_capture = true`. Uses a two-phase mechanism — the `order.placed` subscriber sets `frisbii_session.auto_capture_pending = true` and returns immediately; the scheduled job `frisbii-auto-capture-retry` (cron `*/5 * * * *`) performs the actual capture outside any transaction. Supports up to 3 retry attempts with 5-minute backoff before requiring manual capture.
- **Debug Mode** (`debug_enabled`, default: `false`): When enabled, all Reepay API requests (method, URL, request/response body, HTTP status, duration) are written to `var/log/frisbii/frisbii-api-YYYY-MM-DD.log`. Sensitive fields (`api_key`, `webhook_secret`, `card_number`, `cvv`, etc.) are automatically redacted. When disabled, API-level logging is suppressed while all other log sources remain active. Configurable in **Admin → Settings → Frisbii Pay → Debug Mode**. Override log directory with the `FRISBII_LOG_DIR` environment variable.
- **Frisbii Pay Log viewer**: New Admin sidebar page under Settings. Lists all log files by source, date, and size. Clicking a file opens a paginated line viewer with colour-coded log levels. API routes: `GET /admin/frisbii/logs` (list) and `GET /admin/frisbii/logs/:filename` (paginated content), both requiring admin authentication with path-traversal prevention.
- **Send Order Lines** (`send_order_lines`, default: `true`): Controls whether itemised order line details are forwarded to Reepay during payment session creation and capture. When `false`, only the total amount is sent. Configurable in **Admin → Settings → Frisbii Pay → Payment Processing → Send Order Lines**.
- **Send Order Email** (`send_order_email`, default: `true`): Controls whether a transactional order confirmation email is sent after a successful checkout. Fail-open: if config cannot be loaded, the email is sent. Requires the notification module in `medusa-config.ts`. Configurable in **Admin → Settings → Frisbii Pay → Payment Processing → Send Order Email**.
- **`"frisbii-cancel"` log source**: Auto-cancel job events (order cancelled, charge settled warning, API failure) are now written to `var/log/frisbii/frisbii-cancel-YYYY-MM-DD.log`.
- **Config-driven Admin UI locale**: `useAdminTranslation(overrideLocale?)` hook accepts an optional locale override. The Settings page and Invoice widget now use the saved `locale` field from Frisbii config instead of relying solely on `navigator.language`.
- **Auto-cancel flow document** (`flows/Frisbii-Pay/auto-cancel-order-flow.md`): Full flow diagram and file reference for both cancellation paths (scheduled job and `invoice_cancelled` webhook).

### Changed

- **Config storage migrated to key-value store** (`frisbii_config` → `frisbii_config_entry`): The single-row wide table has been replaced by a per-setting key-value table where each row holds one config key. All existing settings are automatically migrated by `Migration20260507000000` — no manual data migration required. The `FrisbiiConfigDTO` shape is unchanged; all API consumers continue to receive a flat typed object.

### Fixed

- **Auto-Cancel job**: Complete logic rewrite. The previous implementation queried cart-stage sessions (`order_id IS NULL`) and never cancelled any Medusa order. The rewrite queries sessions with `order_id IS NOT NULL` older than `auto_cancel_timeout`, verifies the Reepay charge state before acting, and calls `cancelOrderWorkflow`. Each session is processed in an isolated `try/catch` so one failure never blocks the rest.
- **Webhook `invoice_cancelled`**: Now calls `cancelOrderWorkflow` when `session.order_id` is set and the Medusa order is not already cancelled. Previously only `frisbii_payment_status.status` was updated.
- **Auto-Capture: double-settle conflict**: `initiatePayment()` no longer sends `settle: true` to Reepay. The flag caused Reepay to auto-settle at checkout creation; a subsequent `capturePayment()` call was then rejected because the charge was already settled.
- **Auto-Capture: webhook trigger removed**: Auto-capture is no longer triggered from the `invoice_authorized` webhook handler, which caused transaction conflicts and race conditions with Medusa's payment-authorize workflow. The trigger is now the `order.placed` event.
- **`frisbii-payment-authorized.ts` subscriber**: Removed unused `frisbiiData` container resolve. `payment.authorized` is not a real Medusa v2 `PaymentEvents` value.
- **Invoice widget — balance label casing**: Balance breakdown labels were rendered with `.toUpperCase()`, displaying Danish translations in all-caps (for example "RESTERENDE SALDO"). Labels are now passed as-is and styled with CSS `text-transform: uppercase`.
- **Invoice widget — status text translation**: The status text below the badge was rendering the raw `effectiveState` string in English regardless of locale. It now resolves through the `t.status${PascalCase}` translation key, falling back to formatted English only when no key is found.
- **TypeScript `TranslationKeys` type**: Changed from `typeof en` to `{ [K in keyof typeof en]: string }` so translation files can assign any string value without compile errors while still enforcing all keys from `en.ts` are present.

## [0.1.0-beta.1] - 2026-04-02

### Added

- Initial beta release with Frisbii/Reepay payment provider for Medusa v2
- Payment authorization, capture, and refund support
- Data module for session, payment status, customer, and config tracking
- Admin API routes: config, verify-connection, payment status, webhook
- Store API routes: config, payment session creation
- Webhook handler with HMAC verification
- Scheduled auto-cancel job with configurable timeout
- Admin payment status widget for the order view
- Workflows for payment session creation
- Event subscribers for order and payment events
- Multi-currency support
- Test and live mode switching
- Saved payment methods

[Unreleased]: https://github.com/RadarsofthouseDev/medusa-plugin-frisbii-pay/compare/v0.1.0-beta.3...HEAD
[0.1.0-beta.3]: https://github.com/RadarsofthouseDev/medusa-plugin-frisbii-pay/compare/v0.1.0-beta.2...v0.1.0-beta.3
[0.1.0-beta.2]: https://github.com/RadarsofthouseDev/medusa-plugin-frisbii-pay/compare/v0.1.0-beta.1...v0.1.0-beta.2
[0.1.0-beta.1]: https://github.com/RadarsofthouseDev/medusa-plugin-frisbii-pay/releases/tag/v0.1.0-beta.1
