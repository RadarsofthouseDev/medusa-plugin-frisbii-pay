import { Migration } from "@medusajs/framework/mikro-orm/migrations"

/**
 * Migration20260507000000
 *
 * Converts frisbii_config from a wide single-row table (one column per value)
 * into a flexible key-value store (frisbii_config_entry: one row per value).
 *
 * Steps:
 *  1. Create frisbii_config_entry table
 *  2. Copy every column from the existing "default" row into key-value rows
 *  3. Drop the old frisbii_config table
 */
export class Migration20260507000000 extends Migration {

  override async up(): Promise<void> {
    // ── 1. Create new table ───────────────────────────────────────────────
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "frisbii_config_entry" (
        "id"         text        NOT NULL,
        "config_id"  text        NOT NULL DEFAULT 'default',
        "key"        text        NOT NULL,
        "value"      text,
        "value_type" text        NOT NULL DEFAULT 'string',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "deleted_at" timestamptz,
        CONSTRAINT "frisbii_config_entry_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "frisbii_config_entry_config_id_key_unique" UNIQUE ("config_id", "key")
      );
    `)

    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_frisbii_config_entry_deleted_at"
        ON "frisbii_config_entry" ("deleted_at")
        WHERE deleted_at IS NULL;
    `)

    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_frisbii_config_entry_config_id"
        ON "frisbii_config_entry" ("config_id")
        WHERE deleted_at IS NULL;
    `)

    // ── 2. Migrate data from old wide table ───────────────────────────────
    // Each old column becomes an INSERT … ON CONFLICT DO NOTHING so the
    // migration is idempotent and safe to re-run.
    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__api_key_test', id, 'api_key_test', COALESCE(api_key_test,''), 'string'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__api_key_live', id, 'api_key_live', COALESCE(api_key_live,''), 'string'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__api_mode', id, 'api_mode', COALESCE(api_mode,'test'), 'enum'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__enabled', id, 'enabled', enabled::text, 'boolean'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__title', id, 'title', COALESCE(title,'Frisbii Pay'), 'string'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__display_type', id, 'display_type', COALESCE(display_type,'overlay'), 'enum'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__send_order_lines', id, 'send_order_lines', send_order_lines::text, 'boolean'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__send_phone_number', id, 'send_phone_number', send_phone_number::text, 'boolean'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__auto_capture', id, 'auto_capture', auto_capture::text, 'boolean'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    // auto_fulfill_items was renamed from auto_create_invoice in Migration20260427000000.
    // Use dynamic SQL (EXECUTE) so PostgreSQL validates the column at runtime, not parse time.
    this.addSql(`
      DO $$
      DECLARE v text := 'false';
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'frisbii_config' AND column_name = 'auto_fulfill_items'
        ) THEN
          EXECUTE 'SELECT auto_fulfill_items::text FROM frisbii_config WHERE id=''default'' LIMIT 1' INTO v;
        ELSIF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'frisbii_config' AND column_name = 'auto_create_invoice'
        ) THEN
          EXECUTE 'SELECT auto_create_invoice::text FROM frisbii_config WHERE id=''default'' LIMIT 1' INTO v;
        END IF;
        INSERT INTO frisbii_config_entry (id, config_id, key, value, value_type)
        VALUES ('default__auto_fulfill_items', 'default', 'auto_fulfill_items', v, 'boolean')
        ON CONFLICT (config_id, key) DO NOTHING;
      END $$;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__surcharge_fee_enabled', id, 'surcharge_fee_enabled', surcharge_fee_enabled::text, 'boolean'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__save_card_enabled', id, 'save_card_enabled', save_card_enabled::text, 'boolean'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__save_card_default_unchecked', id, 'save_card_default_unchecked', save_card_default_unchecked::text, 'boolean'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__save_card_type', id, 'save_card_type', COALESCE(save_card_type,'cit'), 'enum'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__cancel_on_payment_cancel', id, 'cancel_on_payment_cancel', cancel_on_payment_cancel::text, 'boolean'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__update_payment_method', id, 'update_payment_method', update_payment_method::text, 'boolean'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__send_order_email', id, 'send_order_email', send_order_email::text, 'boolean'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__auto_cancel_enabled', id, 'auto_cancel_enabled', auto_cancel_enabled::text, 'boolean'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__auto_cancel_timeout', id, 'auto_cancel_timeout', auto_cancel_timeout::text, 'number'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    // debug_enabled was added in Migration20260428000000 and may not exist on older installs.
    // Use dynamic SQL (EXECUTE) to avoid parse-time column validation failure.
    this.addSql(`
      DO $$
      DECLARE v text := 'false';
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'frisbii_config' AND column_name = 'debug_enabled'
        ) THEN
          EXECUTE 'SELECT debug_enabled::text FROM frisbii_config WHERE id=''default'' LIMIT 1' INTO v;
        END IF;
        INSERT INTO frisbii_config_entry (id, config_id, key, value, value_type)
        VALUES ('default__debug_enabled', 'default', 'debug_enabled', v, 'boolean')
        ON CONFLICT (config_id, key) DO NOTHING;
      END $$;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__allowed_payment_methods', id, 'allowed_payment_methods',
             COALESCE(allowed_payment_methods::text,'[]'), 'json'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__payment_icons', id, 'payment_icons',
             COALESCE(payment_icons::text,'[]'), 'json'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__locale', id, 'locale', COALESCE(locale,'en_GB'), 'string'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__checkout_configuration', id, 'checkout_configuration', checkout_configuration, 'string'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__webhook_secret', id, 'webhook_secret', webhook_secret, 'string'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    this.addSql(`
      INSERT INTO "frisbii_config_entry" ("id","config_id","key","value","value_type")
      SELECT 'default__metadata', id, 'metadata',
             COALESCE(metadata::text,'null'), 'json'
        FROM "frisbii_config" WHERE id = 'default'
      ON CONFLICT ("config_id","key") DO NOTHING;
    `)

    // ── 3. Drop old wide table ────────────────────────────────────────────
    this.addSql(`DROP TABLE IF EXISTS "frisbii_config" CASCADE;`)
  }

  override async down(): Promise<void> {
    // Recreate the old wide table
    this.addSql(`
      CREATE TABLE IF NOT EXISTS "frisbii_config" (
        "id"                         text        NOT NULL,
        "api_key_test"               text        NOT NULL DEFAULT '',
        "api_key_live"               text        NOT NULL DEFAULT '',
        "api_mode"                   text        NOT NULL DEFAULT 'test',
        "enabled"                    boolean     NOT NULL DEFAULT false,
        "title"                      text        NOT NULL DEFAULT 'Frisbii Pay',
        "display_type"               text        NOT NULL DEFAULT 'overlay',
        "send_order_lines"           boolean     NOT NULL DEFAULT true,
        "send_phone_number"          boolean     NOT NULL DEFAULT false,
        "auto_capture"               boolean     NOT NULL DEFAULT false,
        "auto_fulfill_items"         boolean     NOT NULL DEFAULT false,
        "surcharge_fee_enabled"      boolean     NOT NULL DEFAULT false,
        "save_card_enabled"          boolean     NOT NULL DEFAULT false,
        "save_card_default_unchecked" boolean    NOT NULL DEFAULT false,
        "save_card_type"             text        NOT NULL DEFAULT 'cit',
        "cancel_on_payment_cancel"   boolean     NOT NULL DEFAULT true,
        "update_payment_method"      boolean     NOT NULL DEFAULT false,
        "send_order_email"           boolean     NOT NULL DEFAULT true,
        "auto_cancel_enabled"        boolean     NOT NULL DEFAULT false,
        "auto_cancel_timeout"        integer     NOT NULL DEFAULT 30,
        "debug_enabled"              boolean     NOT NULL DEFAULT false,
        "allowed_payment_methods"    jsonb       NOT NULL DEFAULT '[]',
        "payment_icons"              jsonb       NOT NULL DEFAULT '[]',
        "locale"                     text        NOT NULL DEFAULT 'en_GB',
        "checkout_configuration"     text,
        "webhook_secret"             text,
        "metadata"                   jsonb,
        "created_at"                 timestamptz NOT NULL DEFAULT now(),
        "updated_at"                 timestamptz NOT NULL DEFAULT now(),
        "deleted_at"                 timestamptz,
        CONSTRAINT "frisbii_config_pkey" PRIMARY KEY ("id")
      );
    `)

    this.addSql(`
      CREATE INDEX IF NOT EXISTS "IDX_frisbii_config_deleted_at"
        ON "frisbii_config" ("deleted_at") WHERE deleted_at IS NULL;
    `)

    // Convert key-value rows back to a single wide row (best-effort restore)
    this.addSql(`
      INSERT INTO "frisbii_config" (
        "id","api_key_test","api_key_live","api_mode","enabled","title","display_type",
        "send_order_lines","send_phone_number","auto_capture","auto_fulfill_items",
        "surcharge_fee_enabled","save_card_enabled","save_card_default_unchecked",
        "save_card_type","cancel_on_payment_cancel","update_payment_method",
        "send_order_email","auto_cancel_enabled","auto_cancel_timeout","debug_enabled",
        "allowed_payment_methods","payment_icons","locale",
        "checkout_configuration","webhook_secret","metadata"
      )
      SELECT
        'default',
        MAX(CASE WHEN key='api_key_test'               THEN value END),
        MAX(CASE WHEN key='api_key_live'               THEN value END),
        COALESCE(MAX(CASE WHEN key='api_mode'          THEN value END),'test'),
        (COALESCE(MAX(CASE WHEN key='enabled'          THEN value END),'false'))::boolean,
        COALESCE(MAX(CASE WHEN key='title'             THEN value END),'Frisbii Pay'),
        COALESCE(MAX(CASE WHEN key='display_type'      THEN value END),'overlay'),
        (COALESCE(MAX(CASE WHEN key='send_order_lines' THEN value END),'true'))::boolean,
        (COALESCE(MAX(CASE WHEN key='send_phone_number' THEN value END),'false'))::boolean,
        (COALESCE(MAX(CASE WHEN key='auto_capture'     THEN value END),'false'))::boolean,
        (COALESCE(MAX(CASE WHEN key='auto_fulfill_items' THEN value END),'false'))::boolean,
        (COALESCE(MAX(CASE WHEN key='surcharge_fee_enabled' THEN value END),'false'))::boolean,
        (COALESCE(MAX(CASE WHEN key='save_card_enabled' THEN value END),'false'))::boolean,
        (COALESCE(MAX(CASE WHEN key='save_card_default_unchecked' THEN value END),'false'))::boolean,
        COALESCE(MAX(CASE WHEN key='save_card_type'    THEN value END),'cit'),
        (COALESCE(MAX(CASE WHEN key='cancel_on_payment_cancel' THEN value END),'true'))::boolean,
        (COALESCE(MAX(CASE WHEN key='update_payment_method' THEN value END),'false'))::boolean,
        (COALESCE(MAX(CASE WHEN key='send_order_email' THEN value END),'true'))::boolean,
        (COALESCE(MAX(CASE WHEN key='auto_cancel_enabled' THEN value END),'false'))::boolean,
        (COALESCE(MAX(CASE WHEN key='auto_cancel_timeout' THEN value END),'30'))::integer,
        (COALESCE(MAX(CASE WHEN key='debug_enabled'    THEN value END),'false'))::boolean,
        COALESCE(MAX(CASE WHEN key='allowed_payment_methods' THEN value END),'[]')::jsonb,
        COALESCE(MAX(CASE WHEN key='payment_icons'     THEN value END),'[]')::jsonb,
        COALESCE(MAX(CASE WHEN key='locale'            THEN value END),'en_GB'),
        MAX(CASE WHEN key='checkout_configuration'     THEN value END),
        MAX(CASE WHEN key='webhook_secret'             THEN value END),
        MAX(CASE WHEN key='metadata'                   THEN value END)::jsonb
      FROM "frisbii_config_entry"
      WHERE config_id = 'default'
      ON CONFLICT ("id") DO NOTHING;
    `)

    // Drop new table
    this.addSql(`DROP TABLE IF EXISTS "frisbii_config_entry" CASCADE;`)
  }
}
