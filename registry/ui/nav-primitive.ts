import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"

type NavPage = { id: string; label: string; to: string; children?: NavPage[] }

/** What the `nav` primitive's actions do, given by `NavShell`: each answers why it can't, or nothing. */
type NavHandle = {
  navigate(id: string): string | undefined
  pin(id: string): string | undefined
  unpin(id: string): string | undefined
  pages(): NavPage[]
}

const sentence = (why: string) => why.trim().replace(/[.!?…]\s*$/u, "")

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
      if (why !== undefined) return unavailable(action, `isn't available: ${sentence(why)}`)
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
