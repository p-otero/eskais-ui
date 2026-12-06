import { ErrorReason, SettingsAction } from "@eskais/app-sdk"
import { z } from "zod"

import { getSession } from "../../../admin/session"
import { storeHours, storeSettings } from "../../../admin/store-settings"
import { problem } from "../../../admin/work-backend"

declare global {
  var storeSettings: { opening: string; closing: string; version: number } | undefined
}

const stored = () => (globalThis.storeSettings ??= { opening: "09:00", closing: "18:00", version: 1 })

const versioned = storeHours.extend({ version: z.number().int() })

export const dynamic = "force-dynamic"

export function GET() {
  return Response.json(stored())
}

// Spec: the store's hours are one record with a version. A save that sends an older version gets a 409
// `version_conflict` with the record as it is now in `current`.
export async function PUT(request: Request) {
  const session = await getSession()
  if (session?.can(SettingsAction.update, { resource: "settings", row: storeSettings.key }) !== true)
    return problem(403, "Forbidden", { reason: ErrorReason.forbidden })
  const parsed = versioned.safeParse(await request.json())
  if (!parsed.success) return problem(422, "Validation failed.", { code: "validation_failed" })
  const current = stored()
  if (parsed.data.version !== current.version)
    return Response.json({ code: "version_conflict", message: "Changed by someone else.", current }, { status: 409 })
  globalThis.storeSettings = { ...parsed.data, version: current.version + 1 }
  return Response.json(globalThis.storeSettings)
}
