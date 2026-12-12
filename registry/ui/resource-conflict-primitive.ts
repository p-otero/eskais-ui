import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

type ResourceConflictHandle = {
  /** `labels.refusal`: the refusal's sentence in the reader's language. */
  refusal?: UnavailableWording
  /** Why the conflict can't be settled now (there's none, or it's saving), in the app's language, or nothing. */
  gate(): string | undefined
  /** Why `field` can't take `side`, in the app's language, or nothing. */
  refuse(field: unknown, side: unknown): string | undefined
  choose(field: string, side: string): void
  keepMine(): Promise<unknown>
  takeTheirs(): unknown
  merge(): Promise<unknown>
}

// Security: the agent bridge passes arguments unchecked; `choose` runs only for what the handle doesn't refuse.
const resourceConflict = definePrimitive({
  name: "resource-conflict",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceConflictHandle }) => ({}),
  api: (context) => {
    const ready = (action: string) => {
      const handle = context.options().handle
      if (!handle) return unavailable(action, "isn't available")
      const why = handle.gate()
      if (why !== undefined) return unavailableBecause(action, why, handle.refusal)
      return handle
    }
    return {
      choose(field?: unknown, side?: unknown) {
        const handle = ready("choose")
        const why = handle.refuse(field, side)
        if (why !== undefined) return unavailableBecause("choose", why, handle.refusal)
        handle.choose(String(field), String(side))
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
