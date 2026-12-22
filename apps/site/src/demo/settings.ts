import { defineValues, TextFormat } from "@eskais/app-sdk"
import { defineSettings, localPreferences } from "@eskais/app-sdk/settings"

import { choice, number, text } from "@/components/ui/fields"

export const density = defineValues({ default: "Comfortable", compact: "Compact" })

export const idleMinutes = defineValues({ "1": "1 minute", "2": "2 minutes", "5": "5 minutes" })

/**
 * Each person's preferences, in this browser: the screen is drawn from the fields, a change shows in the other tabs,
 * and a stored value a field rejects takes its default.
 */
export const preferences = defineSettings({
  id: "preferences",
  label: "Preferences",
  fields: {
    density: choice(density, { label: "Density", required: true }),
    pageSize: number({ label: "Orders on the dashboard", required: true, integer: true, min: 5, max: 50 }),
    idleMinutes: choice(idleMinutes, {
      label: "Sign out after",
      description: "Minutes without activity before the warning, short for the demo.",
      required: true,
    }),
    notificationEmail: text({
      label: "Notification email",
      description: "Where alerts about new orders go. Leave it empty for none.",
      format: TextFormat.email,
    }),
  },
  defaults: {
    density: density.values.default,
    pageSize: 8,
    idleMinutes: idleMinutes.values["2"],
    notificationEmail: "",
  },
  storage: localPreferences("eskais-demo"),
})
