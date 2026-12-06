import { defineSettings, remotePreferences, SettingsScope } from "@eskais/app-sdk"
import { z } from "zod"

import { callJson } from "./http"

const clock = z.string().regex(/^\d{2}:\d{2}$/u)

export const storeHours = z.object({ opening: clock, closing: clock })

const signal = () => new AbortController().signal

// Spec: the store's hours are one backend record with a `version`. Each save sends the version it read, and a save
// over someone else's shows "These settings were changed by someone else." with Reload and Save anyway.
export const storeSettings = defineSettings({
  key: "store",
  schema: storeHours,
  defaults: { opening: "09:00", closing: "18:00" },
  scope: SettingsScope.app,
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
