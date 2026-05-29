import { model } from "@medusajs/framework/utils";

/**
 * Key-value store for Frisbii plugin configuration.
 * Each row represents a single config setting.
 * id pattern: "{config_id}__{key}" (e.g. "default__api_mode")
 * value_type: "string" | "boolean" | "number" | "json" | "enum"
 */
export const FrisbiiConfigEntry = model.define("frisbii_config_entry", {
  id: model.id().primaryKey(),
  config_id: model.text().default("default"),
  key: model.text(),
  value: model.text().nullable(),
  value_type: model.text().default("string"),
});
