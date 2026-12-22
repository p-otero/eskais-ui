import { defineSettings, remotePreferences, SettingsScope } from "@eskais/app-sdk/settings"
import { z } from "zod"

import { text } from "@/components/ui/fields"

import { callJson } from "./http"
import { adminOnly, Permission } from "./permissions"

const clock = z.string().regex(/^\d{2}:\d{2}$/u)

export const storeHours = z.object({ opening: clock, closing: clock })

const signal = () => new AbortController().signal

// Spec: the store's hours are one backend record with a `version`. Each save sends the version it read, and a save
// over someone else's shows "These settings were changed by someone else." with Reload and Save anyway.
export const storeSettings = defineSettings({
  id: "store",
  label: "Store hours",
  fields: {
    opening: text({ label: "Opens at", required: true, schema: clock }),
    closing: text({ label: "Closes at", required: true, schema: clock }),
  },
  defaults: { opening: "09:00", closing: "18:00" },
  scope: SettingsScope.app,
  can: ({ has }) => has(Permission.settingsManage) || adminOnly,
  version: "version",
  storage: remotePreferences({
    get: () => callJson(z.unknown(), "/api/store-settings", { signal: signal() }),
    set: (_key, value) =>
      callJson(z.unknown(), "/api/store-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(value),
        signal: signal(),
      }),
  }),
})
