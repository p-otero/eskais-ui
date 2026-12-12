import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

type NavSettingsHandle = {
  /** `labels.refusal`: the refusal's sentence in the reader's language. */
  refusal?: UnavailableWording
  values(): Record<string, unknown>
  /** Starts the write and returns why it can't happen, synchronously: the permission or a value the schema rejects. */
  set(values: Record<string, unknown>): string | undefined
}

const isValues = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

// Security: the agent bridge passes arguments unchecked; the handle validates every value with the settings' schema.
const navSettingsAgent = definePrimitive({
  name: "settings",
  options: { handle: "value" },
  state: (_options: { handle?: NavSettingsHandle }) => ({}),
  api: (context) => {
    return {
      values: () => context.options().handle?.values() ?? {},
      set: (values?: unknown) => {
        const handle = context.options().handle
        if (!handle) return unavailable("set", "isn't available: the settings aren't ready")
        if (!isValues(values)) return unavailable("set", "isn't available: give it a record of values")
        const why = handle.set(values)
        return why === undefined ? true : unavailableBecause("set", why, handle.refusal)
      },
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["values", "set"] },
})

export { navSettingsAgent }
export type { NavSettingsHandle }
