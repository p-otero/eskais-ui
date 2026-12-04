import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"

type NavSettingsHandle = {
  values(): Record<string, unknown>
  /** Starts the write and returns why it can't happen, synchronously: the permission or a value the schema rejects. */
  set(values: Record<string, unknown>): string | undefined
}

const sentence = (why: string) => why.trim().replace(/[.!?…]\s*$/u, "")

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
        return why === undefined ? true : unavailable("set", `isn't available: ${sentence(why)}`)
      },
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["values", "set"] },
})

export { navSettingsAgent }
export type { NavSettingsHandle }
