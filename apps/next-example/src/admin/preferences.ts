import { cookiePreferences, defineSettings } from "@eskais/app-sdk"
import { z } from "zod"

export const Density = { comfortable: "default", compact: "compact" } as const

export const preferences = defineSettings({
  key: "preferences",
  schema: z.object({
    density: z.enum(Density),
    pageSize: z.number().int().min(10).max(100),
    notificationEmail: z.email().or(z.literal("")),
  }),
  defaults: { density: Density.comfortable, pageSize: 25, notificationEmail: "" },
  storage: cookiePreferences({ prefix: "backoffice" }),
})
