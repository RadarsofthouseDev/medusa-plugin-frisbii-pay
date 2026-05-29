import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20260428100000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(
      `ALTER TABLE "frisbii_session"
         ADD COLUMN IF NOT EXISTS "auto_capture_pending" boolean NOT NULL DEFAULT false,
         ADD COLUMN IF NOT EXISTS "auto_capture_attempts" integer NOT NULL DEFAULT 0,
         ADD COLUMN IF NOT EXISTS "auto_capture_last_attempt_at" timestamptz NULL;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `ALTER TABLE "frisbii_session"
         DROP COLUMN IF EXISTS "auto_capture_pending",
         DROP COLUMN IF EXISTS "auto_capture_attempts",
         DROP COLUMN IF EXISTS "auto_capture_last_attempt_at";`
    )
  }

}

