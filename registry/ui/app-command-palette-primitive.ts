import { definePrimitive } from "@ui-sdk/core"

import { unavailable } from "@/lib/action-refusal"

/** One thing the palette offers: a page, an action, a command or a record found. */
type PaletteEntry = {
  value: string
  label: string
  group: string
  /** Why it can't run now; it shows off with this reason. */
  reason?: string
  /** It runs only through the approval group. */
  confirm?: boolean
}

type AppCommandHandle = {
  /** Lists what the palette offers for `text`, records found included, as the group's items once they're read. */
  search(text: string): Promise<PaletteEntry[]>
  /** The last search's entries; what the palette offers with no text before any. */
  entries(): readonly PaletteEntry[]
  /** Why `value` can't run through this group, or nothing. */
  refuse(value: string, approved: boolean): string | undefined
  run(value: string): Promise<unknown>
}

const sentence = (why: string) => why.trim().replace(/[.!?…]\s*$/u, "")

const notReady = "isn't available: the palette isn't ready"

// Security: the agent bridge passes arguments unchecked; the handle runs only an entry the palette offers.
const appCommand = definePrimitive({
  name: "app-command",
  options: { handle: "value" },
  state: (_options: { handle?: AppCommandHandle }) => ({}),
  api: (context) => ({
    search(text?: unknown) {
      const handle = context.options().handle
      if (!handle) return unavailable("search", notReady)
      return handle.search(typeof text === "string" ? text : "")
    },
    run(value?: unknown) {
      const handle = context.options().handle
      if (!handle) return unavailable("run", notReady)
      const why = handle.refuse(String(value), false)
      if (why !== undefined) return unavailable("run", `isn't available: ${sentence(why)}`)
      return handle.run(String(value))
    },
    entries: () => context.options().handle?.entries() ?? [],
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["search", "run"], items: (api) => api.entries() },
})

// Security: the agent bridge passes arguments unchecked; the handle runs only an entry that needs approval.
const appCommandConfirm = definePrimitive({
  name: "app-command-confirm",
  options: { handle: "value" },
  state: (_options: { handle?: AppCommandHandle }) => ({}),
  api: (context) => ({
    run(value?: unknown) {
      const handle = context.options().handle
      if (!handle) return unavailable("run", notReady)
      const why = handle.refuse(String(value), true)
      if (why !== undefined) return unavailable("run", `isn't available: ${sentence(why)}`)
      return handle.run(String(value))
    },
  }),
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["run"] },
})

export { appCommand, appCommandConfirm }
export type { AppCommandHandle, PaletteEntry }
