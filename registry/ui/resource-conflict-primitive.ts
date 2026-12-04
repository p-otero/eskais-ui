import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"

type ResourceConflictHandle = {
  /** Why the conflict can't be settled now (it's saving), or nothing. */
  gate(): string | undefined
  /** The fields that differ, by key. */
  fields(): readonly string[]
  choose(field: string, side: string): void
  keepMine(): Promise<unknown>
  takeTheirs(): unknown
  merge(): Promise<unknown>
}

const sides = new Set(["mine", "theirs"])
const notReady = "isn't available: there is no conflict to settle"

// Security: the agent bridge passes arguments unchecked; `choose` accepts only a listed field and a known side.
const resourceConflict = definePrimitive({
  name: "resource-conflict",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceConflictHandle }) => ({}),
  api: (context) => {
    const ready = (action: string) => {
      const handle = context.options().handle
      if (!handle) return unavailable(action, notReady)
      const why = handle.gate()
      if (why !== undefined) return unavailable(action, `isn't available: ${why}`)
      return handle
    }
    return {
      choose(field?: unknown, side?: unknown) {
        const handle = ready("choose")
        if (typeof field !== "string" || !handle.fields().includes(field))
          return unavailable("choose", `isn't available: no field named "${String(field)}" differs`)
        if (typeof side !== "string" || !sides.has(side))
          return unavailable("choose", `isn't available: the side is "mine" or "theirs", not "${String(side)}"`)
        handle.choose(field, side)
        return true
      },
      keepMine: () => ready("keepMine").keepMine(),
      takeTheirs: () => ready("takeTheirs").takeTheirs(),
      merge: () => ready("merge").merge(),
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["choose", "keepMine", "takeTheirs", "merge"] },
})

export { resourceConflict }
export type { ResourceConflictHandle }
