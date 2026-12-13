import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

type ResourceHistoryHandle = {
  /** `labels.refusal`: the refusal's sentence in the reader's language. */
  refusal?: UnavailableWording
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
      if (why !== undefined) return unavailableBecause(action, why, handle.refusal)
      return handle
    }
    return {
      loadMore() {
        const handle = ready("loadMore")
        const why = handle.refuseMore()
        if (why !== undefined) return unavailableBecause("loadMore", why, handle.refusal)
        handle.loadMore()
        return true
      },
      show(entry?: unknown) {
        const handle = ready("show")
        const key = typeof entry === "string" || typeof entry === "number" ? String(entry) : ""
        const why = handle.refuseEntry(key)
        if (why !== undefined) return unavailableBecause("show", why, handle.refusal)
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
