import { definePrimitive } from "@ui-sdk/core"

import { unavailable, unavailableBecause, type UnavailableWording } from "@/lib/action-refusal"

type NavPage = { id: string; label: string; to: string; children?: NavPage[] }

type NavHandle = {
  /** `labels.refusal`: the refusal's sentence in the reader's language. */
  refusal?: UnavailableWording
  navigate(id: string): string | undefined
  pin(id: string): string | undefined
  unpin(id: string): string | undefined
  pages(): NavPage[]
}

// Security: the agent bridge passes arguments unchecked; the handle looks every id up in the manifest.
const navAgent = definePrimitive({
  name: "nav",
  options: { handle: "value" },
  state: (_options: { handle?: NavHandle }) => ({}),
  api: (context) => {
    const run = (action: "navigate" | "pin" | "unpin", id: unknown) => {
      const handle = context.options().handle
      if (!handle) return unavailable(action, "isn't available: the navigation isn't ready")
      const why = handle[action](String(id))
      if (why !== undefined) return unavailableBecause(action, why, handle.refusal)
      return true
    }
    return {
      navigate: (id?: unknown) => run("navigate", id),
      pin: (id?: unknown) => run("pin", id),
      unpin: (id?: unknown) => run("unpin", id),
      pages: () => context.options().handle?.pages() ?? [],
    }
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["navigate", "pin", "unpin", "pages"] },
})

export { navAgent }
export type { NavHandle, NavPage }
