import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

type NavAppearanceHandle = {
  /** `labels.refusal`: the refusal's sentence in the reader's language. */
  refusal?: UnavailableWording
  /** The look in effect, each level's stored choice and every value each field takes. */
  values(): Record<string, unknown>
  /** Starts the write and returns why it can't happen, synchronously: the level, the permission or a value. */
  set(values: Record<string, unknown>, level: unknown): string | undefined
}

const isValues = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

// Security: the agent bridge passes arguments unchecked; the handle checks the level, the session and every value.
const navAppearanceAgent = definePrimitive({
  name: "nav-appearance",
  options: { handle: "value" },
  state: (_options: { handle?: NavAppearanceHandle }) => ({}),
  api: (context) => ({
    values: () => context.options().handle?.values() ?? {},
    set: (values?: unknown, level?: unknown) => {
      const handle = context.options().handle
      if (!handle) return unavailable("set", "isn't available: the appearance isn't ready")
      if (!isValues(values)) return unavailable("set", "isn't available: give it a record of values")
      const why = handle.set(values, level)
      return why === undefined ? true : unavailableBecause("set", why, handle.refusal)
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["values", "set"] },
})

export { navAppearanceAgent }
export type { NavAppearanceHandle }
