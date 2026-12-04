import { defineSettings, localPreferences } from "@eskais/app-sdk"
import { z } from "zod"

export const Density = { comfortable: "default", compact: "compact" } as const

export const IdleMinutes = { one: "1", two: "2", five: "5" } as const

/**
 * Each person's preferences, in this browser: the screen is drawn from the schema, a change shows in the other tabs,
 * and a stored value the schema rejects takes its default. Their words live under `settings.preferences`.
 */
export const preferences = defineSettings({
  key: "preferences",
  schema: z.object({
    density: z.enum(Density),
    pageSize: z.number().int().min(5).max(50),
    idleMinutes: z.enum(IdleMinutes),
    notificationEmail: z.email().or(z.literal("")),
  }),
  defaults: {
    density: Density.comfortable,
    pageSize: 8,
    idleMinutes: IdleMinutes.two,
    notificationEmail: "",
  },
  storage: localPreferences("eskais-demo"),
})
