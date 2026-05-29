/**
 * config-helpers.ts
 *
 * Central definitions and utilities for the frisbii_config_entry key-value
 * store. All serialization, deserialization, and default-value logic lives
 * here so that API routes, the payment provider, and tests share a single
 * source of truth.
 *
 * DB Schema (frisbii_config_entry):
 *   id         TEXT PK  — deterministic: "{config_id}__{key}"  e.g. "default__api_mode"
 *   config_id  TEXT     — always "default" for now
 *   key        TEXT     — config key name
 *   value      TEXT?    — serialized value (null for nullable keys that are unset)
 *   value_type TEXT     — "string" | "boolean" | "number" | "json" | "enum"
 */

import type { FrisbiiConfigDTO } from "./types/common"

// ── Value type union ──────────────────────────────────────────────────────────

export type ConfigValueType = "string" | "boolean" | "number" | "json" | "enum"

// ── Config key registry ───────────────────────────────────────────────────────

export interface ConfigKeyDef {
  value_type: ConfigValueType
  /** Default value when the key is absent from DB. null allowed for nullable keys. */
  default: unknown
}

/**
 * Canonical list of all config keys, their value types, and defaults.
 * Add / remove keys here when the config schema changes.
 */
export const CONFIG_KEY_DEFINITIONS: Record<string, ConfigKeyDef> = {
  api_key_test:               { value_type: "string",  default: "" },
  api_key_live:               { value_type: "string",  default: "" },
  api_mode:                   { value_type: "enum",    default: "test" },
  enabled:                    { value_type: "boolean", default: false },
  title:                      { value_type: "string",  default: "Frisbii Pay" },
  display_type:               { value_type: "enum",    default: "overlay" },
  send_order_lines:           { value_type: "boolean", default: true },
  send_phone_number:          { value_type: "boolean", default: false },
  auto_capture:               { value_type: "boolean", default: false },
  auto_fulfill_items:         { value_type: "boolean", default: false },
  surcharge_fee_enabled:      { value_type: "boolean", default: false },
  save_card_enabled:          { value_type: "boolean", default: false },
  save_card_default_unchecked:{ value_type: "boolean", default: false },
  save_card_type:             { value_type: "enum",    default: "cit" },
  cancel_on_payment_cancel:   { value_type: "boolean", default: true },
  update_payment_method:      { value_type: "boolean", default: false },
  send_order_email:           { value_type: "boolean", default: true },
  auto_cancel_enabled:        { value_type: "boolean", default: false },
  auto_cancel_timeout:        { value_type: "number",  default: 30 },
  debug_enabled:              { value_type: "boolean", default: false },
  allowed_payment_methods:    { value_type: "json",    default: [] },
  payment_icons:              { value_type: "json",    default: [] },
  locale:                     { value_type: "string",  default: "en_GB" },
  checkout_configuration:     { value_type: "string",  default: null },
  webhook_secret:             { value_type: "string",  default: null },
  metadata:                   { value_type: "json",    default: null },
} as const

// ── Serialization / Deserialization ───────────────────────────────────────────

/**
 * Serialize a typed value to a TEXT string for storage.
 * null is stored as SQL NULL (returned as null).
 */
export function serializeValue(value: unknown, valueType: ConfigValueType): string | null {
  if (value === null || value === undefined) return null
  switch (valueType) {
    case "boolean": return value ? "true" : "false"
    case "number":  return String(Number(value))
    case "json":    return JSON.stringify(value)
    case "string":
    case "enum":
    default:        return String(value)
  }
}

/**
 * Deserialize a TEXT value from DB back to its typed form.
 * Returns the key's default when the stored value is null.
 */
export function deserializeValue(
  value: string | null,
  valueType: ConfigValueType,
  defaultValue: unknown = null
): unknown {
  if (value === null || value === undefined) return defaultValue
  switch (valueType) {
    case "boolean": return value === "true"
    case "number":  return Number(value)
    case "json": {
      try {
        return JSON.parse(value)
      } catch {
        return defaultValue
      }
    }
    case "string":
    case "enum":
    default: return value
  }
}

// ── Entry ↔ DTO conversion ────────────────────────────────────────────────────

export interface FrisbiiConfigEntryRow {
  id: string
  config_id: string
  key: string
  value: string | null
  value_type: string
}

/**
 * Convert an array of frisbii_config_entry rows into the flat FrisbiiConfigDTO
 * that the rest of the codebase uses.  Missing keys receive their defaults.
 */
export function entriesToFrisbiiConfig(
  entries: FrisbiiConfigEntryRow[]
): FrisbiiConfigDTO {
  // Start with all defaults
  const result: Record<string, unknown> = {}
  for (const [key, def] of Object.entries(CONFIG_KEY_DEFINITIONS)) {
    result[key] = def.default
  }

  // Overwrite with stored values
  for (const entry of entries) {
    const def = CONFIG_KEY_DEFINITIONS[entry.key]
    if (!def) continue
    result[entry.key] = deserializeValue(
      entry.value,
      entry.value_type as ConfigValueType,
      def.default
    )
  }

  // Inject synthetic id / timestamps (use sentinel values when absent)
  result.id = "default"
  result.created_at = result.created_at ?? new Date(0)
  result.updated_at = result.updated_at ?? new Date(0)

  return result as unknown as FrisbiiConfigDTO
}

/**
 * Convert a partial config object (e.g. from a POST body) into an array of
 * entry rows ready for insert or update, using deterministic IDs.
 * Only keys present in CONFIG_KEY_DEFINITIONS are included.
 */
export function configPatchToEntries(
  patch: Partial<FrisbiiConfigDTO>,
  configId = "default"
): FrisbiiConfigEntryRow[] {
  const rows: FrisbiiConfigEntryRow[] = []
  for (const [key, value] of Object.entries(patch)) {
    const def = CONFIG_KEY_DEFINITIONS[key]
    if (!def) continue
    rows.push({
      id: `${configId}__${key}`,
      config_id: configId,
      key,
      value: serializeValue(value, def.value_type),
      value_type: def.value_type,
    })
  }
  return rows
}

/**
 * Build the full set of default entry rows for a given config_id.
 * Used to initialise a blank config on first use.
 */
export function buildDefaultEntries(configId = "default"): FrisbiiConfigEntryRow[] {
  return Object.entries(CONFIG_KEY_DEFINITIONS).map(([key, def]) => ({
    id: `${configId}__${key}`,
    config_id: configId,
    key,
    value: serializeValue(def.default, def.value_type),
    value_type: def.value_type,
  }))
}
