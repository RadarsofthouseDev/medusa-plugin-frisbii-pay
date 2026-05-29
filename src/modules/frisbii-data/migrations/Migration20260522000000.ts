import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20260522000000 extends Migration {

  override async up(): Promise<void> {
    this.addSql(
      `ALTER TABLE "frisbii_session"
         ADD COLUMN IF NOT EXISTS "auto_cancel_attempts" integer NOT NULL DEFAULT 0;`
    )
  }

  override async down(): Promise<void> {
    this.addSql(
      `ALTER TABLE "frisbii_session"
         DROP COLUMN IF EXISTS "auto_cancel_attempts";`
    )
  }

}
