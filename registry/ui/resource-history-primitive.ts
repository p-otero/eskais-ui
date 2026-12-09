import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"

type ResourceHistoryHandle = {
  /** Why the history can't be read now (refused, still loading), in the app's language, or nothing. */
  gate(): string | undefined
  /** Why there's nothing older to read, or nothing. */
  refuseMore(): string | undefined
  loadMore(): void
  /** Why `entry` can't be shown, or nothing. */
  refuseEntry(entry: string): string | undefined
  show(entry: string): void
  /** Newest first: each entry's key, and its kind, actor and time in words. */
  entries(): readonly { value: string; label: string }[]
}

const sentence = (why: string) => why.trim().replace(/[.!?…]\s*$/u, "")

// Security: the agent bridge passes arguments unchecked; `show` runs only for an entry the handle lists.
const resourceHistory = definePrimitive({
  name: "resource-history",
  options: { handle: "value" },
  state: (_options: { handle?: ResourceHistoryHandle }) => ({}),
  api: (context) => {
    const ready = (action: string) => {
      const handle = context.options().handle
      if (!handle) return unavailable(action, "isn't available")
      const why = handle.gate()
      if (why !== undefined) return unavailable(action, `isn't available: ${sentence(why)}`)
      return handle
    }
    return {
      loadMore() {
        const handle = ready("loadMore")
        const why = handle.refuseMore()
        if (why !== undefined) return unavailable("loadMore", `isn't available: ${sentence(why)}`)
        handle.loadMore()
        return true
      },
      show(entry?: unknown) {
        const handle = ready("show")
        const key = typeof entry === "string" || typeof entry === "number" ? String(entry) : ""
        const why = handle.refuseEntry(key)
        if (why !== undefined) return unavailable("show", `isn't available: ${sentence(why)}`)
        handle.show(key)
        return true
      },
      items: () => context.options().handle?.entries() ?? [],
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["loadMore", "show"], items: (api) => api.items() },
})

export { resourceHistory }
export type { ResourceHistoryHandle }
