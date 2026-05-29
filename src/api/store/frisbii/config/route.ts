import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import {
  entriesToFrisbiiConfig,
  type FrisbiiConfigEntryRow,
} from "../../../../modules/frisbii-data/config-helpers"

const FRISBII_DATA_MODULE = "frisbiiData"

export const GET = async (req: MedusaRequest, res: MedusaResponse) => {
  const frisbiiData = req.scope.resolve(FRISBII_DATA_MODULE) as any
  const entries: FrisbiiConfigEntryRow[] = await frisbiiData.listFrisbiiConfigEntries(
    { config_id: "default" }
  )
  const config = entriesToFrisbiiConfig(entries)

  if (!config.enabled) {
    res.json({ config: null })
    return
  }

  res.json({
    config: {
      enabled: config.enabled,
      title: config.title,
      display_type: config.display_type,
      // allowed_payment_methods: config.allowed_payment_methods, // not yet implemented
      // payment_icons: config.payment_icons,                     // not yet implemented
      locale: config.locale,
      // save_card_enabled: config.save_card_enabled,             // not yet implemented
      // save_card_default_unchecked: config.save_card_default_unchecked, // not yet implemented
    },
  })
}
