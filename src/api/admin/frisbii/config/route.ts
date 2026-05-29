import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework"
import type { AdminUpdateFrisbiiConfigType } from "./validators"
import {
  entriesToFrisbiiConfig,
  configPatchToEntries,
  buildDefaultEntries,
  type FrisbiiConfigEntryRow,
} from "../../../../modules/frisbii-data/config-helpers"

const FRISBII_DATA_MODULE = "frisbiiData"

export const GET = async (
  req: AuthenticatedMedusaRequest,
  res: MedusaResponse
) => {
  const frisbiiData = req.scope.resolve(FRISBII_DATA_MODULE) as any
  const entries: FrisbiiConfigEntryRow[] = await frisbiiData.listFrisbiiConfigEntries(
    { config_id: "default" }
  )
  const config = entriesToFrisbiiConfig(entries)
  res.json({ config })
}

export const POST = async (
  req: AuthenticatedMedusaRequest<AdminUpdateFrisbiiConfigType>,
  res: MedusaResponse
) => {
  const frisbiiData = req.scope.resolve(FRISBII_DATA_MODULE) as any
  const dataToUpdate = req.validatedBody || req.body

  // Load all existing entries so we can distinguish create vs update
  const existing: FrisbiiConfigEntryRow[] = await frisbiiData.listFrisbiiConfigEntries(
    { config_id: "default" }
  )
  const existingIds = new Set(existing.map((e: FrisbiiConfigEntryRow) => e.id))

  // Ensure ALL default keys exist (idempotent first-boot initialisation)
  const allDefaults = buildDefaultEntries("default")
  const missingDefaults = allDefaults.filter(e => !existingIds.has(e.id))
  if (missingDefaults.length > 0) {
    await frisbiiData.createFrisbiiConfigEntries(missingDefaults)
    missingDefaults.forEach(e => existingIds.add(e.id))
  }

  // Convert the patch to entry rows and upsert them
  const patchRows = configPatchToEntries(dataToUpdate as any, "default")
  const toCreate = patchRows.filter(r => !existingIds.has(r.id))
  const toUpdate = patchRows.filter(r => existingIds.has(r.id))

  if (toCreate.length > 0) {
    await frisbiiData.createFrisbiiConfigEntries(toCreate)
  }
  // MedusaService update pattern: single object { id, ...fields }
  for (const row of toUpdate) {
    await frisbiiData.updateFrisbiiConfigEntries({
      id: row.id,
      value: row.value,
    })
  }

  // Return the refreshed config as a flat DTO
  const updated: FrisbiiConfigEntryRow[] = await frisbiiData.listFrisbiiConfigEntries(
    { config_id: "default" }
  )
  res.json({ config: entriesToFrisbiiConfig(updated) })
}
