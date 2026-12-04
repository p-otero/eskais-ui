import { defineSettings, memoryPreferences } from "@eskais/app-sdk"
import { z } from "zod"

import { NavSettings } from "@/components/ui/nav-settings"

import { Backoffice } from "./app-sdk-backoffice"

const Density = { comfortable: "comfortable", compact: "compact" } as const

const preferences = defineSettings({
  key: "preferences",
  label: "Preferences",
  schema: z.object({
    density: z.enum(Density).meta({ title: "Density" }),
    pageSize: z.number().int().min(10).max(100).meta({ title: "Rows per page" }),
    email: z.email().or(z.literal("")).meta({ title: "Notification email", description: "Where order alerts go." }),
  }),
  defaults: { density: Density.comfortable, pageSize: 25, email: "" },
  storage: memoryPreferences(),
  crossTab: false,
})

export default function NavSettingsDemo() {
  return <Backoffice>{() => <NavSettings settings={preferences} className="max-w-md" />}</Backoffice>
}
