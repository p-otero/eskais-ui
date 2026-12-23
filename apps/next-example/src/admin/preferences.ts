import { defineValues } from "@eskais/app-sdk"
import { cookiePreferences, defineSettings } from "@eskais/app-sdk/settings"
import { z } from "zod"

import { choice, number, text } from "@/components/ui/fields"

export const density = defineValues({ default: "Comfortable", compact: "Compact" })

export const preferences = defineSettings({
  id: "preferences",
  label: "Preferences",
  fields: {
    density: choice(density, { label: "Density", required: true }),
    pageSize: number({ label: "Rows per page", required: true, integer: true, min: 10, max: 100 }),
    notificationEmail: text({
      label: "Notification email",
      description: "Where alerts about new orders go. Leave it empty for none.",
      schema: z.email().or(z.literal("")),
    }),
  },
  defaults: { density: density.values.default, pageSize: 25, notificationEmail: "" },
  storage: cookiePreferences({ prefix: "backoffice" }),
})
